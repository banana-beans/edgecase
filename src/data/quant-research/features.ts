import type { QRQuestion } from "./index";

// ============================================================
// M4 -- Feature Construction: rolling vs EWM, cross-sectional
// rank and z-score, neutralization, lags, momentum/reversal,
// interactions, winsorizing. 13 questions: 3 warmup / 7 core /
// 3 hard.
// ============================================================

export const featuresQuestions: QRQuestion[] = [
  {
    id: "qr-features-20260922-ma-crossover",
    module: "features",
    title: "Moving-average crossover as a cross-sectional feature",
    difficulty: "core",
    question: `You want to turn the classic fast-vs-slow moving-average crossover (fast MA above slow MA means uptrend) into a cross-sectional ranking feature across 1,000 stocks. Why can't you just rank the raw difference fast_ma minus slow_ma, and what should you rank instead?`,
    thinking: `Ask what the raw difference actually measures before ranking it. fast_ma minus slow_ma is in PRICE units, so for two stocks with identical trend strength but different price levels -- a 40 dollar stock and a 400 dollar stock -- the higher-priced name mechanically produces a larger raw gap even with an identical percentage trend. Rank the raw difference across the universe and you have built a price-level factor wearing a momentum costume: the ranking is dominated by which stocks happen to be expensive per share, not by which stocks are actually trending harder. The fix is the same normalization instinct as everywhere else in cross-sectional work: express the gap as a PERCENTAGE of price, fast_ma over slow_ma minus one, or equivalently divide the raw gap by the slow MA -- that puts a 5 dollar stock and a 500 dollar stock on the same footing. A second, independent scale problem remains even after that: a volatile stock's percentage gap is naturally noisier than a calm stock's, so many practitioners additionally divide by trailing realized volatility before cross-sectionally ranking, the same vol-scaling move used for raw return-based momentum features.`,
    answer: `The raw MA difference is denominated in price units, so it mechanically favors high-priced stocks regardless of actual trend strength -- ranking it produces a price-level factor, not a momentum factor. Normalize first: use the percentage gap, fast_ma divided by slow_ma minus one, so a 40 dollar stock and a 400 dollar stock with the same percentage trend score identically. For a cleaner signal, also divide that percentage gap by trailing realized volatility before ranking, since a volatile name's percentage gap is naturally noisier than a calm name's for the same underlying trend strength.`,
    python: `import pandas as pd
import numpy as np

# px: wide DataFrame of adjusted closes, dates x tickers
fast = px.rolling(20, min_periods=15).mean()
slow = px.rolling(100, min_periods=60).mean()

# WRONG: raw price-unit gap -- dominated by which stocks are expensive
gap_raw = fast - slow

# RIGHT: percentage gap -- puts every price level on the same footing
gap_pct = fast / slow - 1.0

# optional second normalization: scale by trailing vol, same move used
# for raw return-based momentum features earlier in this module
ret = px.pct_change()
rv = ret.rolling(63, min_periods=40).std() * np.sqrt(252)
gap_scaled = gap_pct / rv

# ONLY THEN rank cross-sectionally, per date
rank_raw = gap_raw.rank(axis=1, pct=True)      # biased toward high-price names
rank_ok = gap_scaled.rank(axis=1, pct=True)    # comparable across price and vol`,
    trap: `Assuming z-scoring the raw price-unit gap cross-sectionally "fixes" the problem the same way it fixes other scale issues. Z-scoring only rescales by that DATE's cross-sectional mean and std of the raw gap -- it does not touch the fact that each individual stock's own gap magnitude is still driven by its own price level, so the within-date ranking is still distorted before the z-score is ever applied.`,
    followUp: `Your vol-scaled crossover feature has much higher turnover than a plain 12-1 momentum feature computed on the same universe. Why would a moving-average crossover naturally churn faster than a fixed-lookback return feature, even before any smoothing is applied?`,
  },
  {
    id: "qr-features-01-rolling-vs-ewm",
    module: "features",
    title: "Rolling vs EWM",
    difficulty: "warmup",
    question: `What is the difference between a 20-day rolling mean and an exponentially weighted mean (EWM) with a 20-day halflife? When would you prefer each for a trading feature?`,
    thinking: `First ask yourself what weight each past observation gets. A rolling window gives every one of the last 20 days equal weight, and day 21 gets exactly zero -- so a big outlier 20 days ago is fully in your feature today and completely gone tomorrow. That sudden drop-off creates artificial jumps in the feature that have nothing to do with new information. An EWM (exponentially weighted mean) instead decays weights smoothly: with halflife 20, an observation from 20 days ago gets half the weight of today's. Nothing ever falls off a cliff, so the feature evolves smoothly and turnover of any strategy built on it is lower. The cost: EWM never fully forgets, so a crisis from two years ago still has a tiny residual influence.`,
    answer: `Rolling uses equal weights inside a hard window; EWM decays weights geometrically so recent data matters more and old data fades smoothly instead of dropping off a cliff. Prefer EWM when you want responsiveness to fresh information plus smooth feature paths and lower turnover -- e.g. volatility estimates. Prefer a hard rolling window when the definition itself demands it, like 12-month momentum, or when you must guarantee old data has exactly zero influence.`,
    python: `import pandas as pd
import numpy as np

# px: wide DataFrame of adjusted closes, index = trading dates,
# columns = tickers.
ret = px.pct_change()

# Rolling: every one of the last 20 obs weighted 1/20.
# min_periods below the window keeps the early sample usable
# without letting 1-obs estimates through (see next card).
roll_vol = ret.rolling(window=20, min_periods=15).std()

# EWM: halflife=20 means an obs 20 days old has half the
# weight of today's. Weights never hit zero -- smooth decay.
ewm_vol = ret.ewm(halflife=20, min_periods=15).std()

# Key behavioral difference: when a huge return exits the
# rolling window, roll_vol jumps DOWN in one day even though
# nothing happened that day. ewm_vol decays gently instead.
# That phantom jump becomes phantom turnover in your strategy.
jump = (roll_vol.diff().abs() - ewm_vol.diff().abs()).mean()`,
    trap: `Saying "they are basically the same smoother". The interviewer wants the echo effect: with a rolling window, an old outlier LEAVING the window moves the feature today, which is a change driven by stale data, not new data. EWM has no such echo.`,
    followUp: `The span, halflife, and alpha parameters of ewm are three ways to say the same thing -- can you relate halflife to alpha? (alpha = 1 - 0.5 ** (1/halflife).)`,
  },
  {
    id: "qr-features-02-min-periods",
    module: "features",
    title: "Why min_periods matters",
    difficulty: "warmup",
    question: `You compute a 60-day rolling z-score and the first 59 rows are NaN, so a teammate changes it to rolling(60, min_periods=1) to "fix the NaNs". What do you tell them?`,
    thinking: `Ask what the estimate is actually made of on day 2. With min_periods=1, the rolling mean on day 1 IS the single observation, and the rolling std on day 2 is computed from two points -- a wildly noisy estimate. A z-score divides by that std, so early z-scores explode: you get values like plus or minus 8 that reflect estimation noise, not information. Any backtest that starts trading on those rows is trading noise, and worse, every ticker that enters your universe later replays this burn-in garbage at its own start. The NaNs were not a bug -- they were the honest statement "I do not have enough data yet". The right compromise is a min_periods large enough for a stable estimate, often half to two-thirds of the window, applied consistently.`,
    answer: `min_periods=1 replaces honest NaNs with estimates built from 1-2 observations, and dividing by a 2-point standard deviation produces explosive junk z-scores at the start of every ticker's history. Keep min_periods high enough for statistical stability -- e.g. 40 of 60 -- and let the burn-in period stay NaN. NaN means "not enough information yet", which is exactly true.`,
    python: `import pandas as pd
import numpy as np

# ret: wide DataFrame of daily returns.
win = 60

# WRONG: min_periods=1 -- early stds come from 1-2 points.
m_bad = ret.rolling(win, min_periods=1).mean()
s_bad = ret.rolling(win, min_periods=1).std()
z_bad = (ret - m_bad) / s_bad   # first rows: huge junk values

# RIGHT: demand a meaningful sample before emitting a number.
mp = 40                          # ~2/3 of the window
m = ret.rolling(win, min_periods=mp).mean()
s = ret.rolling(win, min_periods=mp).std()
z = (ret - m) / s                # early rows stay NaN -- honest

# Sanity check the tails: junk shows up as absurd extremes.
# z_bad.abs().max() is often 5-10x larger than z.abs().max().
worst_bad = z_bad.abs().max().max()
worst_ok = z.abs().max().max()`,
    trap: `Also watch the denominator: with min_periods=1 the std on the very first row is NaN anyway (undefined for one point), and on row two it can be near zero, sending the z-score to the moon. Candidates who only discuss the mean miss that division is what makes it lethal.`,
    followUp: `Your universe adds 30 IPOs a year. Where in the panel does the min_periods=1 junk concentrate, and what bias could that create? (At every new listing -- and IPOs already have unusual return behavior, so the junk is correlated with a real effect.)`,
  },
  {
    id: "qr-features-03-cross-sectional-zscore",
    module: "features",
    title: "Cross-sectional z-score",
    difficulty: "warmup",
    question: `What does it mean to z-score a signal cross-sectionally, and why is it usually the first thing you do to a raw factor?`,
    thinking: `Ask what decision the number feeds. In cross-sectional equity strategies you are ranking stocks against each other on the SAME date to decide relative weights -- you do not care whether earnings yield is 5% in absolute terms, you care whether it is high relative to the rest of today's universe. A cross-sectional z-score (subtract today's universe mean, divide by today's universe standard deviation, all within one date) puts every date on a common scale: mean 0, std 1. That gives you three things: comparability across dates (a z of 2 means the same "two sigmas rich" in 2010 and 2024), automatic removal of market-wide level shifts (if every stock's yield rises, z-scores are unchanged), and signals in units you can combine -- you can average a value z and a momentum z because both are dimensionless.`,
    answer: `For each date independently, subtract the mean across all stocks and divide by the standard deviation across all stocks. It converts a raw quantity into "how unusual is this stock versus its peers today", in units of standard deviations. You do it first because cross-sectional strategies trade relative attractiveness, it makes signals comparable across dates and combinable across factors, and it strips out market-wide level moves for free.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- one row per (date, ticker), column 'ey'
# holds raw earnings yield.

g = df.groupby('date')['ey']

# transform returns a result aligned to the original rows,
# which is exactly what you want for per-date operations.
mu = g.transform('mean')
sd = g.transform('std')

df['ey_z'] = (df['ey'] - mu) / sd

# Every date now has mean ~0 and std ~1 by construction:
check = df.groupby('date')['ey_z'].agg(['mean', 'std'])

# Note what this is NOT: a time-series z-score down each
# ticker's own history. That answers a different question
# ("is this stock rich vs its own past") and, done on the
# full sample, leaks future data. Cross-sectional z uses
# only today's row set -- no lookahead possible.`,
    trap: `Dividing by a standard deviation that includes extreme outliers. One data-error row with earnings yield of 900% inflates today's std and crushes every other stock's z toward zero. That is why winsorizing (a later card) comes BEFORE z-scoring.`,
  },
  {
    id: "qr-features-04-rank-vs-zscore",
    module: "features",
    title: "Rank vs z-score",
    difficulty: "core",
    question: `You are building a value factor from earnings yield. Why might you use the cross-sectional percentile rank instead of the z-score of the raw ratio?`,
    thinking: `Think about the distribution of the raw input. Fundamental ratios are ugly: earnings can be near zero (yield explodes), negative, or restated, so the cross-section has fat tails and genuine data errors. A z-score is built from the mean and standard deviation, and both are dominated by outliers -- one absurd value drags the mean and inflates the std, distorting the score of every other stock. Rank transforms ask only "is A bigger than B", so the worst any outlier can be is first or last -- its influence is capped by construction. Ranks are also invariant to any monotonic transform: rank of earnings yield equals rank of log earnings yield, so you stop arguing about functional form. The price you pay: ranks throw away magnitude. A stock 10 sigmas cheap and one 2 sigmas cheap can be adjacent ranks. If magnitude carries real signal, rank discards it.`,
    answer: `Rank is robust: a single outlier or data error can wreck the mean and std that a z-score depends on, but in a rank it can only occupy the top or bottom slot -- bounded influence. Ranks are also invariant to monotonic transforms and give a uniform, bounded output. The tradeoff is lost magnitude information: rank says cheaper-than, not how-much-cheaper. A common compromise is rank first, then map ranks to a normal shape, or winsorize and z-score.`,
    python: `import pandas as pd
import numpy as np

# df: long format, columns = date, ticker, ey (earnings yield,
# includes a few broken values like 9.5 = 950% yield).

g = df.groupby('date')['ey']

# Percentile rank in (0, 1] per date. pct=True divides by the
# count, so universes of different sizes are comparable.
df['ey_rank'] = g.rank(pct=True)

# Center it so it is long/short-ready: range ~(-0.5, 0.5].
df['ey_rank_c'] = df['ey_rank'] - 0.5

# Compare with the naive z-score on a date with one outlier:
mu = g.transform('mean')
sd = g.transform('std')
df['ey_z'] = (df['ey'] - mu) / sd
# On outlier dates, ey_z compresses all normal stocks toward 0
# (the outlier owns the std); ey_rank is unaffected.

# If you want normal-shaped scores WITH rank robustness:
# feed the rank through the inverse normal CDF.
from scipy.stats import norm
n = g.transform('count')
# shift ranks off the endpoints so norm.ppf stays finite
df['ey_gauss'] = norm.ppf(df['ey_rank'] * n / (n + 1))`,
    trap: `Claiming rank is strictly better. If the interviewer pushes "so why does anyone use z-scores?", the answer is magnitude: rank treats the gap between #1 and #2 the same as between #500 and #501. For signals where extremity itself predicts returns, ranking flattens your best information.`,
    followUp: `Your universe is 50 stocks on some dates and 3000 on others. Which of rank(pct=True) and z-score behaves more consistently across those dates, and why? (Rank -- percentiles are size-invariant; z-scores from 50 names are much noisier.)`,
  },
  {
    id: "qr-features-05-standardize-per-date",
    module: "features",
    title: "Standardize per date, not per asset",
    difficulty: "core",
    question: `A junior researcher z-scores each stock's signal against that stock's own full history instead of against the cross-section each date. Give two distinct reasons this is wrong for a cross-sectional strategy.`,
    thinking: `Separate the two failure modes, because interviewers want both. First: wrong comparison set. A cross-sectional strategy decides, each date, which stocks to hold versus which -- so the relevant question is "how does stock A compare to stocks B through Z today". Z-scoring A against its own past answers "is A unusual versus its own history", which is a time-series (timing) question. Mixing them means a stock that is always cheap relative to its own past but middling versus peers gets a big score it does not deserve in a relative-value book. Second, and independently fatal: using the FULL history means the mean and std on a 2015 date include data from 2020 -- lookahead bias, a form of using information not yet available. Even per-asset standardization done honestly must use expanding or rolling windows. The two errors are separable: wrong axis, and wrong information set.`,
    answer: `Reason one: it answers the wrong question. Cross-sectional strategies trade relative attractiveness within a date, so the normalization peer group must be that date's universe, not the stock's own past. Reason two: full-history stats use future data -- the mean and std applied to 2015 include 2020 observations, which is lookahead bias and inflates the backtest. Per-date standardization is immune to lookahead by construction, since it only touches rows that exist on that date.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- date, ticker, sig.

# WRONG on two axes at once: per-ticker AND full-sample.
# The 2015 rows are standardized with stats that include 2020.
gt = df.groupby('ticker')['sig']
df['z_wrong'] = (df['sig'] - gt.transform('mean')) / gt.transform('std')

# RIGHT for a cross-sectional strategy: per-date.
# Uses only rows visible on that date -- no lookahead possible.
gd = df.groupby('date')['sig']
df['z_cs'] = (df['sig'] - gd.transform('mean')) / gd.transform('std')

# If you truly WANT a per-asset (timing) score, it must be
# expanding or rolling so each row sees only its own past:
def ts_score(s):
    m = s.expanding(min_periods=252).mean()
    v = s.expanding(min_periods=252).std()
    return (s - m) / v
# sort by date within ticker first so 'expanding' means 'past'
df = df.sort_values(['ticker', 'date'])
df['z_ts'] = df.groupby('ticker')['sig'].transform(ts_score)`,
    trap: `Giving only the lookahead reason. Even with an honest expanding window, per-asset standardization is still the wrong axis for a cross-sectional book -- that half of the answer shows you understand what the portfolio construction actually consumes.`,
    followUp: `When WOULD a per-asset expanding z-score be the right choice? (Timing strategies -- e.g. scaling exposure to one asset by how stretched its own signal is versus its own past.)`,
  },
  {
    id: "qr-features-06-sector-demean",
    module: "features",
    title: "Sector neutralization by demeaning",
    difficulty: "core",
    question: `Your value factor is persistently long banks and short tech. How do you sector-neutralize it, and what is the simplest implementation?`,
    thinking: `First diagnose why this happens: value ratios are not comparable across industries. Banks structurally trade at low price-to-book, tech at high -- so a raw cross-sectional ranking of book-to-price is largely a sector bet in disguise, and your "value" P&L is really one big rotation trade that lives or dies on sectors. Ask what you actually want to reward: being cheap RELATIVE TO YOUR PEERS. The simplest fix is to demean within each (date, sector) group -- subtract the sector's average score from each member. After that, every sector's scores sum to zero, so equal-sized long and short books have zero net sector exposure by construction. Demeaning is exactly a regression of the signal on sector dummy variables, keeping the residual -- so this is the one-hot special case of the general regression-neutralization machinery.`,
    answer: `Subtract the sector mean of the signal within each date -- group by date and sector, demean. The residual measures cheapness versus sector peers, and each sector's scores now sum to zero, killing the structural bank-vs-tech bet. This is equivalent to regressing the signal on sector dummies each date and keeping residuals. Often you also re-standardize within sector so each sector contributes comparable risk.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- date, ticker, sector, sig (value z-score).

# Demean within (date, sector): each stock is now scored
# against its own sector's average, not the whole market.
grp = df.groupby(['date', 'sector'])['sig']
df['sig_sn'] = df['sig'] - grp.transform('mean')

# Optional but common: also rescale within sector so a
# tight-dispersion sector (utilities) and a wide one (tech)
# contribute comparable score magnitudes.
df['sig_snz'] = df['sig_sn'] / grp.transform('std')

# Verify neutrality: sector sums should be ~0 on every date.
check = df.groupby(['date', 'sector'])['sig_sn'].sum()
assert check.abs().max() < 1e-9

# Caveat to volunteer: tiny sectors are dangerous. Demeaning a
# 2-stock sector forces the pair to be exact opposites, which
# is noise, not signal. Consider merging small sectors or
# requiring a minimum group size before neutralizing.
sizes = df.groupby(['date', 'sector'])['ticker'].count()`,
    trap: `Demeaning over the whole sample instead of per date -- sector means drift over time, so a static demean leaves time-varying sector bets in place. The groupby must include the date.`,
    followUp: `Demeaning forces zero exposure. When might you instead SHRINK sector bets rather than zero them -- and what would you need to believe about value's sector-selection ability? (If part of the factor's alpha genuinely comes from picking cheap sectors, full neutralization deletes that P&L.)`,
  },
  {
    id: "qr-features-07-lag-structure",
    module: "features",
    title: "Lagging features vs returns",
    difficulty: "core",
    question: `Features and returns live in the same daily panel. Walk me through how you align a feature with the return it is supposed to predict. Where exactly does shift() go, and what is the off-by-one that kills backtests?`,
    thinking: `Fix the timeline in your head before touching code. A feature computed from data through Monday's close is knowable Monday night. The earliest you can trade on it is Tuesday (realistically Tuesday's close for a close-to-close backtest), so the return it can claim credit for is Tuesday close to Wednesday close -- roughly two days after the feature date under conservative accounting. The classic off-by-one: pairing Monday's feature with Monday's return. Monday's return ends at Monday's close -- the very price that went INTO the feature. For a momentum feature this manufactures instant, fake predictive power because the feature and the "future" return share a price. Convention matters too: decide whether you shift the feature forward or shift returns back to create a fwd_ret column, then do exactly one of them. Teams that do both, or neither, in different files, ship lookahead. In long format, every shift must be inside a groupby('ticker') or you leak across tickers.`,
    answer: `Timestamp the feature at the moment it is knowable, then pair it with a return that starts strictly after that moment plus your execution delay -- for close-based daily data, feature from Monday's close predicts at best the Tuesday-to-Wednesday return. Implement it once, in one place: either build fwd_ret = ret shifted back, or lag features forward -- never both. In long format, shift inside groupby('ticker') so one ticker's history never bleeds into another's.`,
    python: `import pandas as pd
import numpy as np

# df: long format, sorted by (ticker, date) -- sorting first is
# mandatory or shift() scrambles time order.
df = df.sort_values(['ticker', 'date'])

g = df.groupby('ticker')

# Daily close-to-close return, per ticker.
df['ret'] = g['close'].pct_change()

# Forward return the feature is allowed to predict:
# shift(-1) alone pairs Monday's feature with Tue's return,
# which assumes you traded AT Monday's close instantly.
# shift(-2) prices in a 1-day execution delay -- conservative.
df['fwd_ret'] = g['ret'].shift(-2)

# WRONG (the classic): corr(feature_t, ret_t). Monday's return
# ends at the close that the feature was computed FROM --
# shared price, fake alpha.
wrong_ic = df['sig'].corr(df['ret'])

# RIGHT: feature vs strictly-later return.
right_ic = df['sig'].corr(df['fwd_ret'])
# For real momentum signals, wrong_ic >> right_ic. A big gap
# between the two is itself a lookahead alarm bell.`,
    trap: `Shifting without groupby in long format: df['sig'].shift(1) hands ticker AAPL's last row to ticker AAPL's successor in the sort order -- silent cross-ticker contamination that no error message will ever surface.`,
    followUp: `Your data vendor stamps fundamentals with the fiscal period end date, not the release date. How does that change the lag you need? (You must lag to the availability date -- see the point-in-time module -- often 45-90 days, not 1-2.)`,
  },
  {
    id: "qr-features-08-momentum-reversal",
    module: "features",
    title: "Momentum 12-1 and short-term reversal",
    difficulty: "core",
    question: `The classic momentum factor is the 12-month return EXCLUDING the most recent month. Why skip the last month, and how do you build both momentum and short-term reversal features?`,
    thinking: `The skip encodes an empirical fact: at horizons of roughly one month and shorter, equity returns tend to REVERSE (last month's winners underperform), while at 3-12 month horizons they CONTINUE (winners keep winning). If you build 12-month momentum without skipping, the most recent month's reversal effect sits inside your momentum feature and partially cancels it -- you have two opposing signals mashed into one number. Separating them gives you two cleaner features: 12-1 momentum (return from t-12 months to t-1 month) and short-term reversal (negative of the last month's return), which you can weight independently. Mechanically, think in prices: the return from 252 days ago to 21 days ago is price(t-21) divided by price(t-252), minus 1. Always build these from split- and dividend-adjusted prices, or a 2-for-1 split becomes a fake -50% "reversal" event.`,
    answer: `Returns mean-revert at horizons under about a month but trend at 3-12 months, so the most recent month inside a plain 12-month return fights the momentum signal. Skipping it separates two opposite-signed effects into two clean features: momentum, price at t minus 21 days over price at t minus 252 days, minus one; and reversal, the negative of the trailing 21-day return. Both must be computed on adjusted prices.`,
    python: `import pandas as pd
import numpy as np

# px: wide DataFrame of ADJUSTED closes (splits/dividends
# folded in -- otherwise corporate actions masquerade as
# gigantic reversal events).

# 12-1 momentum: return from t-252 to t-21 trading days.
# Read it as: where the price was 1 month ago, relative to
# where it was 12 months ago.
mom_12_1 = px.shift(21) / px.shift(252) - 1

# Short-term reversal: bet AGAINST the last month's move.
# Note the leading minus sign -- recent winners get low scores.
strev = -px.pct_change(21)

# Sanity check the decomposition: the pieces multiply back to
# the plain 12-month return (in gross terms):
# (1 + mom_12_1) * (1 + last month) = 1 + full 12m return.
full_12m = px.pct_change(252)
recon = (1 + mom_12_1) * (1 + px.pct_change(21)) - 1
gap = (recon - full_12m).abs().max().max()   # ~0 up to float error

# Then cross-sectionally rank/z-score each per date before use
# (see earlier cards) -- raw returns are not comparable across
# vol regimes.`,
    trap: `Building momentum from unadjusted prices. A stock that split 2-for-1 six months ago shows a raw price drop of 50%, so it lands at the bottom of your momentum ranks -- you end up systematically shorting companies whose stock did well enough to split.`,
    followUp: `Momentum computed this way only updates meaningfully as the window rolls. What is its natural rebalance frequency and what happens to transaction costs if you trade it daily? (It is a slow signal -- daily trading churns costs for near-zero new information.)`,
  },
  {
    id: "qr-features-09-winsorize",
    module: "features",
    title: "Winsorizing features",
    difficulty: "core",
    question: `Before z-scoring a fundamental feature, you winsorize it at the 1st and 99th percentiles per date. What is winsorizing, why per date, and why before the z-score rather than after?`,
    thinking: `Winsorizing means clipping: values above the 99th percentile are set equal to the 99th percentile, values below the 1st are set to the 1st -- you cap outliers instead of deleting them. Ask why the order of operations matters: the z-score's mean and std are computed FROM the data, so if one broken row (earnings restated as 100x too large) is still present, it inflates the std and drags the mean before you ever standardize -- every other stock's z-score is distorted by one bad row. Clip first, and the stats are computed on sane data. Clipping after z-scoring only trims the visible symptom while leaving the distortion baked into everyone else's scores. Per date, because the cross-sectional distribution shifts over time -- a fixed global threshold that is the 99th percentile in 2010 might be the 80th in a 2020 bubble, silently clipping real signal.`,
    answer: `Winsorizing clips values beyond chosen percentiles to those percentile values, capping outlier influence without dropping rows. Do it per date because the cross-sectional distribution drifts, so thresholds must be relative to that day's universe. Do it BEFORE z-scoring because the z-score's own mean and std are contaminated by outliers -- clipping afterward trims the one bad score but leaves everyone else's scores distorted by the inflated std.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- date, ticker, feat (raw fundamental ratio
# with occasional data errors 100x off).

def winsorize(s):
    # Percentiles computed WITHIN this date's cross-section.
    lo = s.quantile(0.01)
    hi = s.quantile(0.99)
    return s.clip(lower=lo, upper=hi)

# transform applies per group and realigns to original rows.
df['feat_w'] = df.groupby('date')['feat'].transform(winsorize)

# NOW standardize -- mean/std computed on clipped, sane data.
g = df.groupby('date')['feat_w']
df['feat_z'] = (df['feat_w'] - g.transform('mean')) / g.transform('std')

# Contrast with clip-after-z (the weaker fix): the outlier's
# huge z gets capped, but the std it inflated already shrank
# every other stock's z toward zero. The damage is upstream.

# Report how much clipping actually happened -- if 10% of rows
# are being clipped, your thresholds or your data need a look.
clipped = (df['feat'] != df['feat_w']).groupby(df['date']).mean()`,
    trap: `Winsorizing at fixed absolute thresholds ("cap PE at 100") over the whole sample -- that is a global, distribution-blind rule that clips different fractions of the universe in different regimes and can even embed lookahead if the thresholds were tuned on the full sample.`,
    followUp: `You saw rank transforms earlier. When does winsorize-then-zscore beat rank, and vice versa? (Winsorize keeps interior magnitude information; rank is more robust when tails are pure noise or errors.)`,
  },
  {
    id: "qr-features-10-interaction-terms",
    module: "features",
    title: "Interaction features",
    difficulty: "core",
    question: `A PM suspects value works better among high-quality companies. How do you build an interaction feature to capture that, and what discipline keeps interaction-mining from becoming overfitting?`,
    thinking: `An interaction term captures a CONDITIONAL effect: not "value works" or "quality works", but "value works more when quality is high". The natural construction is the product of the two standardized signals -- standardize first, because the product of raw, differently-scaled variables is dominated by whichever has bigger units, and multiply z-scores so the interaction is symmetric and centered. A positive product means the signals agree (both high or both low). But immediately ask the overfitting question: with 20 base signals you have 190 pairwise products, and testing 190 new features guarantees several look great by chance -- this is the multiple-testing problem from the stats module wearing a different hat. Discipline means: only build interactions you can articulate an economic reason for BEFORE testing, count every interaction you tried when judging significance, and confirm out-of-sample.`,
    answer: `Standardize both signals cross-sectionally per date, then take their product, then re-standardize the product per date -- that scores stocks where the signals agree. The danger is combinatorics: pairwise interactions grow quadratically, and mining them is multiple testing in disguise. Restrict to hypotheses with a stated economic rationale, track the total number tried, apply a multiple-testing haircut to significance, and demand out-of-sample confirmation.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- date, ticker, value_z, quality_z (already
# winsorized and z-scored per date -- prerequisites matter:
# the product of raw unscaled features is meaningless).

# The interaction: high when signals AGREE (both cheap+good,
# or both expensive+bad -- the short side of the story).
df['vxq'] = df['value_z'] * df['quality_z']

# Products of two ~N(0,1) variables are not std-1 and have fat
# tails, so re-standardize per date before combining with
# other z-scored signals.
g = df.groupby('date')['vxq']
df['vxq_z'] = (df['vxq'] - g.transform('mean')) / g.transform('std')

# Equivalent framing an interviewer may probe: a conditional
# sort. Compute value's predictive power separately inside
# quality buckets -- if value's IC is higher in the top quality
# tercile than the bottom, the interaction story has legs.
df['q_bucket'] = df.groupby('date')['quality_z'].transform(
    lambda s: pd.qcut(s, 3, labels=False)
)
ic_by_bucket = df.groupby('q_bucket').apply(
    lambda d: d['value_z'].corr(d['fwd_ret'], method='spearman')
)`,
    trap: `Multiplying raw features without standardizing first. The product inherits the units and skew of both inputs, so it mostly re-ranks by whichever feature has the wilder scale -- the "interaction" is an artifact of units, not a conditional effect.`,
    followUp: `Your interaction has correlation 0.6 with plain value. Does it add anything? How would you test its INCREMENTAL value? (Regress the interaction on the base signals per date and test whether the residual still predicts returns.)`,
  },
  {
    id: "qr-features-11-beta-neutralize",
    module: "features",
    title: "Beta neutralization via regression",
    difficulty: "hard",
    question: `Your signal is correlated with market beta, so the "alpha" is partly a disguised market bet. Neutralize the signal to beta with a cross-sectional regression, fully vectorized -- no loop over dates. Walk me through it.`,
    thinking: `First be precise about what neutralization means here: each date, regress the signal on beta across stocks and keep the residual -- the part of the signal orthogonal to (uncorrelated with) beta on that date. The residual has, by construction, zero cross-sectional correlation with beta, so a portfolio built from it carries no systematic beta tilt. Sector demeaning was the special case where the regressor was a set of dummy variables; here the regressor is continuous. Then think implementation: a Python loop over 5000 dates calling a regression library is slow and un-idiomatic. For a single regressor, ordinary least squares has a closed form -- slope equals the covariance of x and y over the variance of x -- and both are just sums of demeaned products, which groupby transforms compute for all dates at once. Finally, add the practical guards: betas are themselves estimates (noisy inputs), and a handful of extreme beta values can dominate the per-date slope, so winsorize beta first.`,
    answer: `Each date, regress signal on beta cross-sectionally and keep residuals -- the component orthogonal to beta. Vectorize with the closed-form OLS slope: demean signal and beta within each date, slope equals the per-date sum of their product over the per-date sum of squared demeaned beta, residual equals demeaned signal minus slope times demeaned beta. All of it is groupby-transform arithmetic, no date loop. Winsorize beta first since estimated betas have noisy tails.`,
    python: `import pandas as pd
import numpy as np

# df: long format -- date, ticker, sig (z-scored signal),
# beta (estimated market beta -- itself noisy, ideally
# winsorized upstream).

gd = df.groupby('date')

# Step 1: demean both within each date. OLS with an intercept
# on demeaned data has a pure slope -- intercept handled free.
df['x'] = df['beta'] - gd['beta'].transform('mean')
df['y'] = df['sig'] - gd['sig'].transform('mean')

# Step 2: closed-form single-regressor OLS, per date at once.
# slope_d = sum(x*y within d) / sum(x*x within d)
df['xy'] = df['x'] * df['y']
df['xx'] = df['x'] * df['x']
num = df.groupby('date')['xy'].transform('sum')
den = df.groupby('date')['xx'].transform('sum')
slope = num / den

# Step 3: residual = the beta-orthogonal part of the signal.
df['sig_bn'] = df['y'] - slope * df['x']

# Verify: per-date correlation with beta is ~0 by construction.
df['chk'] = df['sig_bn'] * df['x']
resid_dot_beta = df.groupby('date')['chk'].sum()   # ~0 each date

# Extension: multiple regressors (beta + size + sectors) needs
# per-date matrix OLS -- np.linalg.lstsq per date, or stack
# dummies and use a risk-model library. Same idea: keep resid.`,
    trap: `Neutralizing by regressing over the POOLED panel (one regression across all dates and stocks). That removes the average relationship, but the signal-beta relationship varies by date -- pooled residuals still carry large date-specific beta bets, which is exactly what you were hired to remove.`,
    followUp: `Betas are estimated with error. What does errors-in-variables do to your neutralization -- do you remove too much beta exposure or too little? (Attenuation: the slope is biased toward zero, so you under-neutralize and residual beta risk remains.)`,
  },
  {
    id: "qr-features-12-window-choice",
    module: "features",
    title: "Choosing lookback windows",
    difficulty: "hard",
    question: `How do you choose the lookback window or halflife for a feature -- say a volatility estimate or a momentum signal? "Grid search the backtest" is not an acceptable answer.`,
    thinking: `Recognize this as a bias-variance tradeoff wearing trading clothes. A short window reacts fast (low bias when the world changes) but is built from few observations (high variance -- noisy estimates, jumpy features, high turnover, high costs). A long window is stable but stale: it averages over regimes that no longer apply. So ask three questions before any backtest. One: what is the timescale of the thing being measured? Volatility clusters over weeks-to-months, so halflives of 10-60 days are defensible a priori; valuation mispricings correct over quarters-to-years. Two: what turnover can the strategy afford? Window length is a turnover dial -- costs put a floor on it. Three: how much data does the estimate need to be stable -- a 5-day std is mostly noise. THEN check robustness: performance should degrade gently across neighboring windows. If 60 days is great and 50 and 70 are mediocre, you found noise, and grid-searching harder only finds more of it -- that is the multiple-testing trap.`,
    answer: `Pick the window from first principles, not from the backtest: match it to the physical timescale of the effect, to the turnover and cost budget the strategy can carry, and to the minimum sample the statistic needs for stability. Then verify robustness -- a real effect performs similarly across a broad neighborhood of windows. A sharp peak at one window is the signature of an overfit parameter, and optimizing it in-sample is multiple testing that will not survive out-of-sample.`,
    trap: `Grid-searching 20 windows and reporting the best one without a multiple-testing haircut. The best of 20 noisy backtests looks good by order statistics alone -- the interviewer is checking whether you know that IS the crime, not a detail of it.`,
    followUp: `If two adjacent halflives both look fine, is there a way to avoid choosing at all? (Blend them -- averaging features across a few windows reduces parameter risk, at slight cost in interpretability.)`,
  },
  {
    id: "qr-features-13-neutralize-or-not",
    module: "features",
    title: "The cost of neutralization",
    difficulty: "hard",
    question: `Neutralization always throws away part of your signal. How do you decide whether a factor should be sector- and beta-neutralized, rather than doing it by default?`,
    thinking: `Frame it as a decomposition question. Any cross-sectional signal splits into a within-group part (stock picks relative to sector peers) and an across-group part (implicit sector and beta bets). Neutralizing deletes the second part -- which is only correct if that part carries no alpha, or carries alpha you are not allowed or not paid to take. So measure before deleting: compute the signal's predictive power (IC) separately for the within-sector component and the sector-average component. If nearly all predictive power is within-sector, neutralization discards mostly risk and keeps mostly alpha -- easy call. If the sector component genuinely predicts, full neutralization is burning P&L, and shrinking the bets (partial neutralization) beats zeroing them. Then overlay the non-statistical constraints: the mandate (a market-neutral fund cannot carry beta regardless of alpha), the risk model (unrewarded exposures eat the risk budget), and capacity. The decision is a measurement plus a constraint, never a reflex.`,
    answer: `Decompose the signal into within-sector and across-sector components and measure the predictive power of each separately. Neutralize fully when the across-group component is unrewarded risk -- which is the common empirical finding -- but if it demonstrably predicts, shrink rather than zero the exposure. Then apply constraints that trump statistics: mandate limits on beta, the risk budget, and whether investors are paying you for stock selection or for sector rotation they could buy cheaper elsewhere.`,
    trap: `Answering "always neutralize, it reduces risk" -- true but incomplete, and it signals reflex over reasoning. The examiner wants you to acknowledge neutralization has a price measured in deleted alpha, and that the price is measurable before you pay it.`,
    followUp: `Sketch the measurement: how exactly would you estimate the IC of the sector-bet component alone? (Replace each stock's signal with its date-sector mean, correlate that against forward returns -- the sector-average signal's IC.)`,
  },
  {
    id: "qr-features-20260808-signal-combination",
    module: "features",
    title: "Combining signals: rank-average vs z-score-average",
    difficulty: "core",
    question: `You have three raw signals, differently scaled and with different tail behavior, and you want one composite score per name per day. Walk me through rank-averaging versus z-score-averaging, and when you would pick one over the other.`,
    thinking: `Both start with the same cross-sectional standardization problem, then diverge on what they keep. Z-score-averaging preserves MAGNITUDE information -- a name two standard deviations out contributes more than one at 0.2 -- but exactly because it preserves magnitude, it is sensitive to fat tails: one signal with a single wild outlier can dominate the composite even after standardizing, since z can be arbitrarily large while every other signal sits near zero. Rank-averaging throws magnitude away and keeps only ORDER, which makes it robust to outliers and to differing distribution shapes across signals -- but it treats a huge true edge and a marginal one as equally spaced, which can understate genuinely differentiated conviction. There is a second issue orthogonal to this choice: naive averaging of correlated signals double-counts whatever they share. Default to rank-averaging for production robustness unless you have controlled for outliers -- winsorized z-scores -- and specifically want to preserve magnitude.`,
    answer: `Z-score-averaging keeps magnitude information but lets fat-tailed outliers in any one signal dominate the composite. Rank-averaging keeps only relative order, which is robust to outliers and mismatched distributions but discards conviction strength. Default to rank-averaging in production; use winsorized z-score-averaging when you specifically need magnitude and have controlled for outliers first. Either way, check pairwise correlation before averaging -- equal weights on correlated signals double-count the shared component.`,
    python: `import pandas as pd
import numpy as np

# signals: DataFrame indexed by date, MultiIndex columns (ticker, signal_name)
# cross-sectional operations, so group by date (axis=0 groupby on the index)

def rank_avg(df: pd.DataFrame) -> pd.Series:
    # rank within each date, 0-1 scaled so signals with different
    # counts of names still combine on the same footing
    ranks = df.groupby(level=0).rank(pct=True)
    return ranks.mean(axis=1)          # equal-weight the ranks, not the raw values

def zscore_avg(df: pd.DataFrame) -> pd.Series:
    def z(day: pd.DataFrame) -> pd.DataFrame:
        clipped = day.clip(day.quantile(0.01), day.quantile(0.99), axis=1)
        return (clipped - clipped.mean()) / clipped.std()
    z_scores = df.groupby(level=0).apply(z)   # winsorize BEFORE standardizing
    return z_scores.mean(axis=1)

composite_rank = rank_avg(signals)
composite_z = zscore_avg(signals)`,
    trap: `Averaging the raw, unstandardized signals directly -- "signal1 + signal2 + signal3, divide by 3" -- and letting whichever one happens to have the largest native scale silently dominate the composite. Standardization has to happen before combination, every time, not after.`,
    followUp: `Two of your three signals have 0.8 correlation with each other and only 0.1 with the third. Equal-weighting still weights the correlated pair 2:1 against the third. How would you fix the weighting?`,
  },
  {
    id: "qr-features-20260809-vol-scaling",
    module: "features",
    title: "Vol-scaling a signal before it goes into the book",
    difficulty: "core",
    question: `Two momentum signals have identical rank-IC, but one is computed on high-volatility small caps and the other on low-volatility large caps. A teammate suggests dividing each stock's raw return-based feature by that stock's own trailing realized volatility before ranking, calling it "vol-scaling". What problem does that fix, and what does it NOT fix?`,
    thinking: `Separate two different vol-related problems that get conflated. A raw return-based feature -- say a trailing 21-day return -- has bigger absolute magnitude for a 60%-vol stock than a 15%-vol stock purely from noise, not stronger signal. Dividing by trailing realized vol converts the feature into units of "how many sigmas did this move", putting every stock on comparable footing before cross-sectional ranking, so the ranking is not mechanically dominated by whichever names happen to be the most volatile -- a real, useful fix. What vol-scaling the FEATURE does nothing about: the resulting PORTFOLIO's dollar risk. If you rank the scaled feature and weight naively by rank, high-vol names can still end up with large dollar weights, because equalizing each name's realized risk contribution in the book is a separate design choice made at weight construction, not something that falls out of feature scaling for free.`,
    answer: `Vol-scaling the raw feature (dividing by each stock's trailing realized vol) puts stocks with different volatility regimes on comparable footing before ranking, so the cross-sectional signal is not just detecting which stocks happen to be more volatile. It does NOT by itself control the portfolio's dollar risk: a separate, later step -- typically inverse-vol position sizing at weight construction -- is needed to equalize each name's realized risk contribution in the actual book. Feature-level and portfolio-level vol scaling solve different problems, and both are usually needed.`,
    python: `import pandas as pd
import numpy as np

# ret: wide DataFrame of daily returns, dates x tickers
# raw momentum feature: trailing 21-day compound return
raw_mom = (1 + ret).rolling(21).apply(lambda x: x.prod() - 1, raw=True)

# trailing realized vol, annualized, used as the scaling denominator
rv = ret.rolling(63, min_periods=40).std() * np.sqrt(252)

# vol-scaled feature: roughly "how many sigmas did this stock move",
# putting a calm large cap and a wild small cap on comparable footing
mom_scaled = raw_mom / rv

# cross-sectional rank AFTER scaling -- now dominated by genuine relative
# strength, not by which names happen to carry the most volatility
rank_scaled = mom_scaled.rank(axis=1, pct=True)

# what scaling the FEATURE does NOT do: control dollar risk in the book.
# ranking on mom_scaled and weighting naively by rank can still hand a
# 70%-vol small cap the same dollar weight as a 15%-vol large cap --
# that needs its OWN inverse-vol step at portfolio construction:
weight_from_rank = rank_scaled.sub(rank_scaled.mean(axis=1), axis=0)
risk_scaled_weight = weight_from_rank / rv          # separate, deliberate step
risk_scaled_weight = risk_scaled_weight.div(risk_scaled_weight.abs().sum(axis=1), axis=0)`,
    trap: `Assuming that because the feature was vol-scaled, the portfolio built from it is automatically risk-balanced across names. Feature scaling and position scaling are separate decisions, often computed from different vol estimates over different windows -- conflating them is how a book ends up silently overweighting the volatile names its feature step was supposed to have neutralized.`,
    followUp: `Your vol estimate for scaling and your vol estimate used later for position sizing use different lookback windows. In a volatility regime shift, what specific mismatch does that create between the signal's intended balance and the book's realized risk?`,
  },
  {
    id: "qr-features-20260810-ewma-vs-sma",
    module: "features",
    title: "EWMA vs SMA: halflife choice and warm-up bias",
    difficulty: "core",
    question: `You are building a volatility feature and deciding between a simple rolling window (equal weight over the last N days) and an exponentially weighted moving average with a halflife. Why would you pick one over the other, and what is the warm-up problem each has at the start of a series?`,
    thinking: `Frame the choice as what weight profile you want on the past. A rolling window gives every one of the last N days identical weight and then a hard, discontinuous drop to zero for day N+1 -- so the estimate can jump sharply the day an old extreme observation rolls OUT of the window, even though nothing new happened. An EWMA instead decays weight smoothly and geometrically forever, controlled by a halflife (the number of periods for a weight to fall to half), so old information fades gradually rather than vanishing at a cliff -- generally more realistic, and it reacts faster to genuine regime shifts since the most recent observation always carries meaningful weight. The tradeoff is interpretability: a window's length has a literal count-of-days meaning; an EWMA's effective memory needs translating (via the halflife) to compare against a window choice. Both have a warm-up problem: a rolling window correctly returns NaN for the first N-1 rows, honestly signaling "not enough data yet", while an EWMA's default weighting normalizes by the weights seen so far and produces a number from day one -- disproportionately influenced by the few observations available, and not trustworthy at face value.`,
    answer: `A rolling window weights the last N days equally, then drops to zero abruptly when a day exits the window -- so an old extreme value's exit can move the feature with no new information, and it is easy to reason about since N is literally a day count. An EWMA decays weight smoothly forever via a halflife, avoiding the cliff and reacting faster to genuine shifts, but its window has no hard edge and needs the halflife-to-window conversion to compare against a rolling choice. Warm-up: the rolling window correctly returns NaN for the first N-1 rows; the EWMA's default weighting silently produces a number from day one that is unreliable until enough observations have accumulated.`,
    python: `import pandas as pd
import numpy as np

rets = pd.Series(np.random.default_rng(0).normal(0, 0.01, 300))

# rolling window: hard cutoff, equal weight -- correctly NaN for warm-up
vol_roll = rets.rolling(20).std()
print(vol_roll.isna().sum())   # 19: honest "not enough data yet"

# EWMA: smooth geometric decay, no hard edge, controlled by halflife
vol_ewma = rets.ewm(halflife=10, min_periods=10).std()
print(vol_ewma.isna().sum())   # 9, via min_periods -- still enforce a floor

# translate halflife to an "effective window" for intuition when
# comparing against a rolling-window choice
hl = 10
decay = 0.5 ** (1.0 / hl)
n_eff = 1.0 / (1.0 - decay)
print(round(n_eff, 1))   # roughly how many days carry most of the weight`,
    trap: `Calling ewm(...).std() with the default min_periods of zero on a fresh series and trusting day-two's output as much as day-two-hundred's. The weighting renormalizes by whatever has been observed so far, so it never returns NaN -- always set min_periods to a sensible floor rather than relying on the absence of NaN as a sign the estimate is trustworthy.`,
    followUp: `You switch a live volatility feature from a 20-day rolling window to a halflife-10 EWMA and P&L on a vol-targeting strategy improves modestly but turnover rises noticeably. What does that trade-off tell you about the responsiveness the EWMA bought you?`,
  },
  {
    id: "qr-features-20260811-signal-halflife",
    module: "features",
    title: "Estimating a signal's natural half-life",
    difficulty: "core",
    question: `Your cross-sectional ranks for a signal change somewhat every day. Before picking a rebalance frequency, how do you estimate the signal's own natural holding period from its autocorrelation, and how does that number discipline your turnover budget?`,
    thinking: `Define the right autocorrelation first: what you actually want is how quickly the CROSS-SECTIONAL RANKING churns, not how smooth any one stock's raw signal value looks over time -- a signal can look perfectly smooth per-stock while every stock moves together, which leaves relative ranks (the thing you actually trade) unstable. So compute, for each lag k, the average cross-sectional correlation (or rank correlation) between today's signal and the signal k days ago, across stocks and dates, and watch it decay from 1 at lag 0 toward 0. The lag where that decay crosses roughly 0.5 is a natural half-life: a rough answer to how many days pass before today's ranking has genuinely become a different ranking, independent of any backtest. That number should set your rebalance cadence directly -- rebalancing much faster than the half-life pays trading costs to chase noise-level reshuffling of ranks that have not really moved yet, while rebalancing much slower than it means holding positions built on rankings that have already substantially decayed away, giving up edge you could have captured. It also gives you a principled anchor for the smoothing half-life used in turnover control, rather than picking that parameter independently by backtest search.`,
    answer: `Compute the average cross-sectional (rank) correlation between the signal today and the signal k days ago, for a range of lags, and find the lag where it crosses about 0.5 -- that is the signal's natural half-life. Rebalancing much faster than that half-life trades on noise-level rank churn that has not really happened yet; rebalancing much slower gives up edge to ranks that have already decayed. The measured half-life should also set the smoothing parameter used for turnover control, rather than treating that as an independent free parameter to search over.`,
    python: `import pandas as pd
import numpy as np

# sig: wide DataFrame, dates x tickers, cross-sectional signal (already
# z-scored or ranked per date -- see earlier cross-sectional cards)

def cross_sectional_autocorr(sig, max_lag=20):
    # average, across dates, of the cross-sectional correlation between
    # today's signal row and the signal row k days earlier -- NOT a
    # per-stock time-series autocorrelation, which answers a different
    # question (level smoothness, not ranking churn)
    out = {}
    for k in range(0, max_lag + 1):
        shifted = sig.shift(k)
        # corrwith computes one correlation per DATE across the columns
        # (tickers), then we average those daily correlations over time
        per_date_corr = sig.corrwith(shifted, axis=1)
        out[k] = per_date_corr.mean()
    return pd.Series(out)

acf = cross_sectional_autocorr(sig, max_lag=30)

# half-life: first lag where the decay crosses 0.5
half_life = (acf < 0.5).idxmax()
print(half_life, acf.loc[[0, half_life, min(half_life * 2, 30)]])

# use it directly as the smoothing dial from the turnover-control card:
# target.ewm(halflife=half_life).mean()`,
    trap: `Measuring the autocorrelation of each stock's raw signal VALUE over its own time series instead of the cross-sectional ranking. A slow-moving market-wide trend can make every stock's raw value look smooth and highly autocorrelated while the RELATIVE ORDER between stocks -- the only thing a cross-sectional long-short book actually trades -- churns rapidly underneath it; the level-based measurement then recommends a rebalance frequency far too slow for what the ranks are actually doing.`,
    followUp: `Your measured half-life is 5 days in one regime and 15 days in another. What does that instability itself tell you, and would you rather set the rebalance cadence from the average or from the fast regime? (It suggests the signal's mechanism itself is regime-dependent; sizing for the fast regime's half-life is the conservative choice, since rebalancing too slowly during a fast regime bleeds edge, while rebalancing too fast during a slow regime only costs a little extra turnover.)`,
  },
  {
    id: "qr-features-20260812-orthogonalize-signals",
    module: "features",
    title: "Orthogonalizing a new signal against an existing one",
    difficulty: "hard",
    question: `You already trade a value signal. A researcher proposes a new quality signal, and its cross-sectional correlation with value is 0.6. Before you consider quality as an independent addition to the book, what do you do, and why not just combine them with a rank-average like usual?`,
    thinking: `A 0.6 cross-sectional correlation means the two signals share a lot of common variation, so a naive rank-average mostly re-weights toward whatever they already agree on -- it looks like diversification but understates how redundant they are. What you actually want to know is whether quality carries information BEYOND value. The tool is cross-sectional regression: each date, regress quality on value and keep the RESIDUAL, the part value cannot explain -- by construction that residual is uncorrelated with value on that date. Then re-test the residual's own IC against forward returns. Near-zero IC means quality was mostly a noisier restatement of value; a residual IC that survives means you found genuinely incremental information. Note this is a different use of regression than beta-neutralization -- the thing being regressed out is another alpha signal, not a risk factor, and the goal is establishing incremental content, not risk neutrality.`,
    answer: `Cross-sectionally regress the new signal on the existing one each day and keep the residual -- the part of quality that value doesn't explain, orthogonal to value by construction. Then re-test that residual's own IC against forward returns. A naive rank-average with a signal correlated at 0.6 mostly just re-weights toward their shared component, understating how redundant they are; the residual test tells you honestly whether quality adds incremental information or is largely a noisier restatement of value.`,
    python: `import pandas as pd
import numpy as np

# panel: one row per (date, ticker); value/quality already cross-sectionally
# z-scored per date
panel = pd.DataFrame({"date": dates, "ticker": tickers,
                       "value": value_z, "quality": quality_z, "fwd_ret": fwd_ret})

def orthogonalize(day: pd.DataFrame) -> pd.Series:
    # regress quality on value WITHIN this date's cross-section only
    x = day["value"].to_numpy()
    y = day["quality"].to_numpy()
    beta = np.cov(x, y, ddof=0)[0, 1] / np.var(x)      # single-predictor OLS slope
    resid = y - beta * (x - x.mean()) - y.mean()
    return pd.Series(resid, index=day.index)

panel["quality_orth"] = (
    panel.groupby("date", group_keys=False)[["value", "quality"]].apply(orthogonalize)
)

# sanity check: residual should be ~uncorrelated with value, PER DATE
one_day = panel[panel["date"] == panel["date"].iloc[0]]
assert abs(one_day["value"].corr(one_day["quality_orth"])) < 1e-6

# test the RESIDUAL's IC against forward returns, not raw quality's
ic_orth = panel.groupby("date").apply(
    lambda d: d["quality_orth"].corr(d["fwd_ret"], method="spearman")
)`,
    trap: `Skipping straight to a rank-average of value and quality because "more signals is better." With 0.6 correlation, the combination is dominated by their shared component; you may be adding turnover and cost without adding any real incremental predictive power, and you won't find out until the residual test.`,
    followUp: `The residual's IC is positive but noticeably smaller than quality's raw, un-orthogonalized IC. Is that a red flag, or exactly what you should expect -- and what did the raw IC number actually measure once you know the two signals are correlated?`,
  },
  {
    id: "qr-features-20260813-qcut-vs-zscore",
    module: "features",
    title: "Quantile bucketing vs continuous z-scoring",
    difficulty: "core",
    question: `You have a raw value signal, book-to-price, that you want to turn into a tradeable cross-sectional feature. One teammate cross-sectionally z-scores it every day; another buckets it into deciles with qcut and assigns each decile a fixed score. When would you prefer bucketing over the continuous z-score, and what does bucketing cost you?`,
    thinking: `Z-scoring preserves the MAGNITUDE of how extreme a stock's value is relative to its cross-section -- a stock that is 4 standard deviations cheap gets a much bigger score than one that is 1.2 standard deviations cheap, and that ordering-plus-magnitude is exactly what you want if you believe the raw signal's shape is informative and you trust the tails. But raw fundamental ratios are famously noisy in the tails -- book-to-price can blow up toward infinity for a stock with near-zero book equity, and a z-score inherits that instability directly, letting one data artifact dominate the whole day's cross-section. Bucketing throws away within-bucket magnitude information on purpose: every stock in the cheapest decile gets the identical score, so a genuinely extreme outlier and a merely-cheap stock in the same bucket are treated identically -- you have converted a fragile continuous statistic into a robust discrete rank. The cost is real: two adjacent stocks straddling a bucket boundary by a hair get very different scores, a step-function discontinuity the continuous version never has, and that discreteness alone adds unnecessary turnover as scores jump when a stock crosses a boundary on a small, noisy move.`,
    answer: `Prefer bucketing (qcut into deciles, fixed score per bucket) when the raw signal is noisy or unstable in the tails, since it caps the influence any single extreme, possibly-artifact value can have -- every stock in a bucket gets an identical, robust score. Prefer continuous z-scoring when you trust the raw signal's shape and want magnitude, not just rank, to matter. The cost of bucketing is a step-function discontinuity at bucket boundaries: two nearly-identical stocks straddling a decile cutoff get very different scores, and that discreteness adds turnover as scores jump on small, noisy crossings that a continuous score would barely register.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
bp = pd.Series(rng.lognormal(0, 0.5, 500))
bp.iloc[0] = 800.0   # one near-zero-book-equity artifact -- extreme outlier

# continuous z-score: the outlier dominates the whole day's cross-section
z = (bp - bp.mean()) / bp.std()
print("z-score of the artifact row:", round(z.iloc[0], 1))   # enormous

# decile bucketing: the SAME artifact just lands in the top bucket,
# indistinguishable from every other stock already in that bucket
deciles = pd.qcut(bp, 10, labels=False, duplicates="drop")
bucket_score = deciles - deciles.mean()   # centered decile score
print("bucket score of the artifact row:", bucket_score.iloc[0])
print("bucket score of the next-highest normal stock:",
      bucket_score.iloc[bp.drop(index=0).idxmax()])
# both land in the same top bucket -- the artifact's magnitude is CAPPED,
# at the cost of losing the (real, useful) magnitude info within each bucket`,
    trap: `Assuming bucketing is strictly "safer" and defaulting to it everywhere. For a well-behaved signal with informative tails -- momentum computed from liquid, clean prices, say -- bucketing throws away real information for no robustness benefit, and the added boundary-crossing turnover is a pure cost with nothing bought in return.`,
    followUp: `You winsorize the raw signal at the 1st and 99th percentile before z-scoring instead of bucketing. Does that capture the same robustness benefit as bucketing while keeping more of the magnitude information, or does it introduce its own boundary artifact?`,
  },
  {
    id: "qr-features-20260814-rank-tie-method",
    module: "features",
    title: "Rank ties: average, first, or dense?",
    difficulty: "core",
    question: `Two stocks tie on today's signal value. You call .rank() cross-sectionally to build a factor. What are the three common ways pandas can break that tie, and which one should you pick for a factor that feeds a quantile-bucketed long-short book?`,
    thinking: `rank() needs a rule for ties, since "give them the same rank" isn't automatically well-defined for a fractional or bucketed output. method="average" splits tied ranks evenly (two names tied for 2nd/3rd both get 2.5) -- symmetric, and the right default for a factor since it doesn't favor either name and keeps quantile bucketing well-behaved: tied names land in the same bucket as each other. method="first" breaks ties by original row order, which quietly injects an arbitrary ordering into your factor whenever two stocks are genuinely tied -- fine for a stable sort, wrong for a signal. method="dense" avoids gaps after a tie (2,2,3 instead of 2,2,4), useful for indexing buckets by rank number but shifts the overall rank range, which distorts anything built as a linear rescaling of rank.`,
    answer: `average splits tied ranks evenly and symmetrically (e.g. 2.5 for a 2nd/3rd tie) -- the right default for a factor since it doesn't favor either name and keeps quantile bucketing sensible. first breaks ties by row order, injecting an arbitrary ranking that isn't in your signal. dense avoids rank gaps after ties but shifts the total range. For a quantile-bucketed long-short book, use average so genuinely tied names end up in the same bucket.`,
    python: `import pandas as pd

signal = pd.Series(
    [0.05, 0.02, 0.02, 0.09, -0.01],
    index=["AAPL", "MSFT", "GOOG", "AMZN", "META"],
)

# three tie-breaking conventions for cross-sectional rank
avg_rank = signal.rank(method="average")   # tied names split the rank mass evenly
first_rank = signal.rank(method="first")   # tied names ranked by original row order
dense_rank = signal.rank(method="dense")   # tied names share a rank, no gap left after

print(pd.DataFrame(
    {"signal": signal, "avg": avg_rank, "first": first_rank, "dense": dense_rank}
))
# MSFT and GOOG tie at 0.02: avg gives both 2.5, first arbitrarily splits them
# into 2 and 3, dense gives both 2 with AAPL at 3 instead of 4`,
    trap: `Assuming .rank(method="first") is "the normal one" because it resembles a spreadsheet's RANK function. For a factor that feeds quantile buckets, first silently splits genuinely-tied names into different buckets based on nothing but row order.`,
  },
  {
    id: "qr-features-20260815-sector-median-impute",
    module: "features",
    title: "Cross-sectional imputation: sector median vs zero-fill",
    difficulty: "core",
    question: `Your 12-month momentum feature is NaN for about 3% of names on any given day -- recent IPOs without enough history, halted stocks, data gaps. A teammate proposes df["mom_12m"].fillna(0) right before the cross-sectional z-score. Why is that a bad default, and what should you do instead?`,
    thinking: `Think about what fillna(0) actually claims: it asserts "this stock's 12-month momentum is exactly zero," a specific, confident, almost certainly false statement standing in for "I don't know." After z-scoring, that fabricated zero lands wherever zero happens to sit relative to that day's cross-sectional mean and std -- not neutral by construction, and definitely not "no opinion." Worse, the model downstream can't distinguish a real, computed zero-momentum stock from an imputed one, so it will happily rank an IPO with three days of history into a decile bet based on a number you invented. The standard fix has two parts: impute with the sector (or peer-group) cross-sectional median so the stock lands at the neutral middle of names you'd actually compare it to, and separately carry a boolean is_imputed flag so any decile-based or extreme-bet logic downstream can exclude or shrink those names rather than trade them at face value.`,
    answer: `fillna(0) inserts a specific, fabricated data point that then gets traded like real information -- there's no way downstream to tell "no data" from "genuinely zero momentum." Instead, impute with the cross-sectional median within the stock's sector (or peer group) that day, so it lands at the neutral middle of names it's actually being compared against, and carry a separate is_imputed boolean column so extreme-decile or high-conviction logic can exclude or downweight those names rather than trade a number you made up.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date":    ["2026-08-14"] * 5,
    "sector":  ["tech", "tech", "tech", "fin", "fin"],
    "mom_12m": [0.18, np.nan, 0.05, np.nan, -0.02],
})

df["is_imputed"] = df["mom_12m"].isna()

# sector median computed WITHIN that day's cross-section -- no lookahead,
# no borrowing from other dates
sector_median = df.groupby(["date", "sector"])["mom_12m"].transform("median")
df["mom_12m_filled"] = df["mom_12m"].fillna(sector_median)

# is_imputed lets a decile-selection step exclude fabricated values
# from extreme (top/bottom decile) bets while still scoring them neutrally
eligible_for_extremes = df.loc[~df["is_imputed"]]`,
    trap: `Computing the fill value from the full historical mean of the feature instead of that day's cross-sectional median. A historical average uses information from other dates in the panel (lookahead) and ignores the current cross-section's actual dispersion, silently reintroducing the point-in-time bugs this track spends a whole module warning about.`,
    followUp: `An entire small sector has zero non-missing names on a given day, so the sector median itself is NaN. What's the fallback -- broaden to the full universe median, or something else?`,
  },
  {
    id: "qr-features-20260816-size-neutralization-wls",
    module: "features",
    title: "Neutralizing a signal against market cap with WLS",
    difficulty: "core",
    question: `Your value signal (book-to-market) is strongly correlated with market cap -- it's really a disguised small-cap bet. How do you neutralize a signal against a continuous characteristic like log market cap, and why use weighted least squares instead of plain OLS for the regression?`,
    thinking: `Neutralizing against a continuous characteristic is a regression problem, not a demeaning problem: within each date's cross-section, regress the raw signal on log market cap (log scale because cap spans orders of magnitude, and raw dollars would let mega-caps dominate the fit) plus a constant, then keep the RESIDUAL as your neutralized signal -- by construction it has zero correlation with size that date, while any distinct information in the original signal survives. WLS versus OLS matters because these cross-sectional regressions are heteroskedastic in a specific, economically meaningful way: small, illiquid names have noisier signal values -- thinner analyst coverage, wider bid-ask, more estimation error -- than mega-caps, so OLS, which weights every observation equally, lets that small-cap noise disproportionately whipsaw the fitted line. Weighting by market cap (or its square root) downweights the noisiest, smallest names in the fit, mirroring how a cap-weighted book actually cares more about getting large-cap names right, while still producing a defined residual for every name.`,
    answer: `Regress the raw signal cross-sectionally, date by date, on log market cap plus a constant, and keep the residual as the neutralized signal -- it's uncorrelated with size by construction while preserving orthogonal information. Use WLS weighted by market cap (or its square root) rather than OLS, because small-cap signal values are noisier and equal-weighted OLS lets that noise distort the fit that every name, including large caps, gets neutralized against.`,
    python: `import pandas as pd
import numpy as np
import statsmodels.api as sm

# df: long panel -- date, ticker, raw_signal, mktcap

def neutralize_one_date(g):
    log_cap = np.log(g["mktcap"])
    X = sm.add_constant(log_cap)
    w = g["mktcap"]  # WLS weights: downweight noisy small-cap fits
    model = sm.WLS(g["raw_signal"], X, weights=w).fit()
    return g["raw_signal"] - model.predict(X)  # residual = neutralized signal

# fit per date -- the size-signal relationship drifts over time, so
# never pool dates into one regression
df["signal_neutral"] = df.groupby("date", group_keys=False).apply(
    neutralize_one_date
)

# sanity check: residual should show ~zero correlation with cap, every date
check = df.groupby("date").apply(
    lambda g: g["signal_neutral"].corr(np.log(g["mktcap"]))
)
# check.abs().max() should sit near zero -- a large value flags a bad fit`,
    trap: `Neutralizing against raw market cap instead of log market cap. Cap is heavily right-skewed -- a handful of mega-caps dwarf everything else -- so a fit on raw dollars is dominated by a few giants and produces a near-nonsensical slope for the bulk of the universe; log scale compresses the range into something a linear regression can actually fit sensibly.`,
    followUp: `After neutralizing against size, your signal's IC drops from 0.04 to 0.025. Is that a bad sign? (Not necessarily -- it can mean part of the raw signal's edge was just a repackaged size factor the desk may already own elsewhere; the neutralized 0.025 is the genuinely incremental piece.)`,
  },
  {
    id: "qr-features-20260817-groupby-rolling-extra-index",
    module: "features",
    title: "groupby().rolling(): the extra index level trap",
    difficulty: "core",
    question: `You compute a 20-day rolling mean of returns per ticker with df.groupby("ticker")["ret"].rolling(20).mean() and try to assign it straight back as a new column, df["ret_ma20"] = result. It throws or silently misaligns. What's going on, and what's the fix?`,
    thinking: `groupby(...).rolling(...) doesn't return something shaped like your original frame -- it returns a Series with an EXTRA index level prepended (the grouping key, ticker) on top of the original index, because internally each group's rolling window is computed independently and then the results are stacked back together, group by group. Assigning that straight back to a column on the original frame fails or misaligns because the index shapes don't match: the original df has a single index, the rolling result has a MultiIndex of (ticker, original_index). The fix is to strip the extra level before assigning -- reset_index(level=0, drop=True) drops the redundant leading ticker level and leaves an index that lines back up with the original frame -- or sidestep the whole reshaping problem with .transform(lambda s: s.rolling(20).mean()), which returns a Series already aligned to the original index, since transform guarantees output shape matches input shape, group by group.`,
    answer: `groupby().rolling() prepends an extra index level (the group key) onto the result, so it doesn't line up with the original frame for direct assignment. Fix it with .reset_index(level=0, drop=True) to strip the redundant leading level before assigning back, or use .transform(lambda s: s.rolling(20).mean()) instead, which returns a same-shaped Series already aligned to the original index.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=6, freq="B")
df = pd.DataFrame({
    "ticker": ["AAPL"] * 3 + ["MSFT"] * 3,
    "date": list(dates[:3]) + list(dates[:3]),
    "ret": [0.01, -0.02, 0.015, 0.005, 0.01, -0.008],
})

# WRONG: result has a MultiIndex (ticker, original_index) -- misaligns
# on direct assignment
bad = df.groupby("ticker")["ret"].rolling(2).mean()

# RIGHT: strip the extra leading level so the index matches df again
df["ret_ma2"] = (
    df.groupby("ticker")["ret"].rolling(2).mean()
    .reset_index(level=0, drop=True)
)

# equivalent fix via transform: output shape always matches input shape
df["ret_ma2_alt"] = df.groupby("ticker")["ret"].transform(lambda s: s.rolling(2).mean())`,
    trap: `Reindexing with reset_index(drop=True) (dropping ALL levels) instead of reset_index(level=0, drop=True) (dropping only the added level). The former discards the original index too, so values look assigned but are now aligned by raw position, not by the original date/ticker at all -- it happens to look right only if nothing was ever reordered.`,
  },
  {
    id: "qr-features-20260818-feature-turnover",
    module: "features",
    title: "Measuring a feature's own turnover before it goes in the book",
    difficulty: "core",
    question: `Two candidate features have identical IC (information coefficient) against forward returns. One is a value ratio that barely moves week to week; the other is a short-term flow signal that reshuffles the cross-sectional ranking almost daily. Same predictive power on paper -- why might you strongly prefer one over the other, and how do you quantify the difference before backtesting?`,
    thinking: `IC measures how well a feature's cross-sectional ranking today predicts tomorrow's return ranking -- it says nothing about how much the feature's OWN ranking is churning day to day. A feature that reshuffles its cross-sectional rank order every day forces the portfolio built on it to keep re-trading to stay aligned, and that turnover has a real, compounding transaction-cost drag that a raw IC number is completely blind to. You quantify a feature's own turnover the same way you'd measure a signal's stability: rank the cross-section each day, then compute the rank correlation between today's cross-sectional ranking and yesterday's -- call this the feature's rank autocorrelation. High autocorrelation (slow-changing rank) means low implied turnover if you traded on it directly; autocorrelation near zero means the feature's own ranking is close to random noise day over day, which is expensive to trade even before you ask whether its IC is real or overfit.`,
    answer: `IC only measures predictive power, not how much the feature's cross-sectional ranking itself churns day to day -- two features can tie on IC while implying very different trading costs. Quantify a feature's own turnover as its day-over-day cross-sectional rank autocorrelation: rank assets each day and correlate today's ranking with yesterday's (Spearman). High autocorrelation means a slow-moving, cheap-to-trade signal; autocorrelation near zero means the feature reshuffles constantly and will bleed costs even if its IC is genuinely predictive.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-07-01", periods=60, freq="B")
tickers = [f"T{i}" for i in range(30)]

rng = np.random.default_rng(0)
# feature panel: rows are dates, columns are tickers
feature = pd.DataFrame(rng.normal(size=(60, 30)), index=dates, columns=tickers)

# rank cross-sectionally each day (axis=1), then measure day-over-day rank stability
daily_rank = feature.rank(axis=1)
rank_autocorr = daily_rank.corrwith(daily_rank.shift(1), axis=1, method="spearman")

# a slow value-style feature: heavily smoothed, ranks barely move day to day
slow_feature = feature.ewm(halflife=20, axis=0).mean()
slow_rank = slow_feature.rank(axis=1)
slow_rank_autocorr = slow_rank.corrwith(slow_rank.shift(1), axis=1, method="spearman")

print("raw feature median rank autocorr:", rank_autocorr.median().round(2))
print("smoothed feature median rank autocorr:", slow_rank_autocorr.median().round(2))`,
    trap: `Conflating feature autocorrelation with the RETURN autocorrelation of the strategy built on it -- they're related but distinct. A feature can have low rank autocorrelation (churns a lot) while still producing a strategy with smoother returns if positions are small and diversified, so also check implied position-level turnover directly before concluding a feature is untradeable on cost grounds alone.`,
    followUp: `If a feature has good IC but low rank-autocorrelation, what's a cheap way to keep most of its signal while cutting the turnover it implies? (Smooth it -- an EWMA of the raw feature, or averaging today's rank with the trailing few days' ranks -- trades a small amount of IC decay for a large cut in day-over-day rank churn.)`,
  },
  {
    id: "qr-features-20260819-double-sort",
    module: "features",
    title: "Double-sorting: building an independent two-way bucket feature",
    difficulty: "core",
    question: `You want a feature that captures "cheap AND small" -- stocks in the bottom tercile on both a value score and a size score, in the tradition of Fama-French style double sorts. A teammate just multiplies the two z-scored signals together. What's the problem, and how does an actual double sort differ?`,
    thinking: `Multiplying two z-scores gives a continuous number, but think about what it measures: a very cheap, average-size stock and an average-cheap, very small stock can produce the same product, so "cheap AND small" and "moderately cheap AND extremely small" become indistinguishable -- the product conflates magnitude on one axis with magnitude on the other instead of requiring both conditions to genuinely hold at once. Sign consistency also has to be watched carefully, since two economically opposite corners of the grid can land on the same sign and similar magnitude. A real double sort instead buckets independently on each characteristic (terciles of value, terciles of size, computed cross-sectionally like any other bucketing) and then looks at the INTERSECTION of bucket memberships -- names simultaneously in the bottom value tercile and the bottom size tercile. That's a categorical AND, not a continuous product, and it's exactly how academic double-sorted portfolios and most practitioner bucket signals are actually built: independent sort per characteristic, then combine the sort ASSIGNMENTS, never the raw scores.`,
    answer: `Multiplying z-scores gives a continuous number that conflates the two axes -- an extreme value on one dimension can compensate for a middling value on the other. A real double sort buckets each characteristic independently (e.g., terciles) and takes the INTERSECTION of bucket membership -- names simultaneously in the bottom value tercile AND the bottom size tercile -- a categorical AND, not a product, so both conditions must genuinely hold rather than trading off against each other.`,
    python: `import pandas as pd

# one day's cross-section: value and size scores per ticker
df = pd.DataFrame({
    "ticker": ["A", "B", "C", "D", "E", "F"],
    "value_z": [-1.8, -0.2, 1.5, -1.9, 0.3, -2.0],   # lower = cheaper
    "size_z":  [-1.7, -2.1, 0.5, 0.9, -1.6, 1.8],    # lower = smaller
})

# WRONG: product conflates the two axes and hides which condition drove it
df["product_signal"] = df["value_z"] * df["size_z"]
# a single very-cheap, average-size name and a moderately-cheap, tiny name
# can land on nearly the same product -- "cheap and small" is not isolated

# RIGHT: independent terciles per axis, then intersect bucket membership
df["value_tercile"] = pd.qcut(df["value_z"], 3, labels=["cheap", "mid", "rich"])
df["size_tercile"] = pd.qcut(df["size_z"], 3, labels=["small", "mid", "large"])

cheap_and_small = df[(df["value_tercile"] == "cheap") & (df["size_tercile"] == "small")]
# a categorical AND -- both conditions must genuinely hold, with no way for
# an extreme score on one axis to compensate for the other`,
    trap: `Treating the product signal's sign and rough magnitude as self-explanatory. Two economically opposite corners of the value/size grid can produce similarly-signed, similarly-sized products, so reading "large positive product" as unambiguously "cheap and small" requires extra logic the bucket-intersection version simply never needs, since "cheap" and "expensive" are mutually exclusive buckets by construction.`,
    followUp: `With independent terciles on two axes you get 9 buckets, most of which have very few names in a mid-cap universe. What happens to a bucket-based signal's usability as the universe shrinks, and what's the standard mitigation? (Bucket populations get thin, adding noise to average returns within a bucket; standard mitigations are fewer buckets -- 2x2 median splits instead of 3x3 -- or conditional/sequential sorting, e.g. sort on size first, then value WITHIN each size bucket, which is how most academic double-sort implementations keep buckets balanced.)`,
  },
  {
    id: "qr-features-20260820-ic-weighted-combination",
    module: "features",
    title: "IC-weighted signal combination",
    difficulty: "core",
    question: `You have three cross-sectional signals with different historical mean ICs -- 0.04, 0.02, and 0.01. A teammate proposes weighting each signal by its own historical mean IC before averaging, instead of equal-weighting. What does that implicitly assume, and what is a better scheme once the signals also differ in IC volatility and pairwise correlation?`,
    thinking: `Naive IC-weighting -- weight proportional to mean IC -- implicitly assumes every signal is equally noisy and mutually uncorrelated: it rewards a signal for its average edge but says nothing about how consistently that edge shows up day to day, and nothing about whether it is just a correlated, noisier copy of a stronger signal already in the mix. The principled generalization borrows directly from mean-variance portfolio construction, treating each signal's daily IC time series as if it were an asset's return stream: the optimal combination weights are proportional to the inverse of the IC covariance matrix times the vector of mean ICs, exactly analogous to inverse-covariance portfolio weights -- and subject to the identical estimation-error fragility, the error-maximization problem from the portfolio module, when that covariance matrix is estimated from a short, noisy history of daily ICs. The practical compromise: ICIR-weighting (mean IC over IC standard deviation) is a robust, correlation-blind simplification that beats both naive mean-IC weighting and equal-weighting without the inversion risk, reserving the full covariance-aware version for when you are willing to shrink the IC covariance matrix first.`,
    answer: `Weighting by raw mean IC treats every signal as equally consistent and mutually independent, ignoring both how NOISY each signal's edge is (its IC volatility) and how much it overlaps with the others (IC correlation). The principled generalization is the same machinery as mean-variance portfolio construction applied to each signal's IC time series as its return: optimal weights are proportional to the inverse IC-covariance matrix times mean ICs. That inversion is exactly as fragile to estimation noise as in portfolio construction, so in practice use ICIR-weighting (mean IC over IC standard deviation) as a robust, correlation-blind simplification, or shrink the IC covariance matrix before inverting for the correlation-aware version.`,
    python: `import pandas as pd
import numpy as np

# ic_panel: dates x signals, each column the DAILY cross-sectional IC
# of one signal (computed as in the earlier information-coefficient card)

mean_ic = ic_panel.mean()
ic_cov = ic_panel.cov()

# naive: weight by raw mean IC -- ignores noise level and correlation entirely
w_naive = mean_ic / mean_ic.sum()

# ICIR-weighting: robust, correlation-blind simplification
icir = mean_ic / ic_panel.std()
w_icir = icir / icir.abs().sum()

# full mean-variance analogue: inverse IC-covariance times mean IC
# (same fragility as portfolio optimization -- shrink ic_cov in practice)
w_mv = np.linalg.solve(ic_cov.to_numpy(), mean_ic.to_numpy())
w_mv = w_mv / np.abs(w_mv).sum()

print(w_naive.round(3).to_dict())
print(dict(zip(ic_panel.columns, w_icir.round(3))))
print(dict(zip(ic_panel.columns, w_mv.round(3))))`,
    trap: `Computing ic_cov from a short window -- a year or two of daily ICs -- and feeding it straight into a linear solve with no shrinkage. This is the exact error-maximization failure mode from the portfolio module wearing a signal-combination costume: two signals with correlated ICs produce a covariance matrix whose inversion massively overweights whichever one looks marginally better in-sample, and that marginal edge is usually noise.`,
    followUp: `Two of your three signals have 0.85 IC correlation with each other. What does the mean-variance-style combination do to their weights relative to ICIR-weighting, and why? (The mean-variance version treats the correlated pair as redundant and concentrates weight on whichever one has the noisier in-sample edge, potentially near-zeroing the other; ICIR-weighting, blind to correlation, keeps weighting both on their standalone consistency and double-counts their shared component -- neither is free of a failure mode, which is exactly why shrinkage or a correlation cap is standard practice.)`,
  },
  {
    id: "qr-features-20260821-weighted-demean",
    module: "features",
    title: "Cap-weighted vs equal-weighted cross-sectional demeaning",
    difficulty: "core",
    question: `You sector-neutralize your value signal by subtracting the equal-weighted mean of the signal within each (date, sector) group, same as the standard sector-demeaning recipe. Your PM points out that within the tech sector, a handful of mega-caps dominate the sector's actual risk and market exposure, but they count exactly the same as a micro-cap in your demeaning average. Does that matter, and what's the fix?`,
    thinking: `Ask what the sector mean is meant to represent -- the "typical" sector exposure that a stock's score should be measured against. If the sector's realized returns and risk are dominated by a few mega-caps, which is generically true since cap-weighted sector indices are concentration-heavy, then the equal-weighted average of many stocks' signal values, most of them small, is not actually representative of the sector benchmark any real portfolio or index would be measured against -- it's a statistical average of names, not an economically meaningful sector level. Demeaning against the wrong reference doesn't just add noise, it adds a specific, correctable bias: if small-cap tech names are systematically cheaper than mega-cap tech, equal-weighted demeaning makes every tech stock, including the mega-caps, look artificially expensive relative to a sector average that overweights the small names. The fix is to compute the sector reference as a cap-weighted average instead of a simple mean, so the demeaning benchmark matches what the sector index or a cap-weighted portfolio would actually show -- each stock's residual score then measures cheapness relative to the sector's investable center of mass, not relative to an arbitrary headcount-weighted statistic.`,
    answer: `Yes, it matters -- an equal-weighted sector average is a headcount statistic, not the sector's economically meaningful benchmark, and if small caps in a sector are systematically cheaper or more expensive than the mega-caps that actually drive the sector's index-level exposure, equal-weighted demeaning introduces a real, directional bias into every stock's residual score, not just noise. Fix: compute the sector reference as a cap-weighted average, matching what a cap-weighted sector index or a real portfolio would show, so demeaning measures cheapness relative to the sector's investable center rather than an arbitrary count of names.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-08-21"] * 5,
    "ticker": ["MEGA1", "MEGA2", "SMALL1", "SMALL2", "SMALL3"],
    "sector": ["tech"] * 5,
    "mkt_cap": [2_000e9, 1_500e9, 5e9, 3e9, 2e9],   # heavily concentrated
    "value_z": [-0.2, -0.1, 1.5, 1.8, 1.4],          # small caps are much cheaper
})

# equal-weighted mean is pulled up by 3 cheap small caps, so mega-caps get
# demeaned against a reference that barely represents them
eq_mean = df.groupby(["date", "sector"])["value_z"].transform("mean")
df["sn_equal"] = df["value_z"] - eq_mean

# cap-weighted mean matches what a real sector index would show
def cap_weighted_mean(g: pd.DataFrame) -> pd.Series:
    w = g["mkt_cap"] / g["mkt_cap"].sum()
    return pd.Series((w * g["value_z"]).sum(), index=g.index)

cw_mean = df.groupby(["date", "sector"], group_keys=False).apply(cap_weighted_mean)
df["sn_capw"] = df["value_z"] - cw_mean

print(df[["ticker", "value_z", "sn_equal", "sn_capw"]])
# the mega-caps' residual score flips sign or shrinks under cap weighting --
# the equal-weighted version was calling them "cheap vs sector" purely because
# three small caps dragged the average down, not because they beat true peers`,
    trap: `Assuming cap-weighting the demeaning reference is strictly more correct in every context. If the strategy trades an equal-weighted book by design, the equal-weighted sector mean IS the right benchmark -- the fix only applies when the downstream portfolio, risk model, or benchmark the signal will be judged against is itself cap-weighted. Match the demeaning weighting scheme to the weighting scheme of what you're actually trying to beat.`,
    followUp: `What happens to this whole question in a sector with only two or three names? (Cap-weighting a two-name sector average is nearly as fragile as equal-weighting it -- with so few names either scheme is dominated by idiosyncratic single-stock noise, the same small-group problem flagged in the original sector-demeaning card, and argues for merging tiny sectors or shrinking toward a broader group rather than trusting either weighted average.)`,
  },
  {
    id: "qr-features-20260822-ewm-vs-rolling-zscore",
    module: "features",
    title: "EWM z-score vs rolling-window z-score",
    difficulty: "warmup",
    question: `You z-score a feature using a rolling 60-day mean and stdev, and it lags badly right after the feature's regime shifts abruptly, say after an earnings surprise. A teammate suggests an exponentially weighted (ewm) mean and stdev instead. What's the actual tradeoff, and does ewm fix the lag for free?`,
    thinking: `A rolling window weights every observation in the last 60 days equally and then drops the 61st-day-old observation all at once -- so the mean is slow to react to a regime shift, since each new post-shift observation is diluted by 59 stale ones, and then it can jerk later when an old extreme finally exits the window, a second, unrelated artifact. An exponentially weighted mean instead down-weights older observations continuously through a decay parameter (span or halflife), so it reacts to new information faster and has no sudden-exit cliff. But ewm doesn't eliminate the responsiveness-versus-noise tradeoff, it just re-parameterizes it: a short halflife reacts fast but is noisier, chasing ordinary fluctuations as if they were regime shifts, while a long halflife is smoother but still lags. Choosing halflife deserves exactly the same care choosing the rolling window length did -- it is not a free upgrade.`,
    answer: `ewm removes the sharp cliff a rolling window has when an old extreme observation drops out of the window, and it reacts to new information faster because weight decays continuously instead of being all-or-nothing. It does not eliminate the responsiveness-versus-noise tradeoff -- a short halflife reacts fast but overreacts to ordinary noise, a long one is smooth but still lags -- so halflife needs the same deliberate tuning a rolling window length would, not less.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
# a feature with a clean regime shift partway through
pre = rng.normal(0, 1, 80)
post = rng.normal(4, 1, 80)     # abrupt shift up on day 80 (e.g. earnings surprise)
feat = pd.Series(np.r_[pre, post])

# rolling z-score: equal weight over the last 60 obs, slow to react,
# and will later "jerk" when the last pre-shift value exits the window
roll_mean = feat.rolling(60).mean()
roll_std = feat.rolling(60).std()
z_roll = (feat - roll_mean) / roll_std

# ewm z-score: continuous decay, no window-exit cliff, reacts sooner
z_ewm = (feat - feat.ewm(halflife=20).mean()) / feat.ewm(halflife=20).std()

# compare how many days after the shift (day 80) each crosses back above 1.0
print("rolling recovers by day:", (z_roll.iloc[80:] > 1.0).idxmax())
print("ewm recovers by day:    ", (z_ewm.iloc[80:] > 1.0).idxmax())`,
    trap: `Assuming ewm is a strict upgrade and reflexively swapping every rolling z-score for an ewm one without re-tuning the decay parameter -- a default halflife borrowed from a different feature's typical cadence can make a slow-moving signal noisy or leave a fast-moving one still laggy.`,
  },
  {
    id: "qr-features-20260823-neutralize-order",
    module: "features",
    title: "Order of operations: sector-demean then divide by std, or the other way",
    difficulty: "hard",
    question: `One analyst sector-neutralizes a raw signal by subtracting each stock's sector mean, then divides by the global standard deviation of the resulting residual. A second analyst instead divides the raw signal by its global standard deviation first, then subtracts each stock's sector mean from those scaled values. Do the two end up with the same feature, and does it matter which global standard deviation gets used?`,
    thinking: `Subtracting a group mean and dividing by a single FIXED scalar are operations that commute algebraically: (x divided by s) minus the mean of (x divided by s) within a sector equals (x minus the sector mean of x), the whole thing divided by s -- dividing through by a constant distributes cleanly over a group-mean subtraction. So if both analysts divide by the exact same fixed number s, the order of the two steps genuinely does not matter, and this is the trap: it's tempting to assume the two procedures must therefore differ, when they don't. What DOES matter, and is the real subtlety, is which s each analyst actually used. The std of the raw signal is inflated by real between-sector dispersion, e.g. tech having systematically higher values than utilities; the std of the ALREADY-sector-demeaned residual has that between-sector variance stripped out and is mechanically smaller. Dividing by the smaller, post-demean std produces a more dispersed, more sensitive-looking final signal than dividing by the larger, pre-demean std -- two genuinely different numbers, and confusing which one you meant is the actual bug, not the ordering of the two arithmetic steps.`,
    answer: `The order of subtracting a sector mean and dividing by a FIXED scalar doesn't matter -- those two operations commute algebraically, so as long as both analysts use the identical divisor, they get the identical final signal. What actually differs is which divisor: the standard deviation of the raw signal is inflated by genuine between-sector dispersion, while the standard deviation of the already-demeaned residual has that between-sector variance stripped out and is mechanically smaller. Dividing by the smaller, post-demean std produces a more dispersed final signal than dividing by the larger, pre-demean std -- that's the real discrepancy, not the sequencing of the two steps.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
sector = np.repeat(["tech", "utilities"], 50)
# tech has both a higher mean AND more dispersion than utilities
raw = np.r_[rng.normal(10, 3, 50), rng.normal(2, 1, 50)]
df = pd.DataFrame({"sector": sector, "raw": raw})

sector_mean = df.groupby("sector")["raw"].transform("mean")
demeaned = df["raw"] - sector_mean

std_raw = df["raw"].std()          # inflated by real between-sector spread
std_demeaned = demeaned.std()      # between-sector variance already removed
print("std of raw signal:      ", round(std_raw, 3))
print("std of demeaned residual:", round(std_demeaned, 3))   # smaller

# order doesn't matter GIVEN the same fixed divisor -- these two are identical
z_demean_then_scale = demeaned / std_raw
z_scale_then_demean = (df["raw"] / std_raw) - (df["raw"] / std_raw).groupby(df["sector"]).transform("mean")
print(np.allclose(z_demean_then_scale, z_scale_then_demean))   # True

# but dividing by the OTHER std gives a genuinely different, more dispersed signal
z_using_demeaned_std = demeaned / std_demeaned
print("max abs difference vs first version:",
      round((z_using_demeaned_std - z_demean_then_scale).abs().max(), 3))`,
    trap: `Reflexively re-deriving the global standard deviation AFTER neutralizing (a very natural thing to do, since you'd naturally z-score "the neutralized signal") and not realizing that silently swaps in a smaller divisor than a teammate who reused the pre-neutralization std -- both look like defensible "z-score the feature" implementations, and they produce systematically different final dispersion with no error to flag the mismatch.`,
  },
  {
    id: "qr-features-20260824-rank-gauss-transform",
    module: "features",
    title: "Rank-gauss transform for a heavy-tailed cross-sectional feature",
    difficulty: "core",
    question: `A raw feature like short-interest ratio is extremely right-skewed cross-sectionally every day -- a handful of names have enormous values compared to everyone else. Standard z-scoring still leaves those few names dominating the transformed feature's magnitude. A teammate suggests a "rank-gauss" transform. What is it, why does it fix this specific problem, and what does it give up?`,
    thinking: `Z-scoring only recenters and rescales a distribution -- it subtracts the mean and divides by the standard deviation -- but it cannot change the distribution's SHAPE, so a heavy right tail is still a heavy right tail after standardizing, just measured in different units; the few extreme names still produce enormous z-scores. Rank-gauss works differently: first convert each day's cross-section to percentile ranks between 0 and 1, which by construction discards magnitude -- the largest value is simply rank 1.0 whether it was 2x or 200x the runner-up. Then push those percentiles through the inverse standard-normal CDF (the probit function), which maps a uniform rank distribution onto an exactly standard-normal shape. The result is bounded, symmetric, and identically shaped every single day regardless of what the raw distribution looked like, so no name's magnitude can ever dominate a downstream linear combination. The cost is real: two names with very different raw values can land at nearly the same rank if few names sit between them, so genuine "how much more extreme" information gets compressed down to purely ordinal information.`,
    answer: `Rank-gauss first replaces each day's values with their cross-sectional percentile rank, which discards magnitude by construction -- the top name is rank 1.0 regardless of how far ahead it was -- then maps those percentiles through the inverse normal CDF so the transformed feature is exactly standard-normal-shaped every day, no matter how skewed the raw distribution is. That eliminates the runaway z-scores a heavy tail produces under plain standardization. The tradeoff is throwing away real magnitude information: two very differently-valued names can end up at nearly the same rank, so anything that should care about "how extreme," not just "where it ranks," loses signal. Also clip percentiles away from exactly 0 and 1 before the inverse CDF, since those map to plus or minus infinity.`,
    python: `import numpy as np
import pandas as pd
from scipy.stats import rankdata, norm

def rank_gauss(x: pd.Series) -> pd.Series:
    n = x.notna().sum()
    ranks = pd.Series(np.nan, index=x.index)
    # average-tie ranking on the non-missing values only
    ranks[x.notna()] = rankdata(x[x.notna()], method="average")

    # percentile in (0, 1); clip away from the exact edges before the
    # inverse normal CDF, since ppf(0) and ppf(1) are -inf and +inf
    pct = (ranks - 0.5) / n
    pct = pct.clip(1e-6, 1 - 1e-6)

    return pct.apply(norm.ppf)   # standard-normal-shaped every day, by construction

raw = pd.Series([1.2, 3.5, 4.0, 400.0, 2.1])   # one massive outlier (400.0)
print(raw.pipe(lambda s: (s - s.mean()) / s.std()))   # z-score: dominated by the 400
print(rank_gauss(raw))                                 # bounded, ~N(0,1), no runaway value`,
    trap: `Forgetting to clip the percentiles away from exactly 0 and 1 before the inverse CDF. The most extreme name each day gets percentile 1.0 (or the least extreme gets 0.0), and norm.ppf of either is infinite -- poisoning every downstream regression or combination that includes the feature.`,
    followUp: `A different raw feature is bimodal rather than skewed -- two genuine clusters of names, not a long tail. Does rank-gauss still make sense there, or does it erase something you actually wanted to keep?`,
  },
  {
    id: "qr-features-20260825-pct-change-fill-method",
    module: "features",
    title: "pct_change and the fill_method trap",
    difficulty: "warmup",
    question: `You compute daily returns with prices.pct_change() on a wide price matrix that has some NaN gaps from tickers that hadn't listed yet. On an older pandas version this ran silently; on pandas 2.x it raises a FutureWarning about fill_method, and a teammate suggests just passing fill_method=None to make the warning go away. Is that the right fix, and what was pct_change actually doing before?`,
    thinking: `Before treating this as a warning to silence, understand what the old default was actually doing to your NaN gaps. pct_change() historically forward-filled missing values BEFORE differencing, by default -- so a ticker with three NaN days followed by a real print would get today's price silently compared against whatever price last existed, days earlier, without you ever seeing an explicit ffill() call in your own code. That's not a harmless default: it manufactures a return over however many days the gap spanned while it still looks like a single-day return, which corrupts return statistics for exactly the newly-listed or thinly-covered names where NaN gaps are common. Pandas 2.x deprecated that implicit behavior because it's a data-integrity foot-gun, not a performance concern -- fill_method=None disables the silent forward-fill and returns NaN across a genuine gap instead of a stretched-out phantom return, which is almost always what you actually want. The right question isn't "how do I silence the warning" but "do I want gaps forward-filled before differencing, and if so, do I want to see that ffill happen explicitly in my own code."`,
    answer: `The old default silently forward-filled NaN gaps before differencing, so a return computed across a multi-day gap in an illiquid name looked like an ordinary one-day return while actually spanning however long the gap was -- a real source of corrupted return statistics, not just a stylistic quirk. fill_method=None is the correct fix, not just a warning-silencer: it disables the implicit ffill so a genuine gap produces NaN instead of a phantom stretched return. If you do want forward-filling, call .ffill() explicitly first so the choice is visible in your own code rather than buried in a library default.`,
    python: `import pandas as pd
import numpy as np

px = pd.Series([100.0, np.nan, np.nan, 106.0, 107.0])

# OLD implicit behavior: silently ffill before differencing.
# The 106.0 return gets computed against the stale 100.0 three days back,
# looking like one clean day's move when it actually spans a 3-day gap.
old_style = px.ffill().pct_change()
print(old_style.tolist())   # [nan, 0.0, 0.0, 0.06, 0.00943...]

# RIGHT: fill_method=None -- gaps stay NaN, no phantom multi-day return
clean = px.pct_change(fill_method=None)
print(clean.tolist())   # [nan, nan, nan, nan, 0.00943...] -- the 3-day gap is honestly NaN

# if you genuinely want forward-filling, make it an explicit, visible step
explicit_ffill = px.ffill().pct_change(fill_method=None)`,
    trap: `Passing fill_method=None purely to make the FutureWarning disappear without checking whether the old forward-fill behavior was accidentally load-bearing somewhere downstream -- a pipeline that unknowingly depended on gaps being filled will start seeing more NaNs after the change, which is the correct outcome, but a silent NaN increase can look like a new bug if nobody connects it back to this default flip.`,
    followUp: `A teammate argues NaN returns for newly-listed tickers are annoying because they break a rolling-sum P&L calc downstream. Where's the right place to handle that -- inside pct_change's fill_method, or somewhere else in the pipeline?`,
  },
  {
    id: "qr-features-20260826-information-age-decay-weighting",
    module: "features",
    title: "Decaying a feature's weight by information age (freshness-weighting stale fundamentals)",
    difficulty: "core",
    question: `You're building a value factor from quarterly earnings data joined point-in-time onto daily prices. A name that reported 85 days ago and one that reported yesterday both get the full weight of their latest EPS number, even though the older number is closer to being replaced by the next release. How would you incorporate the age of the underlying data into the feature itself?`,
    thinking: `The raw PIT-joined value (latest known EPS as of each date) already respects lookahead discipline, but treats a just-released number and a nearly-stale one as equally informative, when your confidence in a fundamental should decay as it ages toward the next expected release -- both because the number is more likely to be stale relative to the firm's current reality, and because you know a fresh print may materially change it soon. Model this the same way you'd model a signal's own decay: attach an exponential (or linear) weight as a function of days-since-last-report, w = exp(-days_since / halflife), and either blend the current value toward the prior one with it, or simply attenuate the feature's magnitude directly. That way feature construction itself encodes "trust this fundamental less the longer it's been since fresh information arrived," which a plain last-observation-carried-forward join does not.`,
    answer: `Attach an information-age decay weight to the PIT-joined fundamental: compute days since the last report and multiply the feature by an exponential decay w = exp(-days_since/halflife), so a number 85 days old carries less weight than one from yesterday. This encodes rising uncertainty as a report ages toward its next expected release, on top of -- not instead of -- the lookahead-safe PIT join, which only guarantees you're using a number that was actually known, not that all known numbers deserve equal trust.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": pd.date_range("2024-01-01", periods=5, freq="30D"),
    "eps": [2.10, 2.10, 2.10, 2.35, 2.35],
    "report_date": pd.to_datetime(["2023-12-15"] * 3 + ["2024-02-20"] * 2),
})
df["days_since_report"] = (df["date"] - df["report_date"]).dt.days

# exponential decay: a number 90 days old carries ~37% of full weight
halflife_days = 90
df["decay_weight"] = np.exp(-df["days_since_report"] / halflife_days)
df["eps_confidence_weighted"] = df["eps"] * df["decay_weight"]

print(df[["date", "days_since_report", "decay_weight", "eps_confidence_weighted"]])`,
    trap: `Choosing the halflife by fitting it to maximize backtested IC, which just re-discovers whatever calendar quirk happened to correlate with your specific sample instead of a principled estimate of how fast the fundamental's information content actually decays -- cross-validate the halflife like any other hyperparameter, don't grid-search it against the same returns you'll report performance on.`,
    followUp: `Two names in the same sector report on very different cadences -- one every 90 days like clockwork, another erratically every 70 to 130 days. Does a single fixed halflife across the universe make sense here, or should it vary per name?`,
  },
  {
    id: "qr-features-20260827-qcut-duplicate-edges",
    module: "features",
    title: "pd.qcut's 'Bin edges must be unique' error from a mass of tied values",
    difficulty: "core",
    question: `You try to bucket a cross-sectional feature into quintiles with pd.qcut(feature, 5) and it raises ValueError: Bin edges must be unique. Investigating, you find 40% of the stocks in today's cross-section have a feature value of exactly zero (a "no signal" default for names missing the underlying data). Why does that break qcut, and how do you fix the bucketing without just suppressing the error?`,
    thinking: `qcut works by computing the quantile boundaries of the distribution and cutting at those computed edges -- it needs each quantile boundary to land at a distinct value to define five non-degenerate bins. When 40% of the data sits at the exact same value, several computed quantile edges collapse onto that same point, so qcut can't produce distinct edges and raises rather than silently producing malformed bins. The lazy fix, duplicates="drop", just merges the bins that would have collided -- which quietly gives you fewer than 5 groups and dumps a huge fraction of the cross-section into one oversized bucket with no signal differentiation inside it, exactly the information loss a quintile feature is supposed to avoid. The better fix addresses the actual cause: the zeros aren't a real feature value, they're a missing-data sentinel wearing a numeric disguise, so separate them out -- bucket only the non-zero, real observations, and give the zero/missing group its own explicit category rather than letting it distort where the real quantile boundaries fall.`,
    answer: `qcut needs distinct quantile boundaries to cut at, and a mass of tied values -- here, 40% at exactly zero -- collapses several boundaries onto the same point, so it raises rather than build degenerate bins. duplicates="drop" silences the error but dumps the tied mass into one oversized bin with no internal differentiation. The real fix is to recognize the zeros are a missing-data sentinel, not a real feature value: bucket the non-zero observations on their own and give the zero/missing group an explicit separate category instead of letting it warp the real quantile edges.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
feature = pd.Series(np.where(rng.random(1000) < 0.4, 0.0, rng.normal(size=1000)))

# raises: 40% tied at 0.0 collapses several quantile edges onto one point
# pd.qcut(feature, 5)  # ValueError: Bin edges must be unique

# duplicates="drop" avoids the crash but silently merges bins --
# check how lopsided the result actually is before trusting it
sloppy = pd.qcut(feature, 5, duplicates="drop")
print(sloppy.value_counts())  # one bucket absorbs almost the whole zero mass

# better: bucket zero/missing separately from the real distribution
is_missing = feature == 0.0
labels = ["q1", "q2", "q3", "q4", "q5"]
bucketed = pd.Series(index=feature.index, dtype="object")
bucketed[is_missing] = "missing"
bucketed[~is_missing] = pd.qcut(feature[~is_missing], 5, labels=labels)
print(bucketed.value_counts())`,
    trap: `Reaching for duplicates="drop" as the fix and moving on without checking the resulting bin sizes. It suppresses the exception but not the underlying problem -- one bucket can end up holding 10x the names of the others, and any downstream logic that assumes roughly equal-sized quintiles (equal-weighted bucket portfolios, for instance) silently breaks on that assumption.`,
  },
  {
    id: "qr-features-20260828-partial-cross-section-coverage",
    module: "features",
    title: "Combining a partially-covered feature without creating a hidden size/geography bet",
    difficulty: "core",
    question: `You've built a filings-based feature that's only available for about 60% of your investable universe on any date -- small caps and foreign issuers are systematically the ones missing it. If you cross-sectionally z-score it the normal way, using the mean and std of only the names that have it, and then rank-average it with other features that ARE covered everywhere, what goes wrong?`,
    thinking: `Z-scoring across only the covered subset silently redefines the feature's effective universe to "large-cap domestic names," and averaging that with fully-covered features doesn't cancel this out -- it introduces a systematic size and geography tilt that has nothing to do with what the feature actually measures. The trap underneath the trap is how you handle the other 40%: filling their missing value with 0 before averaging reads as "no opinion, neutral," but 0 is only neutral if the other features going into the same name's average are also legitimately near zero, otherwise it just drags the composite score toward the mean and quietly mutes those names' total signal magnitude. The fix is to average each name's composite only over its own non-null components, and separately monitor coverage over time, since a feature whose coverage decays is a slow-motion version of the same bias.`,
    answer: `Z-scoring within the covered subset alone turns coverage itself into a hidden factor bet -- the feature becomes "large-cap-domestic vs the rest" instead of the thing it was built to measure. Compute the z-score within the covered subset as before, but combine it into the aggregate signal by averaging only over each name's non-null components rather than filling missing values with 0, since 0 reads as false neutrality and mutes uncovered names' effective signal instead of truly excluding them from that component -- and track the coverage rate by date so a shrinking cohort raises a flag before it silently changes your portfolio's tilt.`,
    python: `import pandas as pd
import numpy as np

# feature only populated for ~60% of names; NaN elsewhere is real, not an error
df = pd.DataFrame({
    "date": ["2026-08-28"] * 4,
    "ticker": ["AAPL", "MSFT", "SMALLCAP1", "FOREIGN1"],
    "filings_feature": [1.2, 0.8, np.nan, np.nan],
    "momentum": [0.5, -0.3, 0.9, -0.6],  # fully covered
})

# z-score the partial feature only within names that actually have it
covered = df["filings_feature"].notna()
df["filings_z"] = np.nan
df.loc[covered, "filings_z"] = (
    (df.loc[covered, "filings_feature"] - df.loc[covered, "filings_feature"].mean())
    / df.loc[covered, "filings_feature"].std()
)

# momentum is fully covered -- z-score it across the whole date's cross-section
df["momentum_z"] = (df["momentum"] - df["momentum"].mean()) / df["momentum"].std()

# combine via nanmean per row: uncovered names average over ONE input,
# not a fabricated zero that silently mutes their momentum contribution
df["composite"] = df[["filings_z", "momentum_z"]].mean(axis=1, skipna=True)
print(df[["ticker", "filings_z", "momentum_z", "composite"]])

# coverage monitor -- watch this trend over time, not just today's snapshot
print("filings_feature coverage:", covered.mean())`,
    trap: `Filling the missing 40% with 0 before averaging into the composite, treating 0 as neutral. It's only neutral if the other components are also legitimately near zero for that name -- otherwise it drags the composite toward the mean and mutes the uncovered names' total signal, which is a different and more insidious bias than honestly having no opinion on them for that one component.`,
    followUp: `Coverage for this feature has been trending down over the last two years as the filings vendor's foreign-issuer coverage lapses. How would you detect that trend before it silently changes your portfolio's regional tilt, rather than discovering it in a post-mortem?`,
  },
  {
    id: "qr-features-20260829-correlation-pruning",
    module: "features",
    title: "Pruning redundant features by correlation before they double-count in a model",
    difficulty: "hard",
    question: `You've built 40 candidate features for a cross-sectional model, several of which are near-duplicates of each other (e.g., 20-day and 21-day momentum). Left as-is, what actually goes wrong downstream, and how would you prune before fitting rather than after?`,
    thinking: `The problem isn't that a linear model "can't handle" correlated features numerically in the way multicollinearity ruins standard-error estimates in an inference-focused regression -- it's that a highly correlated cluster of near-duplicate features effectively gets counted several times by anything that isn't explicitly regularized, whether that's raw feature importance in a tree model or the implicit weight a simple rank-average combination puts on "the momentum family" versus every other, less-duplicated family. The fix is to build a correlation matrix across features first, cluster or greedily drop members of any pair above a threshold (say |corr| > 0.9), keeping whichever member of the pair has the stronger standalone IC, rather than fitting on all 40 and hoping regularization sorts it out after the fact.`,
    answer: `A cluster of near-duplicate features (20-day and 21-day momentum) doesn't cancel out -- it gets implicitly over-weighted, because anything that isn't explicitly penalizing correlation, from a naive rank-average combination to raw tree feature importance, effectively counts "the momentum family" several times over versus every other family. Build the feature correlation matrix first, and within any highly correlated pair (say above 0.9) keep only whichever one has the better standalone IC, pruning before you fit rather than relying on regularization to fix it after.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 500

base_momentum = rng.normal(size=n)
features = pd.DataFrame({
    "mom_20d": base_momentum + rng.normal(scale=0.05, size=n),   # near-duplicates
    "mom_21d": base_momentum + rng.normal(scale=0.05, size=n),
    "value": rng.normal(size=n),
    "quality": rng.normal(size=n),
})
ic = pd.Series({"mom_20d": 0.031, "mom_21d": 0.028, "value": 0.019, "quality": 0.024})

corr = features.corr().abs()
to_drop = set()
cols = corr.columns.tolist()
for i, a in enumerate(cols):
    for b in cols[i + 1:]:
        if corr.loc[a, b] > 0.9 and a not in to_drop and b not in to_drop:
            # keep whichever of the pair has the stronger standalone IC
            to_drop.add(b if ic[a] >= ic[b] else a)

kept = [c for c in cols if c not in to_drop]
print("dropped:", to_drop)   # {'mom_21d'} -- mom_20d had the marginally better IC
print("kept:", kept)`,
    trap: `Pruning based on correlation between a feature and the TARGET (its own IC) instead of correlation between features. That misses redundancy entirely -- two features can each individually have a fine, distinct IC against returns while being 0.98 correlated with each other, and it's the between-feature correlation, not either one's IC, that signals the double-counting problem.`,
    followUp: `After pruning, you still have three moderately correlated (around 0.5) style-adjacent features that each pass the 0.9 threshold individually. Is a fixed pairwise threshold still the right tool here, or does that call for a different technique entirely?`,
  },
  {
    id: "qr-features-20260830-partial-coverage",
    module: "features",
    title: "Cross-sectional z-scoring when a signal only covers part of the universe",
    difficulty: "core",
    question: `Your value factor needs a book-to-price ratio, but only 1,800 of your 2,500-stock universe have current fundamentals -- the rest are recent IPOs, foreign filers on a different reporting cadence, or names with negative book value you've excluded. You cross-sectionally z-score the signal each day. What do you do with the 700 uncovered names, and what happens if you get it wrong?`,
    thinking: `The instinct to fillna(0) after z-scoring feels harmless because a z-score of 0 sounds neutral, but it isn't neutral in a ranked or optimized portfolio -- it plants 700 stocks at exactly the cross-sectional average, which for a non-normal signal distribution is not necessarily where an unopinionated stock "should" sit, and worse, it makes those 700 names look like a deliberate, confident "hold neutral" view rather than "no information." A downstream rank or optimizer treats a genuine zero-conviction z-score identically to actual mid-pack conviction, diluting the signal's information content across a third of the universe for no reason. The correct handling is to keep those 700 as NaN through the z-scoring step (so mean and std are computed only over the 1,800 covered names), and NaN should propagate all the way to zero PORTFOLIO WEIGHT for those names, not zero SCORE -- the position sizer must be able to distinguish "no view, don't trade this" from "genuine mid-pack position." A useful habit: track per-date coverage ratio as a first-class diagnostic, since a sudden coverage drop (a vendor feed breaking) looks identical to a legitimate small-cap/IPO gap unless you're watching it.`,
    answer: `Keep the uncovered 700 as NaN through the cross-sectional mean and std computation (so the stats aren't computed over inflated denominators), and let that NaN propagate to zero portfolio WEIGHT downstream, never to a z-score of 0. A z-score of 0 is a specific, confident "mid-pack" view that a portfolio optimizer will happily act on, while NaN correctly signals "no information, exclude from sizing" -- conflating the two silently plants real capital in names you actually know nothing about. Track per-date coverage ratio as its own diagnostic to catch feed breaks.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date":   ["2026-08-14"] * 5,
    "ticker": ["AAA", "BBB", "CCC", "DDD", "EEE"],
    "bp":     [0.8, np.nan, 1.2, np.nan, 0.5],   # BBB, DDD lack fundamentals
})

g = df.groupby("date")["bp"]

# RIGHT: mean/std computed only over the COVERED names -- NaNs excluded
# automatically by pandas' NaN-aware aggregation, not padded in as zeros
mu, sd = g.transform("mean"), g.transform("std")
df["bp_z"] = (df["bp"] - mu) / sd
print(df[["ticker", "bp", "bp_z"]])
# BBB and DDD stay NaN -- correctly "no view," not a fabricated 0

# WRONG, shown to name it: fillna(0) AFTER z-scoring plants uncovered
# names at the cross-sectional mean, which the optimizer reads as
# genuine mid-pack conviction rather than absence of information
bad = df["bp_z"].fillna(0.0)

# coverage diagnostic -- watch this every day, not just when something breaks
coverage = df.groupby("date")["bp"].apply(lambda s: s.notna().mean())
print(coverage)   # 0.6 here -- a sudden drop from the usual ~0.72 flags a feed issue`,
    trap: `fillna(0) on the z-score column as a quick way to stop NaN propagation errors elsewhere in the pipeline. It silently converts "we have no data on this stock" into "this stock is exactly average," which is a real, wrong investment view the code is now making on your behalf.`,
    followUp: `Coverage for small-caps is chronically lower than for large-caps, not just occasionally. Does score-then-mask-to-NaN introduce a size bias into which names end up "no view," and would computing z-scores separately within size buckets help? (Yes -- if uncovered names cluster in small caps, the effective universe you're actually trading skews larger-cap than intended; bucketing the coverage check by size surfaces that skew explicitly.)`,
  },
  {
    id: "qr-features-20260831-median-mad-zscore",
    module: "features",
    title: "Median/MAD z-scores instead of mean/std for a heavy-tailed cross-section",
    difficulty: "warmup",
    question: `Your raw feature has a handful of extreme cross-sectional outliers -- one stock's value is 40 standard deviations from the mean. A standard (x - mean) / std z-score leaves the other 998 names barely moving even though the outlier is obviously distorting things. What's going wrong and what's the fix?`,
    thinking: `Mean and standard deviation are themselves not robust statistics -- a single huge outlier inflates std enough that every other name's (x - mean) / std gets crushed toward zero, since the denominator now reflects one name's magnitude rather than the typical spread of the other 998. Median and MAD (median absolute deviation, the median of |x_i - median(x)|) barely move when a handful of points are extreme, because they depend on rank and central tendency rather than raw magnitude. Under a normal distribution, MAD needs to be scaled by roughly 1.4826 to be comparable to standard deviation -- forgetting that constant means any threshold calibrated for std (like "clip at 3") becomes far too tight when applied to raw MAD. This complements winsorizing rather than replacing it: a robust z-score keeps the outlier's score large-but-finite instead of letting it distort everyone else's.`,
    answer: `Mean and standard deviation aren't robust -- one extreme value inflates std enough to crush every other name's z-score toward zero. Median and MAD (median absolute deviation, scaled by roughly 1.4826 to be std-comparable under normality) barely move when a handful of names are extreme, since they depend on rank and central tendency rather than magnitude. Use (x - median) / (1.4826 * MAD) as a robust cross-sectional z-score, typically still combined with winsorizing the worst offenders before final use.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2024-01-02"] * 5,
    "ticker": ["A", "B", "C", "D", "E"],
    "value": [1.0, 1.2, 0.9, 1.1, 60.0],   # E is a data error / genuine extreme
})

def mean_std_zscore(s: pd.Series) -> pd.Series:
    return (s - s.mean()) / s.std()

def robust_zscore(s: pd.Series) -> pd.Series:
    med = s.median()
    mad = (s - med).abs().median()
    return (s - med) / (1.4826 * mad)   # constant makes MAD ~comparable to std

df["z_mean_std"] = df.groupby("date")["value"].transform(mean_std_zscore)
df["z_robust"] = df.groupby("date")["value"].transform(robust_zscore)

print(df)
# z_mean_std: A,B,C,D all crushed near 0 -- E's size inflated std so much
# it swamps everyone else's signal
# z_robust: A,B,C,D keep sensible spread, E gets a large-but-finite score --
# flagged as extreme without wrecking the other four names`,
    trap: `Forgetting the 1.4826 scaling constant -- raw MAD understates spread relative to std by roughly that factor, so downstream thresholds calibrated for std (e.g. "clip at 3") silently become far too tight when applied to unscaled MAD.`,
  },
  {
    id: "qr-features-20260901-pca-latent-factor-neutralization",
    module: "features",
    title: "Neutralizing a signal against latent PCA factors instead of named sector/beta factors",
    difficulty: "hard",
    question: `You've been sector- and beta-neutralizing your signal by regressing out GICS sector dummies and market beta. A colleague suggests instead residualizing against the top few principal components of the return covariance matrix. What does that buy you, and what's the tradeoff?`,
    thinking: `Named factors like sector and beta are interpretable but incomplete -- they only strip out the risks you thought to name, and real return covariance is driven by plenty of structure that doesn't map cleanly to a GICS label (a rates-sensitivity cluster cutting across sectors, a crowded-trade cluster, a regional cluster). PCA on the (standardized) return covariance matrix finds the directions of maximum common variance directly from the data, with no labeling needed, so the top few components typically soak up the broad market factor plus a couple of the next-largest sources of co-movement, whatever those happen to be. Regressing your signal against those components and keeping the residual removes exposure to that latent structure the same way sector-demeaning removes sector exposure. The tradeoff is interpretability and stability: a principal component isn't a story you can explain to a PM ("orthogonal to PC3" means nothing to them), and the components themselves are estimated from a finite window, so they shift over time and can rotate their meaning entirely between refits -- unlike "Tech sector," which means the same thing every quarter. In practice this is a complement to named-factor neutralization for catching what the named factors miss, not a wholesale replacement.`,
    answer: `PCA finds the top directions of common variance in the return covariance matrix with no labels needed, so the top few components typically capture market-wide risk plus whatever else is driving broad co-movement that quarter -- including structure a named factor set like GICS sectors never thought to name. Residualizing the signal against those components strips out that latent exposure. The cost is interpretability and stability: a principal component isn't an explainable story, and both its meaning and its loadings can shift substantially between refit windows, unlike a sector label. It's typically used alongside named-factor neutralization, to catch what those miss, not instead of it.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n_days, n_assets = 250, 50

# simulate returns with one dominant market factor plus idiosyncratic noise
market = rng.normal(0, 0.01, n_days)
betas = rng.uniform(0.5, 1.5, n_assets)
returns = np.outer(market, betas) + rng.normal(0, 0.005, (n_days, n_assets))
ret_df = pd.DataFrame(returns, columns=[f"asset_{i}" for i in range(n_assets)])

# PCA via SVD on standardized returns -- top components capture the
# largest sources of common variance, market factor included
standardized = (ret_df - ret_df.mean()) / ret_df.std()
u, s, vt = np.linalg.svd(standardized.to_numpy(), full_matrices=False)
n_components = 3
loadings = vt[:n_components].T                     # (n_assets, n_components)

raw_signal = pd.Series(rng.normal(size=n_assets), index=ret_df.columns)

# regress the cross-sectional signal on the asset loadings and keep the
# residual -- same mechanic as regressing out sector dummies, different X
X = np.column_stack([np.ones(n_assets), loadings])
beta_hat, *_ = np.linalg.lstsq(X, raw_signal.to_numpy(), rcond=None)
fitted = X @ beta_hat
neutral_signal = pd.Series(raw_signal.to_numpy() - fitted, index=ret_df.columns)

print(neutral_signal.head())
print("explained variance ratio, top 3:", (s[:n_components] ** 2 / (s ** 2).sum()).round(3))`,
    trap: `Refitting the PCA on every rebalance and treating "orthogonal to PC1" as a stable, comparable statement over time. PC1 on Monday and PC1 three months later are not guaranteed to represent the same underlying risk -- components can rotate or swap order between refits, so a neutralization that looks consistent quarter to quarter may be exposing you to a completely different latent factor than it removed last time.`,
    followUp: `How would you decide how many components to neutralize against -- 2? 5? 10? (A common approach is a scree plot / explained-variance elbow, or comparing against the Marchenko-Pastur eigenvalue bound to keep only components that explain more variance than pure noise would produce for a matrix of that size and sample length.)`,
  },
  {
    id: "qr-features-20260902-rank-pct-scale-free",
    module: "features",
    title: "rank(pct=True) vs z-scoring for combining heterogeneous features",
    difficulty: "warmup",
    question: `You want to combine raw 21-day momentum with several other features that live on very different scales, without a full cross-sectional z-score. What's the simplest scale-free transform, and when should you reach for it instead of a z-score?`,
    thinking: `groupby(date).rank(pct=True) converts every name's raw value into its percentile position within that day's cross-section, landing everything on the same (0, 1] scale regardless of the feature's original units or distribution shape. Because it only depends on ORDER, not magnitude, one extreme outlier just becomes "the highest (or lowest) name today" instead of dragging a mean and standard deviation the way it would in a z-score -- useful when combining features whose distributions are heavy-tailed or simply not comparable in scale. The cost is that rank throws away magnitude information entirely: two names ranked consecutively could have nearly identical raw values or wildly different ones, and rank can't tell you which. A z-score keeps that distance information, which matters when the downstream consumer (like a mean-variance optimizer) actually needs scaled inputs, not just an ordering.`,
    answer: `groupby('date')['feature'].rank(pct=True) turns each day's cross-section into percentiles in (0, 1], which is robust to outliers and scale differences since it only depends on order, not magnitude -- good for averaging together features that live on very different scales. Reach for a z-score instead when the downstream use (like an optimizer) actually needs the relative distance between names, not just their ranking, since rank discards that information entirely.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "date": ["2026-09-02"] * 5,
    "ticker": ["A", "B", "C", "D", "E"],
    "mom_21d": [0.15, -0.02, 0.31, 0.01, -0.40],   # one big outlier at -0.40
})

# pct=True maps each cross-section to (0, 1] by rank, so the -0.40 outlier
# just becomes "the lowest of 5" instead of dragging the mean/std of a z-score
panel["mom_rank"] = panel.groupby("date")["mom_21d"].rank(pct=True)
print(panel)

# for comparison: a z-score is sensitive to that outlier's exact magnitude,
# not just its ordering, which can dominate a naive average-of-features
mean = panel.groupby("date")["mom_21d"].transform("mean")
std = panel.groupby("date")["mom_21d"].transform("std")
panel["mom_zscore"] = (panel["mom_21d"] - mean) / std
print(panel)`,
    trap: `Treating rank(pct=True) as a universal drop-in replacement for z-scoring. Feeding rank-transformed features straight into a mean-variance optimizer, or anything else that needs actual magnitude and dispersion, silently discards information the optimizer depends on -- rank is for robust combination and comparison, not for every place a numeric feature is consumed.`,
    followUp: `If two names are tied on the raw feature value, how does rank(pct=True) resolve the tie, and does that choice matter here? (By default it averages the tied ranks; for a mostly-continuous feature like momentum, ties are rare enough not to matter, but for a discrete or heavily-bucketed feature the tie-breaking method can change which name ends up in the top vs second bucket.)`,
  },
  {
    id: "qr-features-20260903-psi-drift-monitoring",
    module: "features",
    title: "Monitoring feature drift in production with the Population Stability Index",
    difficulty: "hard",
    question: `A momentum feature that's been stable in your backtest for years suddenly starts producing much more extreme cross-sectional values in live trading over the past two weeks. Before assuming the underlying signal broke, how would you quantify whether the feature's live distribution has actually shifted from its historical training distribution, in a way you could alert on automatically?`,
    thinking: `Reach for the Population Stability Index (PSI), a standard way to compare a variable's distribution across two periods: bin both periods into the same buckets, usually deciles fixed from the reference/training period, and sum (pct_live - pct_ref) times the log of (pct_live / pct_ref) across bins. A value near zero means the distributions match; rough industry bands treat under 0.1 as stable, 0.1 to 0.25 as a moderate shift worth investigating, and above 0.25 as a major shift. This beats eyeballing mean and std because a distribution can change shape -- fatter tails, a new mode -- while those two summary numbers barely move, and PSI is sensitive to exactly that kind of shape change. The practical setup is a monitoring job: fix the bin edges once from a stable historical reference window, then compute PSI for each new live window against those same fixed edges and alert past a threshold. Recomputing edges from the live data each time would hide the very shift being checked for, since the live data would always look distributed like itself.`,
    answer: `Compute the Population Stability Index: bin the reference (training-period) distribution into deciles, bin the live-period feature into those same fixed edges, and sum (pct_live - pct_ref) times log(pct_live / pct_ref) across bins. PSI under 0.1 is stable, 0.1 to 0.25 is a moderate shift worth investigating, above 0.25 signals a material change -- and because it's shape-sensitive, it catches drift that a simple mean/std comparison would miss.`,
    python: `import numpy as np
import pandas as pd

def psi(reference: pd.Series, live: pd.Series, n_bins: int = 10) -> float:
    # bin edges come from the REFERENCE period only and stay fixed --
    # recomputing edges from live data would hide the very shift being checked for
    edges = np.quantile(reference.dropna(), np.linspace(0, 1, n_bins + 1))
    edges[0], edges[-1] = -np.inf, np.inf   # catch live values outside the historical range

    ref_counts = pd.cut(reference, edges).value_counts(sort=False)
    live_counts = pd.cut(live, edges).value_counts(sort=False)

    ref_pct = (ref_counts / len(reference)).clip(lower=1e-4)   # avoid log(0)
    live_pct = (live_counts / len(live)).clip(lower=1e-4)

    return float(((live_pct - ref_pct) * np.log(live_pct / ref_pct)).sum())

rng = np.random.default_rng(0)
reference = pd.Series(rng.normal(0, 1, 5000))          # training-period feature
live = pd.Series(rng.normal(0.1, 1.8, 500))              # live feature, wider and shifted

score = psi(reference, live)
print("PSI:", round(score, 3))   # well above 0.25 here -- a real distributional shift`,
    trap: `Recomputing bin edges from the live window instead of fixing them from the reference period. A shifted distribution then just gets re-binned around its own new shape, and PSI comes back near zero every time no matter how far the feature has actually drifted -- the check silently stops checking anything.`,
  },
  {
    id: "qr-features-20260904-winsorize-before-zscore",
    module: "features",
    title: "Winsorizing before z-scoring a cross-sectional feature",
    difficulty: "warmup",
    question: `You're building a cross-sectional z-score of a valuation feature (like earnings yield) across roughly 2000 names for today's date. A handful of names have extreme values -- a stock with near-zero earnings can blow the ratio up to 500x normal. If you z-score first, what breaks, and how does winsorizing fix it?`,
    thinking: `A z-score is (x - mean) / std, and both the mean and especially the std are extremely sensitive to a handful of extreme outliers -- one name at 500x the typical value can single-handedly inflate the std enough that every other name's z-score gets crushed toward zero, even though those names have perfectly normal, meaningfully different values relative to each other. The fix is to clip (winsorize) the raw feature to some percentile band, say the 1st/99th percentile, before computing mean and std, so the outlier's magnitude no longer distorts the scale used to score everyone else. You're not deleting the outlier's rank information, just capping how much leverage its raw magnitude gets over the whole cross-section's scaling.`,
    answer: `Z-scoring directly lets one or two extreme values inflate the std enough to compress every other name's z-score toward zero, destroying the ranking signal you actually care about for the other 1998 names. Clip the raw feature to a percentile band (e.g. 1st/99th) before computing mean and std, so the outlier can't dominate the scale used to score everyone else.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
earnings_yield = pd.Series(rng.normal(0.05, 0.02, 2000))
earnings_yield.iloc[7] = 25.0   # a near-zero-earnings name blows the ratio up

# WRONG: raw z-score -- one outlier inflates std, crushing everyone else's spread
z_raw = (earnings_yield - earnings_yield.mean()) / earnings_yield.std()
print(z_raw.drop(index=7).abs().max())   # tiny -- real cross-sectional spread is gone

# RIGHT: winsorize (clip) to a percentile band first, THEN z-score
lo, hi = earnings_yield.quantile([0.01, 0.99])
winsorized = earnings_yield.clip(lower=lo, upper=hi)
z_clean = (winsorized - winsorized.mean()) / winsorized.std()
print(z_clean.drop(index=7).abs().max())   # meaningful spread preserved`,
    trap: `Winsorizing using percentile thresholds computed over the whole universe and applying them uniformly across every sector -- a percentile band fit on the full cross-section can still let a sector-specific outlier through undamped if that sector's typical scale differs a lot from the universe's.`,
  },
  {
    id: "qr-features-20260905-onehot-vs-target-encoding",
    module: "features",
    title: "One-hot vs target encoding for a categorical sector feature",
    difficulty: "core",
    question: `You want to feed GICS sector as a model input alongside your numeric features. One-hot encoding it gives you ~11 sparse binary columns; a teammate suggests target encoding instead -- replacing each sector with the historical mean forward return for stocks in that sector. Which do you use, and what's the risk with the second approach?`,
    thinking: `One-hot is safe but wasteful: 11 mostly-zero columns for one categorical variable, no ordinal assumption imposed, and every tree or linear model handles it without leaking anything, at the cost of dimensionality and the model having to independently rediscover any structure across sectors. Target encoding is more compact and can capture sector-level effect size directly as a single number, but the mean forward return per sector is a summary statistic of the labels themselves -- fold it in using the same rows you're about to train on, and rows have already seen their own outcome baked into their own feature, which is direct target leakage, not a subtle one. In a cross-sectional panel this gets worse than in i.i.d. data: sector composition and sector-level return patterns are autocorrelated over time, so computing the target encoding once on the full history and reusing it for early dates in that same history leaks future sector performance into the past as well. If target encoding is used, it needs both out-of-fold computation and a point-in-time-only history window for each date, which is meaningfully more machinery than one-hot -- so one-hot is the sane default and target encoding is only worth the risk when 11 columns is actually a real bottleneck.`,
    answer: `Default to one-hot -- it's leak-proof and a handful of sparse binary columns costs little. Target encoding (replacing sector with its historical mean forward return) risks direct target leakage if computed on the same rows being trained, and risks temporal leakage if computed once over full history rather than point-in-time; it needs out-of-fold, rolling-window computation to be safe, and is only worth that machinery when dimensionality is a real bottleneck.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02"] * 4),
    "ticker": ["A", "B", "C", "D"],
    "sector": ["Tech", "Tech", "Energy", "Energy"],
    "fwd_return": [0.01, 0.02, -0.01, 0.00],
})

# one-hot: safe, no leakage, no ordinal assumption -- the sane default
onehot = pd.get_dummies(panel["sector"], prefix="sector")
print(onehot)

# target encoding done WRONG: uses the very fwd_return column being predicted,
# computed over the same rows -- direct leakage, each row sees its own outcome baked in
leaky_target_enc = panel.groupby("sector")["fwd_return"].transform("mean")
print(leaky_target_enc)

# a safer version at minimum requires: (1) compute the sector mean only from
# OTHER rows (leave-one-out) and (2) only from dates strictly before the
# current one -- both are real machinery, not a one-line groupby().transform()`,
    trap: `panel.groupby("sector")["fwd_return"].transform("mean") as a "feature" -- transform broadcasts the group mean back onto every row including itself, so a row with an unusually large forward return pulls its own encoded feature toward that same large value, which is target leakage in a single line that looks completely idiomatic.`,
    followUp: `How would you fix the leave-one-out version to also respect point-in-time? (Restrict the groupby to rows with date < current row's date -- an expanding, not full-sample, sector mean -- so early-history rows get an encoding built only from what was actually known by then, at the cost of a noisier estimate for names early in the sample.)`,
  },
  {
    id: "qr-features-20260906-nan-propagation-composite-score",
    module: "features",
    title: "NaN propagation when averaging several z-scored features into one composite",
    difficulty: "warmup",
    question: `You build a composite alpha score as the simple average of five z-scored features. One stock is missing two of the five features today (say, a fundamentals feature not yet reported this quarter). Using composite = features_df.mean(axis=1) to average across columns, what actually happens to that stock's score, and is it what you want?`,
    thinking: `pandas' mean(axis=1) skips NaNs by default, so a row missing 2 of 5 features quietly averages over only the 3 that exist -- which sounds convenient, but changes what the composite actually represents from row to row: some stocks are a 5-feature average, others a 3-feature average, with nothing marking the difference. That's not obviously wrong, since using what you have is often reasonable, but it silently changes the score's effective weighting and can make missing-heavy names look artificially extreme if the few features that do exist happen to be correlated outliers. The fix isn't a single universal answer -- it's making the behavior explicit: either require a minimum feature count via min_count, or track how many features contributed per row, so a downstream consumer can discount low-coverage scores instead of trusting every composite value equally.`,
    answer: `mean(axis=1) skips NaNs by default, so a row missing 2 of 5 features silently becomes a 3-feature average instead of erroring or returning NaN -- which changes what the composite represents row to row without flagging it. Make it explicit instead: use min_count to require a minimum number of contributing features (NaN below that), and track a per-row feature count so downstream code can discount or filter low-coverage composite scores rather than trusting every value equally.`,
    python: `import pandas as pd
import numpy as np

features = pd.DataFrame({
    "value_z":    [1.2, 0.3, np.nan],
    "momentum_z": [-0.5, 0.8, np.nan],
    "quality_z":  [0.9, np.nan, 0.4],
    "growth_z":   [0.1, -0.2, 0.6],
    "size_z":     [-0.3, 0.5, np.nan],
}, index=["AAPL", "MSFT", "SHELLCO"])

# default mean(axis=1): silently averages over whatever ISN'T NaN per row --
# AAPL and MSFT use 4-5 features, SHELLCO's composite comes from just 2
naive_composite = features.mean(axis=1)

# make coverage explicit: track how many features actually contributed
n_available = features.notna().sum(axis=1)

# require at least 3 of 5 features, or the composite is NaN rather than a
# thin, possibly misleading average -- min_count enforces this in one call
composite = features.sum(axis=1, min_count=3) / n_available.where(n_available >= 3)

print(pd.DataFrame({"n_available": n_available, "naive": naive_composite, "guarded": composite}))
# SHELLCO: naive gives a confident-looking number from only 2 features;
# guarded correctly returns NaN, flagging it as too thin to trust`,
    trap: `Trusting a composite score's magnitude equally across every row without checking coverage. A name missing its most extreme feature can end up with an artificially moderate-looking score purely from averaging over fewer inputs, and a portfolio construction step that ranks on the composite has no way to know that difference unless coverage is tracked separately.`,
  },
  {
    id: "qr-features-20260907-groupby-shift-panel-boundary-leak",
    module: "features",
    title: "A plain shift(1) on a stacked panel leaks yesterday's OTHER ticker into today's lag feature",
    difficulty: "core",
    question: `You have a long-format panel sorted by ["ticker", "date"] and build a lagged feature with df["lag_ret"] = df["return"].shift(1), intending "yesterday's return for this ticker." For most rows it works, but the first row of every ticker except the very first one in the DataFrame gets a nonsensical value. What's the bug, and what's the fix?`,
    thinking: `shift(1) is a purely positional operation on the Series -- it has no idea the DataFrame is actually many tickers stacked end to end. On every row except the very first row of the entire panel, "the row above" is either the same ticker's previous date (correct) or, at the boundary between two tickers, an entirely different ticker's LAST date (wrong, but shift doesn't know that and happily returns it). This is invisible in casual inspection because most rows are correct -- only the first row of every ticker (after the first) is actually wrong, and if you eyeball a random sample you might never land on one. The fix is grouping by ticker before shifting, groupby("ticker")["return"].shift(1), so the operation resets at each group boundary and correctly produces NaN for a ticker's first date rather than silently importing the previous ticker's last-known value.`,
    answer: `shift(1) is purely positional, so at the boundary between two tickers in a stacked panel, "the row above" is the previous ticker's last row, not this ticker's yesterday -- and shift returns it anyway with no error. It only affects the first row of every ticker after the first, which makes it easy to miss on casual inspection. Fix with a grouped shift: df.groupby("ticker")["return"].shift(1), which resets at each group boundary and correctly returns NaN for a ticker's first available date.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL", "MSFT", "MSFT", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-05", "2026-01-06"] * 2),
    "return": [0.010, -0.005, 0.020, 0.030, -0.010, 0.008],
})

# WRONG: plain shift is purely positional -- at row 3 (MSFT's first row),
# "the row above" is AAPL's last row, not MSFT's yesterday
panel["lag_ret_naive"] = panel["return"].shift(1)

# RIGHT: grouped shift resets at each ticker boundary
panel["lag_ret_grouped"] = panel.groupby("ticker")["return"].shift(1)

print(panel[["ticker", "date", "return", "lag_ret_naive", "lag_ret_grouped"]])
# MSFT's first row: lag_ret_naive = 0.020 (AAPL's last return -- WRONG, a different ticker)
#                   lag_ret_grouped = NaN (correct -- MSFT has no prior day in this panel)`,
    trap: `Testing the lag feature by checking a handful of rows in the middle of one ticker's block and declaring it correct. The bug is entirely concentrated at ticker boundaries -- a spot check that doesn't specifically look at the first row of each new ticker will pass every time despite the panel being wrong.`,
    followUp: `Does sorting the panel by ["date", "ticker"] instead of ["ticker", "date"] change anything about this bug? (Makes it worse, not better -- with date as the primary sort key, EVERY row's "row above" is a different ticker on the same or adjacent date, so a naive shift(1) would be wrong almost everywhere instead of just at ticker boundaries; the grouped shift is required regardless of sort order, but getting the sort order right first is what makes the bug rare enough to hide in casual testing.)`,
  },
  {
    id: "qr-features-20260908-qcut-duplicate-edges",
    module: "features",
    title: "pd.qcut with duplicate values: the bin-edge collapse",
    difficulty: "core",
    question: `You bucket a cross-sectional signal into quintiles each day with pd.qcut(sig, 5, labels=False), and it works fine most days but raises "Bin edges must be unique" on days when a large fraction of stocks share the exact same signal value -- say, an accruals ratio that is exactly zero for many small-caps with no reported accruals. What is happening, and how do you handle it without silently distorting the buckets?`,
    thinking: `qcut tries to build bin edges from the signal's empirical quantiles so each bucket gets an equal COUNT of observations -- but if many stocks share an identical value (a common floor like exactly zero), several quantile boundaries land on that same number, and qcut cannot build a monotonically increasing set of edges from duplicates, so it raises rather than guess. The tempting fix, duplicates="drop", silences the error by merging adjacent bins that would have shared an edge -- but that quietly gives you FEWER than 5 buckets on exactly the days ties are worst, so "quintile 3" does not mean the same thing on a normal day versus a heavy-tie day, and downstream code assuming exactly 5 labels breaks silently. A more honest fix breaks ties before binning: bucket on the cross-sectional RANK, which is always unique after a deterministic tie-break, rather than collapsing bins away.`,
    answer: `qcut needs strictly increasing quantile boundaries, and when many stocks share an identical value several boundaries collapse onto the same number, so qcut refuses to guess and raises. duplicates="drop" silences it but produces a variable number of buckets depending on how many ties exist that day, silently breaking any code that assumes exactly 5 labels. Better: qcut on the cross-sectional RANK (unique after a stable tie-break) rather than the raw value, so bucket count stays constant and ties are broken deterministically instead of merged away.`,
    python: `import pandas as pd
import numpy as np

# a day where many small-caps report exactly zero accruals
sig = pd.Series([0.0, 0.0, 0.0, 0.0, 0.02, 0.05, 0.08, 0.11, 0.15, 0.20])

# WRONG (raises): too many observations tied at 0.0 to build 5 unique edges
try:
    pd.qcut(sig, 5, labels=False)
except ValueError as e:
    print("qcut raised:", e)

# QUICK FIX, but unstable bucket count across days:
bucketed_dropped = pd.qcut(sig, 5, labels=False, duplicates="drop")
print(bucketed_dropped.nunique())   # fewer than 5 -- "quintile" no longer means 1/5 of the universe

# BETTER: bin on rank (always unique after a deterministic tie-break),
# so every day gets exactly 5 buckets with a consistent tie-breaking rule
ranked = sig.rank(method="first")   # ties broken by original order -- fully deterministic
bucketed_rank = pd.qcut(ranked, 5, labels=False)
print(bucketed_rank.tolist())        # exactly 5 distinct buckets, every day, guaranteed`,
    trap: `Using rank(method="average") instead of method="first" before qcut. Average ranking still produces tied values for genuinely identical inputs (all the zero-accrual stocks get the same average rank), so it does not actually solve the duplicate-edges problem -- it just moves the tie from the raw signal to the rank, and qcut can still fail.`,
    followUp: `On the heaviest-tie days, quintile 1 might now contain twice as many names as quintile 5 purely from how rank(method="first") happened to order the ties. Does that lopsidedness matter for a portfolio built by equal-weighting each quintile?`,
  },
  {
    id: "qr-features-20260909-ewm-halflife-vs-rolling-window",
    module: "features",
    title: "EWMA half-life decay vs a simple rolling window for a momentum feature",
    difficulty: "warmup",
    question: `You're building a 20-day momentum feature. One teammate computes it as a simple rolling mean of daily returns over the last 20 days; another uses an exponentially-weighted mean with a half-life tuned to roughly match. What's the actual difference in what these two features capture, and when would you prefer one over the other?`,
    thinking: `A simple rolling window gives every one of the last 20 observations EQUAL weight and then, critically, gives the 21st-day-ago observation ZERO weight -- it drops out of the window entirely and abruptly on a single day, a discontinuity that has nothing to do with the market and everything to do with your window size choice. An EWMA with half-life h instead weights recent observations most heavily and decays smoothly and continuously, with no observation ever exactly zero (just asymptotically negligible), so there's no single day where the feature jumps because "old data fell out of the window." The tradeoff: EWMA responds faster to a genuine regime change (recent data dominates) but never fully forgets the deep past, which can be a feature (smoother) or a bug (slow to fully reset) depending on the signal's actual half-life in reality -- and matching a target half-life to a fixed window size is only ever approximate, not equivalent.`,
    answer: `A rolling window weights the last N days equally then drops the (N+1)-day-old observation to exactly zero all at once -- a mechanical discontinuity uncorrelated with the market. An EWMA with a matched half-life weights recent data more and decays continuously, so there's no single-day jump from data falling out of the window, and it reacts a bit faster to genuine regime changes. Prefer rolling when you want a hard, easily-explained window; prefer EWMA when you want smooth decay and faster response without discontinuities.`,
    python: `import pandas as pd
import numpy as np

np.random.seed(0)
returns = pd.Series(np.random.randn(60) * 0.01)

# simple rolling: equal weight over exactly 20 days, then a hard drop
rolling_mom = returns.rolling(window=20).mean()

# EWMA: half-life of 20 days means a return from 20 days ago
# has HALF the weight of today's return, decaying smoothly forever
ewm_mom = returns.ewm(halflife=20).mean()

# the discontinuity: day 25's return is inside the 20-day rolling
# window as of day 40, but has already dropped out by day 46
print("rolling on day 40:", rolling_mom.iloc[40])
print("rolling on day 46:", rolling_mom.iloc[46])   # day 25 already dropped out
print("ewm same days:", ewm_mom.iloc[40], ewm_mom.iloc[46])   # smoother transition`,
    trap: `Assuming a half-life parameter and a rolling window of the "same" length capture the same information. They're both O(N)-ish in effective sample size but the WEIGHTING SHAPE is entirely different -- treating them as interchangeable when tuning a signal (e.g. reusing a rolling-window-tuned lookback directly as an EWMA half-life) can quietly change the feature's actual responsiveness.`,
    followUp: `How would you empirically choose between a 20-day rolling window and a matched-half-life EWMA for a specific signal, rather than picking one by intuition?`,
  },
  {
    id: "qr-features-20260910-ddof-small-universe",
    module: "features",
    title: "ddof in a cross-sectional z-score with a small universe",
    difficulty: "warmup",
    question: `You cross-sectionally z-score a signal on a day when your universe has shrunk to just 12 names (a sector-specific book). A teammate notices the z-scores look slightly different depending on whether they use pandas' default std() or NumPy's default std(). Why do the two disagree, and does it matter here?`,
    thinking: `Trace the difference to one parameter: pandas' Series.std() defaults to ddof=1 (dividing the sum of squared deviations by n minus 1, the unbiased sample estimator), while NumPy's np.std() defaults to ddof=0 (dividing by n, the population estimator). For large n the difference between dividing by n and n minus 1 is negligible, but at n=12 dividing by 11 instead of 12 inflates the estimated standard deviation by about 4.5%, and every z-score in that day's cross-section shifts by the same multiplicative factor. It rarely changes which stocks look most extreme -- z-scores are just rescaled together -- but it DOES change comparability against other dates with different universe sizes, and it changes absolute thresholds (a rule like "flag z-scores above 2") inconsistently across a book whose universe size varies day to day.`,
    answer: `pandas defaults to ddof=1 (divide by n minus 1, the unbiased sample estimator); NumPy defaults to ddof=0 (divide by n). At n=12 that is an 11-vs-12 divisor, about a 4.5% difference in the estimated standard deviation, so every z-score in that day's cross-section is scaled by the same factor. It will not reorder the ranking, but it does matter for any fixed z-score threshold or for comparing z-scores across days with different universe sizes -- pick one convention and keep it fixed everywhere.`,
    python: `import pandas as pd
import numpy as np

sig = pd.Series([1.2, 0.8, 1.5, 0.9, 1.1, 1.3, 0.7, 1.0, 1.4, 0.85, 1.05, 1.25])

std_pandas = sig.std()          # ddof=1 by default: divide by (n - 1) = 11
std_numpy = np.std(sig.values)  # ddof=0 by default: divide by n = 12

z_pandas = (sig - sig.mean()) / std_pandas
z_numpy = (sig - sig.mean()) / std_numpy

# same RANKING, different SCALE -- the ratio between the two z-score
# series is constant and equal to sqrt(n / (n - 1))
ratio = z_pandas / z_numpy
print(round(std_pandas, 4), round(std_numpy, 4), round(ratio.iloc[0], 4))

# the gap shrinks fast as the universe grows -- barely matters at n=500
for n in [12, 50, 500]:
    print(n, round((n / (n - 1)) ** 0.5, 4))`,
    trap: `Mixing the two libraries' defaults within the same pipeline -- computing the mean with pandas but the standard deviation with a raw NumPy call somewhere downstream, or vice versa -- so the effective ddof silently differs day to day depending on which code path a given universe size happened to hit, without anyone choosing that on purpose.`,
    followUp: `Does the ddof choice matter at all if the z-scores only feed a rank-based portfolio construction step? (No -- ranks depend only on ordering, and both ddof conventions scale every value in a date by the identical constant, so relative order is completely unaffected; it only matters for magnitude-sensitive uses like fixed thresholds or cross-date comparisons.)`,
  },
  {
    id: "qr-features-20260911-ratio-feature-inf",
    module: "features",
    title: "A ratio feature blowing up to inf when the denominator is near zero",
    difficulty: "core",
    question: `You build an earnings yield feature as earnings / price for your cross-sectional model. A handful of penny-stock rows come back as inf, and your z-score for the whole date is now NaN because the mean of a column containing inf is inf, -inf, or nan depending on which signs appear. How do you fix this properly, not just mask the symptom?`,
    thinking: `inf is a legitimate float value here, not a bug in isolation -- earnings / price really is enormous when price is a few cents, so np.inf is mathematically "correct." The bug is trusting that value as a real cross-sectional observation. Ask what a quant would actually want the feature to mean: is a $0.03 penny stock with $0.001 in earnings genuinely showing the strongest earnings yield in your universe, or is that number an artifact of an illiquid, barely-tradable name where the ratio carries no real information? Usually the latter, so the fix belongs upstream of the ratio, not downstream: exclude names below a price/liquidity floor BEFORE computing it, rather than computing an unbounded ratio and cleaning up whatever falls out. If infs still slip through, replace them explicitly with NaN -- never a large finite number, which just relocates the distortion -- so the existing NaN-handling and winsorization pipeline treats them as missing, not as a real extreme.`,
    answer: `np.inf here is mathematically correct, not a bug -- a near-zero denominator legitimately blows up the ratio, but that observation carries no real cross-sectional information. Fix it upstream: apply a minimum price/liquidity filter before computing the ratio so those names never enter the feature at all. If some infs still get through, replace them explicitly with NaN -- never a large finite number, which just relocates the distortion -- and let the existing NaN and winsorization pipeline treat them as missing, not as a legitimate extreme value.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "ticker":   ["AAPL", "MSFT", "PENNY"],
    "earnings": [6.1, 11.8, 0.001],
    "price":    [185.0, 370.0, 0.03],   # PENNY's price is near zero
})

# the ratio is mathematically correct, and mathematically useless here
df["earn_yield_raw"] = df["earnings"] / df["price"]
# push PENNY's price toward zero and this blows past any reasonable bound

# FIX 1 (preferred): filter the denominator BEFORE the ratio exists at all
MIN_PRICE = 1.00
priced_ok = df["price"] >= MIN_PRICE
df.loc[~priced_ok, "earn_yield_raw"] = np.nan

# FIX 2 (belt and braces): catch any inf that still slips through, and
# turn it into NaN explicitly -- never a large finite fill value
df["earn_yield_raw"] = df["earn_yield_raw"].replace([np.inf, -np.inf], np.nan)

# now a cross-sectional z-score skips the bad row instead of propagating inf
mu, sigma = df["earn_yield_raw"].mean(), df["earn_yield_raw"].std()
df["earn_yield_z"] = (df["earn_yield_raw"] - mu) / sigma`,
    trap: `Reaching for .replace([np.inf, -np.inf], some_large_finite_number) to "fix" it without a filter. That still lets the penny-stock row dominate the z-score as an extreme outlier -- it moves the distortion from an obvious NaN/inf into a plausible-looking number that winsorization may not even catch if its clip bounds are computed from the already-corrupted distribution.`,
    followUp: `Your winsorization step runs BEFORE the inf replacement in the pipeline, not after. What does winsorizing a column that still contains inf actually do to the clip bounds it computes?`,
  },
  {
    id: "qr-features-20260912-qcut-ties",
    module: "features",
    title: "pd.qcut and ties: when quantile buckets aren't equal size",
    difficulty: "core",
    question: `You bucket a cross-sectional signal into quintiles each day with pd.qcut(sig, 5), and on some days one bucket ends up with twice as many names as the others, or the call raises an error entirely. What is going on, and how do you handle it?`,
    thinking: `qcut computes bucket edges from that day's empirical quantiles, then assigns every observation to the bucket whose edges contain it -- so it only produces exactly equal-sized buckets when there are no ties at the edges and enough distinct values to go around. A signal with many identical values -- a discrete rating, a lot of exact zeros, a winsorized tail all pinned to one clipped value -- can put dozens of names exactly on a bucket boundary, and pandas either has to break the tie somehow, producing lopsided bucket sizes, or, if there are too few DISTINCT edge values to form the requested number of buckets at all, raise an error outright. Reach for duplicates="drop" to fall back gracefully to fewer buckets rather than crash, or rank the signal first -- breaking ties by a deterministic rule such as original row order -- and qcut the RANKS instead, which guarantees exactly equal-sized buckets regardless of how many raw values tie, at the cost of choosing that tie-break rule explicitly rather than leaving it to chance.`,
    answer: `qcut derives bucket edges from the day's empirical quantiles, so heavy ties at those edges -- a winsorized tail all clipped to one value, a discrete rating field, many exact zeros -- either force lopsided bucket sizes or, with too few distinct edge values, raise an error. Fix with duplicates="drop" to fall back to fewer buckets gracefully, or rank the signal first and qcut the ranks, which always yields exactly equal-sized buckets since ranks have no ties left to break unpredictably -- just make the tie-break rule, such as a stable rank by original order, explicit and deterministic rather than accidental.`,
    python: `import pandas as pd
import numpy as np

# a signal with a heavily winsorized tail: many names pinned to the same
# clipped value, which is exactly what breaks qcut's edge assumptions
sig = pd.Series([0.02, 0.02, 0.02, 0.02, 0.05, 0.08, 0.11, 0.14, 0.17, 0.20])

try:
    buckets_raw = pd.qcut(sig, 5)
except ValueError as e:
    print("raised:", e)   # not enough distinct edge values for 5 buckets

# FIX 1: fall back to fewer buckets gracefully instead of crashing
buckets_dropped = pd.qcut(sig, 5, duplicates="drop")
print(buckets_dropped.value_counts())

# FIX 2 (preferred for a strict N-bucket contract): rank first, then qcut
# the ranks -- ranks have no ties left, so bucket sizes are exactly equal
ranks = sig.rank(method="first")          # method="first": deterministic tie-break
buckets_ranked = pd.qcut(ranks, 5, labels=False)
print(buckets_ranked.value_counts())      # exactly 2 names per bucket, always`,
    trap: `Silently catching the qcut ValueError and skipping that date's rebalance entirely. A day with heavy ties is usually a day with a real, checkable data problem -- a stale winsorization cap, a burst of identical zero-volume prints -- and swallowing the exception instead of investigating means the same root cause quietly recurs on every future date with the same issue.`,
    followUp: `Ranking with method="first" breaks ties by row order, which for a long panel usually means by whatever order the data happened to load in. What would you rank by instead if you wanted the tie-break to be economically meaningful rather than arbitrary?`,
  },
  {
    id: "qr-features-20260913-ffill-inflates-effective-n",
    module: "features",
    title: "Forward-filling a monthly fundamental feature into a daily panel inflates your effective sample size",
    difficulty: "core",
    question: `You forward-fill a monthly-reported fundamental (say, a valuation ratio from quarterly filings) across every trading day so each daily row has a non-null feature value, then run a daily cross-sectional regression of returns on this feature over a year of data, treating it as roughly 252 times the universe size in independent observations. What's wrong with that count, and what does it imply for how you interpret the regression's significance?`,
    thinking: `Ask what actually changes day to day: the underlying fundamental genuinely updates maybe four times a year, and ffill just copies the last known value forward -- every one of those ~63 consecutive daily rows between refreshes carries an IDENTICAL feature value, so with respect to that regressor they are not fresh, independent draws, they're the same observation repeated. Counting each copy as its own independent row massively overstates the effective sample size feeding the regression's standard error, which understates the standard error and inflates the t-stat on the feature's coefficient -- the same underlying mechanism as ignoring same-date cross-sectional correlation, just running in the time dimension of a single slow-moving regressor instead. The honest fix isn't to drop duplicate rows (that still ignores genuine day-to-day variation in the label), it's to cluster standard errors by name and by the feature's true refresh period, or to collapse to one observation per refresh.`,
    answer: `Forward-filling a monthly feature across every trading day doesn't create new information -- the feature value is identical for up to ~63 consecutive rows, so those rows aren't independent draws with respect to that regressor. Counting them as one independent observation per trading day massively overstates your effective sample size and understates standard errors, making the coefficient look far more significant than it is. Correct for it by clustering standard errors by name and by the feature's true refresh period (e.g. fiscal quarter), not by simply dropping duplicate rows, which still ignores genuine daily variation in the label.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_names, n_quarters = 200, 8
# the fundamental only genuinely changes once per quarter, per name
quarterly = pd.DataFrame({
    "name": np.repeat(np.arange(n_names), n_quarters),
    "quarter": np.tile(np.arange(n_quarters), n_names),
    "value": rng.normal(0, 1, n_names * n_quarters),
})

# forward-fill into a daily panel: ~63 trading days per quarter all
# get an IDENTICAL copy of that quarter's value -- no new information
days_per_quarter = 63
daily = quarterly.loc[quarterly.index.repeat(days_per_quarter)].reset_index(drop=True)
daily["day_in_q"] = daily.groupby(["name", "quarter"]).cumcount()

# counting rows as independent observations: n_names * n_quarters *
# days_per_quarter "observations" -- but only n_names * n_quarters of
# them are actually distinct pieces of information
naive_n = len(daily)
true_n = len(quarterly)
print(naive_n, true_n, naive_n / true_n)   # naive count overstates by 63x`,
    trap: `Believing the fix is simply to deduplicate consecutive identical feature rows before regressing. That removes the inflation coming from repeated VALUES but still throws away genuine day-to-day variation in the return label paired against each one, and doesn't produce correctly-sized standard errors on its own -- the honest fix clusters, it doesn't just prune rows.`,
    followUp: `The same trap applies to any feature reported on its own schedule. What changes if two features on your right-hand side update at DIFFERENT frequencies -- one monthly, one daily? Does clustering by the monthly feature's refresh period fix both, or does the daily feature need its own separate treatment?`,
  },
  {
    id: "qr-features-20260914-log-vs-simple-returns-momentum",
    module: "features",
    title: "Log returns vs simple returns as the base for a multi-day momentum feature",
    difficulty: "warmup",
    question: `You're building a 20-day momentum feature: the total return over the trailing 20 trading days. One teammate computes it by summing daily log returns; another by compounding daily simple returns. Do these give the same number, and which should the feature actually use?`,
    thinking: `Simple returns compound MULTIPLICATIVELY -- the correct 20-day total return is the product of (1 + each daily simple return) minus one, not their sum, because a simple return is relative to a moving base. Log returns compound ADDITIVELY by construction (log of price ratio telescopes into a sum of daily log-return terms), which is exactly why summing daily log returns over a window is both correct and cheap -- one rolling sum instead of a rolling product. The two give slightly different numbers over the same window because log(1+r) is not linear in r, though they're close for small daily moves and diverge more the larger and more volatile the moves are. For a feature (as opposed to a P&L number that must match real dollars), log returns are usually the more convenient choice specifically because rolling-window aggregation stays a simple, numerically stable sum rather than a rolling product that can silently blow up or underflow over many periods.`,
    answer: `They're close but not identical: log returns compound additively, so summing them over a rolling window is exact and cheap, while simple returns compound multiplicatively, so the correct 20-day total return is a rolling PRODUCT of (1 + r), not a sum. For a momentum feature, log returns are usually preferred precisely because the window aggregation collapses to one rolling sum -- for actual P&L or dollar accounting, though, you want simple returns, since that's what real profit and loss compounds as.`,
    python: `import numpy as np
import pandas as pd

prices = pd.Series([100.0, 102.0, 101.0, 105.0, 103.0, 108.0])

simple_ret = prices.pct_change()
log_ret = np.log(prices / prices.shift(1))

# correct multi-day total return from simple returns: a rolling
# PRODUCT, not a sum -- summing would silently understate it
window = 3
mom_from_simple = (1 + simple_ret).rolling(window).apply(np.prod, raw=True) - 1

# correct multi-day total return from log returns: a plain rolling
# SUM, since log returns telescope additively by construction
mom_from_log = log_ret.rolling(window).sum()

print(mom_from_simple.round(4))
print(np.expm1(mom_from_log).round(4))   # convert back to simple-return units to compare`,
    trap: `Summing daily SIMPLE returns over the window instead of compounding them. For small daily moves the error is minor, but it's a real, silent bias -- always in the direction of understating true compounded return for a positively-trending series -- and it gets worse the longer the window and the more volatile the daily moves.`,
    followUp: `Your momentum feature needs to rank stocks cross-sectionally each day. Does the log-vs-simple choice actually change the resulting cross-sectional RANKING, or only the numeric scale of the feature?`,
  },
  {
    id: "qr-features-20260915-groupby-rank-pct-nan-handling",
    module: "features",
    title: "groupby.rank(pct=True) and NaN: where do missing values land?",
    difficulty: "core",
    question: `You compute a cross-sectional percentile rank of a value factor with df.groupby("date")["value_score"].rank(pct=True), but about 15% of names are missing value_score on any given day because fundamentals haven't been reported yet. You feed the result straight into a long-short portfolio construction step. What happens to the missing names, and why is that dangerous if you don't check for it?`,
    thinking: `rank's default na_option is "keep", meaning a NaN input stays NaN in the output rather than being assigned a rank at all -- so far that sounds safe. The real subtlety is what pct=True divides by: the percentile is computed relative to the count of NON-NaN values only, so a name's percentile answers "where do I rank among names WITH a score today," not "where do I rank among the full universe." That's usually exactly what you want for the rank itself. The actual failure mode is downstream: if the portfolio construction step then treats a NaN rank as rank zero, or drops the row silently without re-normalizing weights, you've quietly shrunk your investable universe in a way that correlates with whatever causes missing fundamentals -- small caps, foreign filers, recent IPOs -- a selection effect hiding inside a seemingly neutral ranking step.`,
    answer: `With the default na_option="keep", a NaN value_score produces a NaN rank rather than a zero or an arbitrary rank -- and the percentile is computed as a share of the names that DO have a score that day, not the full universe. The danger is entirely downstream: if the portfolio step doesn't explicitly handle NaN ranks (drop with re-normalized weights, or impute deliberately), it can silently zero-weight the name inconsistently or introduce a coverage-correlated bias, since missing fundamentals cluster in small caps and recent listings rather than being random.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date":  ["2024-01-02"] * 5,
    "ticker": ["A", "B", "C", "D", "E"],
    "value_score": [1.2, np.nan, 0.5, 2.1, np.nan],
})

# default na_option="keep" -- NaN inputs stay NaN, they don't get ranked
df["pct_rank"] = df.groupby("date")["value_score"].rank(pct=True)
# pct_rank is computed over the 3 NON-missing names only: A, C, D

n_missing = df["pct_rank"].isna().sum()
coverage = 1 - n_missing / len(df)
# ALWAYS check coverage before trusting the rank -- 15% missing on a
# stable day is normal; 15% missing concentrated in one sector is a bug

# explicit downstream handling: drop uncovered names and re-normalize
# weights over the smaller universe, rather than letting NaN silently
# propagate into a weight calculation
covered = df.dropna(subset=["pct_rank"]).copy()
covered["weight"] = (covered["pct_rank"] - 0.5) / covered["pct_rank"].abs().sum()`,
    trap: `Letting NaN ranks flow into a weight formula unchecked. Something like weight = pct_rank - 0.5 turns each NaN into a NaN weight, which many downstream pipelines then coerce to 0 -- functionally excluding the name, but silently, and in a way that never shows up as an explicit "missing coverage" flag anyone would think to check.`,
    followUp: `Coverage for value_score is stable at 85% overall, but drops to 40% specifically among names in their first year post-IPO. What bias does that introduce into a rank-based long-short portfolio, and how would you detect it without knowing to look for it in advance?`,
  },
  {
    id: "qr-features-20260916-log-market-cap-control",
    module: "features",
    title: "Why control for log(market cap), not raw market cap, when neutralizing size",
    difficulty: "core",
    question: `You want to strip out the size effect from a signal by regressing it on market cap and keeping the residual. Your first attempt uses raw market cap as the regressor and the neutralization barely changes anything for large-cap names but does something odd to micro-caps. What's wrong, and what should the regressor be?`,
    thinking: `Think about the actual shape of market cap across a universe: it spans maybe $100 million to $3 trillion, a range of four-plus orders of magnitude, and the distribution is heavily right-skewed -- a handful of mega-caps sit far out in the tail, dominating the regression's variance. A linear regression on raw market cap effectively asks "how does the signal change per extra dollar of cap," and that slope gets estimated almost entirely off the mega-cap tail, since they contribute enormously more to the sum of squared deviations than thousands of small- and mid-caps combined. So the fit barely bends for the tail (it IS the tail) while doing something close to arbitrary for the tightly-clustered small-cap mass, whose cap differences are tiny in dollar terms even though they matter enormously in relative terms. Taking log(market cap) first compresses the scale so that a doubling of cap -- economically comparable whether it's $200M to $400M or $200B to $400B -- moves the regressor by a similar amount everywhere, giving every part of the universe roughly equal leverage on the fitted line.`,
    answer: `Raw market cap is heavily right-skewed across orders of magnitude, so a linear regression on it is dominated by the handful of mega-cap names with enormous dollar-cap variance, and barely constrains the fit for the small-cap mass where relative differences matter more than absolute ones. Regressing on log(market cap) instead treats a doubling of cap the same way regardless of where in the distribution it happens, spreading the regression's leverage evenly across the universe and producing a size-neutralization that actually behaves sensibly for both mega-caps and micro-caps.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": ["MEGA1", "MEGA2", "SMALL1", "SMALL2", "SMALL3"],
    "market_cap": [800e9, 600e9, 250e6, 400e6, 180e6],   # 4+ orders of magnitude
    "signal": [1.2, -0.4, 2.1, 1.8, -0.9],
})

# WRONG: raw market cap as the regressor -- variance is dominated by the two
# mega-caps; the regression line barely "sees" the small-cap cluster at all
raw_beta = np.polyfit(df["market_cap"], df["signal"], deg=1)[0]

# RIGHT: log market cap compresses the scale so a doubling of cap moves the
# regressor by a comparable amount everywhere in the universe
df["log_mcap"] = np.log(df["market_cap"])
log_beta = np.polyfit(df["log_mcap"], df["signal"], deg=1)[0]

# neutralize: residual of signal after removing its log-size relationship
fitted = np.poly1d(np.polyfit(df["log_mcap"], df["signal"], deg=1))
df["signal_size_neutral"] = df["signal"] - fitted(df["log_mcap"])

# sanity check: the neutralized signal should have ~zero correlation with log size
resid_corr = df["signal_size_neutral"].corr(df["log_mcap"])
assert abs(resid_corr) < 1e-8`,
    trap: `Standardizing raw market cap (z-scoring it) instead of log-transforming it and assuming that fixes the skew. Z-scoring only rescales to unit variance -- it doesn't touch the shape of the distribution, so the same mega-cap-dominated regression happens on the standardized variable exactly as before.`,
    followUp: `Two universes -- one all large-caps, one all small-caps -- each show a clean, well-behaved log(market cap) neutralization on their own. Pooling them into one universe-wide regression produces a worse fit for both. What's happening, and does a single global size regression make sense across such a heterogeneous universe?`,
  },
  {
    id: "qr-features-20260917-window-choice-robustness",
    module: "features",
    title: "Window-length sensitivity: is your best lookback a real signal or overfit noise?",
    difficulty: "hard",
    question: `You backtest a momentum feature across lookback windows from 20 to 120 days and find that a 47-day window produces the highest Sharpe. Your PM asks if you should ship the 47-day version. How do you reason about whether that specific number is meaningful, and what would you report instead?`,
    thinking: `Scanning many window lengths and reporting only the single best one is the same disease as scanning many candidate signals and reporting only the winner -- both report the max of many noisy draws, which is upward biased and doesn't by itself mean the winning number is special. The diagnostic that separates a real effect from noise is the SHAPE of the whole sensitivity curve: a genuine, robust edge shows up as a smooth plateau spanning a range of nearby windows, because the market's actual dynamics don't know or care about the exact number 47. A sharp isolated spike surrounded by mediocre neighbors on either side is the signature of a window that happened to fit this particular sample's idiosyncrasies rather than a real underlying periodicity.`,
    answer: `Treat this like any other multiple-testing problem: scanning many window lengths and reporting the single maximum Sharpe reports the max of many noisy draws, which is upward biased and isn't itself evidence that 47 specifically matters. Plot Sharpe against window length across the whole grid -- a robust effect shows up as a smooth plateau spanning nearby windows, while an isolated spike surrounded by mediocre neighbors is the signature of overfitting to that one sample. Ship a window from the middle of a stable plateau, not the single grid-search maximum, and discount the reported Sharpe for having searched.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
returns = pd.Series(rng.normal(0.0003, 0.01, 1500))

def momentum_sharpe(window: int) -> float:
    signal = returns.rolling(window).sum().shift(1)   # lagged lookback momentum
    strat_rets = np.sign(signal) * returns
    return strat_rets.mean() / strat_rets.std() * np.sqrt(252)

windows = range(20, 121)
sharpes = pd.Series({w: momentum_sharpe(w) for w in windows})

best_window = sharpes.idxmax()
print(best_window, round(sharpes.max(), 2))

# the diagnostic that matters: is the peak part of a smooth plateau,
# or an isolated spike? check the neighborhood around the argmax
neighborhood = sharpes.loc[best_window - 10 : best_window + 10]
print(round(neighborhood.std(), 3))   # small = plateau (trust it); large = likely noise`,
    trap: `Reporting the backtested Sharpe of the single best window as if it were the strategy's true expected Sharpe, with no penalty for having searched over roughly 100 candidate windows to find it -- the same optimism bias as "5 of 100 signals look great," just applied to a hyperparameter instead of a signal universe.`,
    followUp: `How would you formally quantify how much of the 47-day window's apparent edge is search bias -- what resampling or holdout procedure would you actually run?`,
  },
  {
    id: "qr-features-20260918-winsorize-before-zscore",
    module: "features",
    title: "Winsorizing before z-scoring, not after",
    difficulty: "warmup",
    question: `You're building a cross-sectional feature: rank each stock's earnings yield, then z-score it within the day's universe. One stock has a data error making its earnings yield 50x everyone else's. Where in the pipeline should you handle that, and what goes wrong if you z-score first and clip second?`,
    thinking: `Think about what a z-score computation actually consumes: the cross-sectional mean and standard deviation of that day's values -- the very outlier you want to neutralize is one of the ingredients used to compute the yardstick that's supposed to neutralize it. If you z-score first, the 50x value massively inflates the standard deviation for that day, which compresses every OTHER stock's z-score toward zero -- so one bad data point doesn't just corrupt its own row, it quietly mutes the whole day's cross-section. Clipping after the fact only bounds the damaged outlier's own value; it does nothing to undo the damage already done to everyone else's z-scores, because the mean and std used in the division are already computed and baked in. Winsorizing (clipping extreme percentiles) BEFORE computing the mean and standard deviation removes the outlier's influence on the yardstick itself, not just on its own displayed value.`,
    answer: `Winsorize first, then z-score. If you z-score before clipping, the outlier has already inflated that day's cross-sectional standard deviation, which compresses every other stock's z-score toward zero -- one bad row mutes the whole day's signal, not just itself. Winsorizing (clipping to, say, the 1st/99th percentile) before computing the mean and standard deviation removes the outlier's influence on those statistics, so the rest of the cross-section keeps its true spread.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["A", "B", "C", "D", "E"],
    "earnings_yield": [0.04, 0.05, 0.03, 0.045, 2.5],   # E is a data error
})

# WRONG order: z-score first, the 2.5 outlier inflates std for everyone
mean, std = df["earnings_yield"].mean(), df["earnings_yield"].std()
z_wrong = (df["earnings_yield"] - mean) / std
# A-D's z-scores all get compressed toward zero by E's inflated std

# RIGHT order: winsorize (clip to percentile bounds) BEFORE computing mean/std
lo, hi = df["earnings_yield"].quantile([0.01, 0.99])
winsorized = df["earnings_yield"].clip(lo, hi)
mean_w, std_w = winsorized.mean(), winsorized.std()
z_right = (winsorized - mean_w) / std_w
# A-D now get the spread they actually have; E is capped, not deleted`,
    trap: `Believing clip() applied after z-scoring "fixes" the problem because the final displayed z-score for the outlier looks bounded. The number you see for the bad row is bounded, but the mean and std used to compute every OTHER row's z-score were already computed from the contaminated data -- the damage to the rest of the cross-section is invisible and permanent for that day.`,
    followUp: `Should the winsorization percentile bounds be fixed (e.g. always 1st/99th) or computed adaptively per day based on the day's own distribution shape? What breaks with a fixed bound on a day with a genuinely fat-tailed cross-section, like an earnings season Monday?`,
  },
  {
    id: "qr-features-20260919-sign-orientation",
    module: "features",
    title: "Sign orientation before combining value and quality signals",
    difficulty: "warmup",
    question: `You're combining five value and quality signals into one composite score: earnings yield, book-to-price, and two profitability ratios are "higher is better," but a leverage ratio (debt-to-equity) is "lower is better." You average their z-scores directly and the composite performs worse than earnings yield alone. What's the likely bug?`,
    thinking: `Before combining anything, ask whether every input signal actually points the same direction -- "high z-score means good" needs to be true for every column you're about to average, or the average is meaningless. Debt-to-equity is naturally oriented so that a high value means MORE leverage, typically a negative for quality, the opposite direction from the other four signals where high means good. Averaging z-scores without flipping sign on that one column doesn't just weaken it, it actively fights the other four: stocks with genuinely high quality but coincidentally low leverage get penalized instead of rewarded, and the standalone earnings-yield signal, unpolluted by a backwards sign, ends up looking better purely by comparison. The fix is trivial once you catch it: multiply the misoriented column's z-score by -1 before combining, and make sign-orientation an explicit, checked step in the pipeline rather than an assumption.`,
    answer: `Almost certainly a sign-orientation bug: debt-to-equity's raw z-score has high values meaning MORE leverage, the opposite polarity from the other four "higher is better" signals, so averaging it in unflipped actively cancels good signal from the others rather than adding to it. Fix by flipping the sign (multiply by -1) on every signal where a high raw value means bad, before combining, and treat "which direction is good" as an explicit, checked property of each feature in the pipeline.`,
    python: `import pandas as pd

signals = pd.DataFrame({
    "ticker": ["A", "B", "C", "D"],
    "earn_yield_z":    [1.2, -0.5, 0.8, -1.0],   # higher = better, already oriented
    "book_to_price_z": [0.9, -0.3, 1.1, -0.8],   # higher = better
    "profit1_z":       [0.5, 0.1, -0.2, -0.6],   # higher = better
    "profit2_z":       [0.7, -0.1, 0.3, -0.4],   # higher = better
    "debt_to_equity_z":[1.5, -1.2, 0.9, -0.7],   # HIGH = MORE leverage = worse
})

# declare orientation explicitly per column, right next to the data --
# don't rely on remembering which raw signals are "inverted" by convention
ORIENTATION = {
    "earn_yield_z": 1, "book_to_price_z": 1,
    "profit1_z": 1, "profit2_z": 1,
    "debt_to_equity_z": -1,   # flip: lower leverage should score higher
}

cols = list(ORIENTATION)
oriented = signals[cols].mul(pd.Series(ORIENTATION))

signals["composite"] = oriented.mean(axis=1)`,
    trap: `Trusting that a signal's raw column name tells you its orientation and skipping an explicit check. Vendor fields for "quality" or "leverage" scores are inconsistently oriented across providers -- some publish debt-to-equity, others publish equity-to-debt or an inverted leverage score -- so the same bug reappears every time you onboard a new data source unless orientation is verified, not assumed.`,
  },
  {
    id: "qr-features-20260920-signal-orthogonalization",
    module: "features",
    title: "Orthogonalizing a new signal against an existing one via regression residuals",
    difficulty: "hard",
    question: `Your firm already trades a value signal. You've built a new signal that backtests with a strong IC, but a scatter plot shows it's highly correlated with value cross-sectionally. How do you find out how much of the new signal's predictive power is genuinely incremental, and how do you construct a version of it that's safe to combine with the existing value book?`,
    thinking: `Recognize the question isn't "is the new signal good," it's "is the new signal good AFTER you already have value" -- correlated signals double up on the same bet rather than diversifying it, so the combined book's risk goes up faster than its expected return. The clean test: cross-sectionally regress the new signal on the value signal each date and keep the residual -- by construction the residual is uncorrelated with value on that date, so its IC against forward returns tells you the incremental information, stripped of what value already explains. If the residual's IC collapses toward zero, the new signal is largely a relabeled value signal; if it survives, you've found something genuinely orthogonal, and the residual itself, not the raw signal, is the version safe to combine, since trading the raw signal would silently double the book's value tilt rather than diversifying it.`,
    answer: `Regress the new signal cross-sectionally on the existing value signal each date and keep the residual -- by construction it's uncorrelated with value. Compute the residual's IC against forward returns: if it's near zero, the new signal is mostly redundant with value; if it holds up, that residual, not the raw signal, is the piece worth combining, since using the raw signal would silently double up the book's value exposure instead of diversifying it.`,
    python: `import pandas as pd
import numpy as np

# panel indexed by (date, ticker): raw new signal + existing value signal
panel = panel.dropna(subset=["new_signal", "value_signal", "fwd_ret"])

def residualize(group: pd.DataFrame) -> pd.Series:
    # cross-sectional OLS of new_signal on value_signal, one date at a
    # time -- the residual is, by construction, orthogonal to value
    x = group["value_signal"].to_numpy()
    y = group["new_signal"].to_numpy()
    beta = np.cov(x, y)[0, 1] / np.var(x)          # slope, demeaned form
    resid = (y - y.mean()) - beta * (x - x.mean())
    return pd.Series(resid, index=group.index)

panel["new_signal_orth"] = panel.groupby("date", group_keys=False).apply(residualize)

# compare raw vs orthogonalized IC to see how much survives after
# stripping out what value already explains
raw_ic = panel.groupby("date").apply(lambda g: g["new_signal"].corr(g["fwd_ret"], method="spearman"))
orth_ic = panel.groupby("date").apply(lambda g: g["new_signal_orth"].corr(g["fwd_ret"], method="spearman"))
print("raw IC:", raw_ic.mean().round(4), " orthogonalized IC:", orth_ic.mean().round(4))`,
    trap: `Judging the new signal's worth from its raw IC alone. A signal can post a great standalone IC purely by being a noisier copy of value -- it adds no diversification and just scales up an existing bet, which only shows up once you look at the residual's IC, not the raw one.`,
    followUp: `The residual IC survives at about half the raw IC. Is that enough to justify trading it as a separate sleeve, given it'll add transaction costs and complexity on top of the existing value book? What else would you want to know before deciding?`,
  },
  {
    id: "qr-features-20260921-asymmetric-winsorize-skewed-signal",
    module: "features",
    title: "Asymmetric winsorization for a bounded, right-skewed signal like short-interest ratio",
    difficulty: "core",
    question: `Short-interest ratio (days-to-cover) is naturally skewed: it's bounded at zero on the low side but can spike to 20+ on a heavily shorted, illiquid name. Your usual symmetric winsorization (clip at the 1st and 99th percentile on both sides) barely touches the low side, since there's nowhere for it to go, but it clips off exactly the extreme high readings that are often the most informative part of the signal -- a name everyone's crowding to short. How do you winsorize this without discarding the signal you actually care about?`,
    thinking: `The default of clipping both tails symmetrically implicitly assumes the interesting information and the noise are distributed the same way on both sides, which is only true for roughly symmetric features. For a bounded-below, heavy-right-tail feature, most of the noise you're actually worried about (a data error, a temporary settlement-driven spike) and most of the SIGNAL you want to keep (genuine crowded shorts) both live in the same upper tail, so a blunt symmetric clip either destroys real signal or, at a looser threshold, lets errors through. The fix is to treat each tail on its own terms: winsorize asymmetrically with a tighter threshold on the side that's mostly noise and a looser one (or a different method, like a log or rank transform instead of a hard clip) on the side that's mostly signal, or transform the feature (log1p) first so its distribution is closer to symmetric before applying one shared threshold.`,
    answer: `Don't force one symmetric threshold onto an asymmetric distribution -- winsorize each tail separately with its own percentile, tighter on the side that's mostly noise and looser on the side carrying real signal, or transform first (log1p on a non-negative, right-skewed feature) so a single shared threshold is applied to something closer to symmetric. The goal is keeping the extreme-but-real crowded-short readings while still catching genuine data errors.`,
    python: `import pandas as pd
import numpy as np

days_to_cover = pd.Series([0.1, 0.5, 1.2, 2.0, 3.5, 8.0, 22.0, 45.0])  # last one likely a data error

# symmetric clip barely touches the bounded-below low side, and
# clips off BOTH the genuine crowded-short signal and the real error
# at the same threshold -- can't tell them apart
lo, hi = days_to_cover.quantile([0.01, 0.99])
symmetric = days_to_cover.clip(lo, hi)

# asymmetric: looser cap on the high side (keep more of the signal-rich
# tail), tighter cap sourced from a robust MAD-based bound so a lone
# 45.0 outlier gets caught without also clipping the real 22.0 reading
median = days_to_cover.median()
mad = (days_to_cover - median).abs().median()
robust_hi = median + 8 * 1.4826 * mad   # 1.4826 scales MAD to be std-comparable
asymmetric = days_to_cover.clip(lower=0, upper=robust_hi)
print(symmetric.tolist())
print(asymmetric.tolist())`,
    trap: `Applying one shared symmetric threshold and assuming it treats both tails fairly. For a bounded, right-skewed feature it systematically under-clips the informative tail relative to how much noise actually lives there, or over-clips it relative to how much signal you're discarding -- the two tails aren't the same distribution and don't deserve the same rule.`,
    followUp: `You log1p-transform days-to-cover before z-scoring it. Does that change how you should communicate the feature's exposures to a portfolio manager who thinks in raw days-to-cover, not log-days-to-cover?`,
  },
  {
    id: "qr-features-20260923-feature-forward-return-corr-no-lookahead",
    module: "features",
    title: "Correlating a feature with the forward return without leaking the future into the feature",
    difficulty: "core",
    question: `You want a quick sanity check of a new feature's predictive power before running a full backtest: correlate today's feature value with tomorrow's return, per date, across the cross-section. Where exactly does lookahead most commonly sneak into this seemingly simple check?`,
    thinking: `The correlation itself -- feature at t against return from t to t+1 -- is the right relationship in principle, so the leak is almost never in the correlation call itself; it's in how the feature at t was BUILT. If the feature is a rolling z-score, rank, or any cross-sectionally standardized quantity, ask what information that standardization used. A rolling window that includes today's own bar is fine only if today's bar's raw inputs (price, volume) were actually known as of the timestamp you're calling "t" -- but a common mistake is z-scoring using a window's mean and std computed OVER a period that extends past t, or cross-sectionally standardizing using a universe membership list that wasn't finalized until later. Also check the return: "return from t to t+1" must be computed from a price truly observable at t (the close) to a price at t+1, not accidentally using a return that already overlaps the feature's own window. The fix is always the same discipline as backtest lagging: freeze what's knowable at t, then look strictly forward for the label.`,
    answer: `The correlation formula itself is fine; the leak hides in how the feature was constructed. Check that any rolling or cross-sectional standardization used only data available as of t -- not a centered window, not a universe list finalized later than t -- and that the forward return is computed from t's own closing price to t+1's, with no overlap into the feature's lookback window. Treat feature construction with the same point-in-time discipline as a live backtest, then the naive correlation check is trustworthy.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=6, freq="D")
prices = pd.DataFrame({
    "AAPL": [100, 101, 99, 102, 103, 101],
    "MSFT": [200, 202, 198, 201, 205, 204],
}, index=dates)

# feature at t: a rolling z-score using ONLY data up to and including t
roll_mean = prices.rolling(3, min_periods=3).mean()
roll_std = prices.rolling(3, min_periods=3).std()
feature = (prices - roll_mean) / roll_std   # no center=True -- would peek forward

# forward return: strictly t -> t+1, using t's own close as the base
fwd_return = prices.pct_change().shift(-1)

# align and stack for a per-date cross-sectional correlation check
feat_stack = feature.stack()
fwd_stack = fwd_return.stack()
combined = pd.concat([feat_stack, fwd_stack], axis=1, keys=["feature", "fwd_return"]).dropna()
ic = combined.groupby(level=0).apply(lambda g: g["feature"].corr(g["fwd_return"]))
print(ic)`,
    trap: `Using rolling(window, center=True) anywhere in the feature pipeline "because it looked smoother in a plot," then running this exact correlation check downstream. The centered window bakes future prices into today's feature value, so the sanity check reports a real-looking, tradeable-looking IC that a live system can never actually achieve.`,
    followUp: `The IC looks strong in this check but the feature's own rolling window uses min_periods=3, so the first two dates in the panel produce NaN. When you later run a full backtest starting from date one, does silently dropping those NaN rows understate or overstate the strategy's real-world Sharpe?`,
  },
  {
    id: "qr-features-20260924-ewm-correlation-interaction-feature",
    module: "features",
    title: "EWM correlation between two features for a time-varying interaction",
    difficulty: "hard",
    question: `You've built two independent alpha signals -- a fast reversal signal and a slow value signal -- and want an interaction feature that captures "value works especially well when reversal is also positive." You compute interaction = reversal_z * value_z, but backtests show the interaction feature's own volatility swings wildly across regimes even though both inputs are already cross-sectionally z-scored each day. What's causing that and how do you fix it?`,
    thinking: `Z-scoring each input controls its OWN cross-sectional dispersion on a given day, but says nothing about the joint relationship between the two -- the product of two z-scores has a variance that depends on how correlated the two signals are that day, and that correlation itself moves across regimes. So even though each input is well-behaved, the product's scale drifts with a third, unobserved quantity: the time-varying correlation between them. Rather than accept that drift, track it directly with an exponentially-weighted rolling correlation between the two signals, which gives a slow-moving read on the regime itself -- useful both as a diagnostic for whether the interaction hypothesis is holding right now, and as a normalizer to rescale the raw product so the interaction feature's own volatility stays roughly stable across regimes.`,
    answer: `Z-scoring each input controls its own daily dispersion, not the joint relationship between the two -- the product's variance depends on their correlation, which itself drifts across regimes. Track that drift explicitly with an EWM correlation between the two signals; use it as a regime diagnostic, and optionally to rescale the raw product so the interaction feature's own volatility stays roughly stable instead of ballooning whenever the two signals happen to co-move more than usual.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2024-01-01", periods=6, freq="B")
reversal_z = pd.Series([0.5, -0.3, 1.2, -1.8, 0.9, -0.4], index=dates)
value_z = pd.Series([0.4, -0.1, 1.5, -1.2, 1.1, 0.2], index=dates)

# raw interaction -- its scale silently depends on how correlated the
# two inputs are on any given day, not just their individual z-scores
raw_interaction = reversal_z * value_z

# EWM correlation tracks that co-movement directly as a slow, smoothed
# regime signal, with a halflife much longer than either input's own
rolling_corr = reversal_z.ewm(halflife=10).corr(value_z)

# approximate the product's own time-varying std from the correlation
# (Var[XY] ~ 1 + corr^2 for unit-variance X, Y) and rescale by it
scale_est = np.sqrt(1 + rolling_corr.clip(-1, 1) ** 2)
stable_interaction = raw_interaction / scale_est

print(pd.DataFrame({"raw": raw_interaction, "corr": rolling_corr, "stable": stable_interaction}))`,
    trap: `Assuming that because both inputs are individually z-scored, their product is automatically well-scaled too. Z-scoring is a per-series operation; it has no way to account for the covariance between series, which is exactly what drives an interaction feature's variance.`,
    followUp: `The EWM correlation is noisy early on with limited history. Would computing it cross-sectionally, as the correlation across the universe on each date, rather than time-series on one asset's own history, give a more stable regime read -- and what does that change about what the number actually means?`,
  },
  {
    id: "qr-features-20260925-robust-neutralization-leverage",
    module: "features",
    title: "A single outlier in the neutralization control variable corrupts the whole slope",
    difficulty: "core",
    question: `You neutralize your signal against log market cap using the closed-form single-regressor OLS slope from earlier in this module. On one date, a data error makes one stock's market cap look 100x too large. What does that do to that day's neutralization, and what's a cheap fix that doesn't require rebuilding the whole thing as a robust regression?`,
    thinking: `Locate where OLS actually gets its information: the slope is driven by the covariance of x and y, and points far from the mean of x carry disproportionate LEVERAGE regardless of their y-value -- a classic outlier-in-x problem, distinct from an outlier in the signal itself. A market cap 100x too large sits enormously far from that date's mean log-cap, so it dominates the sum that defines the slope. The damage isn't confined to that one stock's own residual: because the slope is a single number shared across the ENTIRE cross-section on that date, one bad market-cap value corrupts every other stock's neutralized signal too, not just the outlier's. The full fix is a genuinely robust regression -- Huber loss or iteratively reweighted least squares -- that down-weights high-leverage or high-residual points automatically. But there's a much cheaper move that reuses the existing machinery: winsorize the REGRESSOR (market cap) per date before running the same closed-form neutralization, exactly the same discipline already applied to signals, just extended to the control variable.`,
    answer: `A market-cap value 100x too large is a high-leverage point in x, so it doesn't just mis-neutralize itself -- it drags the OLS slope for the ENTIRE date's cross-section, corrupting every other stock's residual too. A full fix is robust regression (Huber or IRLS), but the cheap fix needs no new machinery: winsorize the regressor (market cap) per date before running the existing closed-form neutralization, applying the same winsorize-before-you-trust-a-moment discipline already used on signals to the control variable as well.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": ["d1"] * 6,
    "ticker": ["A", "B", "C", "D", "E", "F"],
    "log_cap": [8.0, 8.5, 9.0, 9.2, 8.8, 17.0],   # F is a 100x data error in RAW cap
    "sig": [0.5, -0.3, 0.2, 0.1, -0.1, 0.05],      # F's signal itself is unremarkable
})

def closed_form_slope(x: pd.Series, y: pd.Series) -> float:
    xm, ym = x - x.mean(), y - y.mean()
    return (xm * ym).sum() / (xm * xm).sum()

# WRONG: raw log_cap includes the leverage point untouched
slope_bad = closed_form_slope(df["log_cap"], df["sig"])

# RIGHT: winsorize the REGRESSOR per date before the same closed-form OLS --
# note this caps x, not y -- the leverage problem lives in x
lo, hi = df["log_cap"].quantile([0.05, 0.95])
log_cap_w = df["log_cap"].clip(lo, hi)
slope_ok = closed_form_slope(log_cap_w, df["sig"])

print(round(slope_bad, 4), round(slope_ok, 4))
# the bad slope is pulled far off by one point; the winsorized slope is
# stable and close to what the other five names alone would produce`,
    trap: `Winsorizing only the SIGNAL (the y variable) and assuming the neutralization is now safe, while leaving the regressor (market cap, beta, or whatever x is) untouched. The leverage problem lives entirely in x -- cleaning y does nothing to fix a slope that one extreme x-value is dragging around.`,
    followUp: `Instead of one bad day, suppose market cap is genuinely heavy-tailed on every date, with no data errors at all -- just real mega-caps far out in the tail. Does daily regressor winsorization then become a standing part of the neutralization pipeline rather than an outlier patch, and what does that cost you for the mega-caps themselves?`,
  },
  {
    id: "qr-features-20260926-expanding-vs-rolling",
    module: "features",
    title: "expanding() vs rolling(): a strictly no-lookahead growing baseline",
    difficulty: "warmup",
    question: `You're building a z-score feature and need a mean and std to standardize against. A teammate suggests expanding().mean() and expanding().std() instead of a rolling(60)-day window, arguing it sidesteps having to pick an arbitrary lookback and can never look ahead by construction. Do you agree, and what's the tradeoff?`,
    thinking: `Get the mechanics straight first: expanding() computes a statistic over every row from the very start of the series through the current row, so the window only ever grows -- by definition it can never include a future observation, which is a genuinely appealing no-lookahead guarantee, and it does dodge the "which lookback length" hyperparameter entirely. But ask what that growing denominator does to responsiveness. Once you have years of history, one more day barely moves an average built from thousands of prior days -- so the baseline becomes extremely sluggish exactly when a real regime shift happens, understating how different "now" is from the stale, heavily-diluted historical average. A rolling(60) window forces you to choose a lookback (a real hyperparameter, tunable and overfittable), but stays comparably responsive throughout the series' life instead of slowing down as history accumulates. Early in a series expanding() is also just noisy -- few observations, no way around min_periods -- while a fixed rolling window is at least consistently sized once past its own warm-up.`,
    answer: `Only partly. expanding() is genuinely lookahead-safe and needs no lookback hyperparameter, but its baseline gets progressively slower to react as history accumulates -- a mean built from five years of data barely moves in one more day, so it badly lags a real regime shift instead of adapting to it. rolling(60) forces an explicit, tunable lookback choice, but stays comparably responsive across the whole series rather than becoming stickier over time. Pick expanding() for a genuinely regime-agnostic long-run reference; pick rolling (or an EWM halflife) when the feature needs to track a changing world.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
# five years of one regime, then a real shift in the last 60 days
ret = pd.Series(np.concatenate([
    rng.normal(0, 0.01, 1200),
    rng.normal(0.02, 0.01, 60),   # a persistent level shift -- new regime
]))

expanding_z = (ret - ret.expanding(min_periods=20).mean()) / ret.expanding(min_periods=20).std()
rolling_z = (ret - ret.rolling(60, min_periods=20).mean()) / ret.rolling(60, min_periods=20).std()

print(expanding_z.tail(5).round(2).tolist())
print(rolling_z.tail(5).round(2).tolist())
# expanding_z stays muted -- 1200 days of history dilute the shift almost away
# rolling_z reacts fully -- the 60-day window is dominated by the new regime`,
    trap: `Treating an expanding-window z-score as "safely stationary" just because it can never look ahead. On a persistently trending or regime-shifted series, the expanding baseline lags so far behind that the z-score can stay extreme for months after the shift is old news -- looking like a strong, persistent signal when it is really an artifact of a baseline too slow to catch up, not evidence the feature has genuine predictive content.`,
    followUp: `How does an EWM with a chosen halflife compare to both of these -- does it recover the no-lookahead guarantee of expanding() while keeping rolling's responsiveness, or does it just trade one hyperparameter (window length) for another (halflife)?`,
  },
  {
    id: "qr-features-20260927-winsorize-with-training-percentiles",
    module: "features",
    title: "Winsorizing at inference time with training-set percentiles, not the live batch's own",
    difficulty: "hard",
    question: `Your feature pipeline winsorizes a raw signal at its 1st and 99th percentile before feeding it to the model. In production you compute those percentiles fresh, on each day's live cross-section, exactly like you did in training. Why is that subtly wrong, and what should change?`,
    thinking: `Ask what winsorizing at the 1st/99th percentile is actually promising the model: that values beyond those cutoffs are extreme relative to a STABLE reference distribution, so the model never has to learn how to handle points it essentially never saw in training. Recomputing the percentiles fresh every day breaks that promise in a specific way -- the clipping THRESHOLDS themselves become a function of whatever happens to be in today's cross-section. On a day with an unusually fat-tailed distribution (an earnings-season pile of large moves), today's 99th percentile is a much bigger number than the 99th percentile the model was trained against, so a genuinely extreme value that would have been clipped in training now slides through untouched -- the model receives an input on a scale it has never seen calibrated to, even though the feature ostensibly went through the exact same "winsorize at 1/99" step. The fix is to freeze the winsorization thresholds learned on the training distribution and apply those fixed numbers at inference, the same way you would freeze a scaler's mean and std rather than recomputing them on every new batch -- winsorization is a fit-then-transform step, not a stateless one.`,
    answer: `Recomputing percentiles on each day's live batch makes the clipping threshold itself drift with whatever that day's distribution looks like, so an unusually fat-tailed day lets values through that would have been clipped during training -- the model sees inputs on a scale it was never calibrated against, defeating the purpose of winsorizing at all. Fix it like any other fit-then-transform step: compute the 1st/99th percentile cutoffs once on the training distribution, freeze them, and apply those fixed numbers (not freshly recomputed ones) to every future day's live batch, refreshing only on a deliberate retraining schedule.`,
    python: `import numpy as np
import pandas as pd

# TRAINING: fit the clipping thresholds once and persist them --
# this is a parameter of the pipeline, not a stateless recompute.
train_sig = train_df['raw_signal']
lo, hi = train_sig.quantile([0.01, 0.99])
# Save lo, hi alongside the model artifact -- they are as much a
# trained parameter as a regression coefficient would be.

def winsorize_with_fixed_bounds(sig, lo, hi):
    return sig.clip(lower=lo, upper=hi)

# INFERENCE: apply the SAME frozen bounds to every live batch,
# never recomputed from that day's own cross-section.
live_sig = live_df['raw_signal']
live_clipped = winsorize_with_fixed_bounds(live_sig, lo, hi)

# WRONG (the bug in the question): recomputing per-day thresholds
# lets the clip level itself drift with the day's distribution.
wrong_live_clipped = live_sig.clip(
    lower=live_sig.quantile(0.01),
    upper=live_sig.quantile(0.99),
)
# On an unusually fat-tailed live day, wrong_live_clipped keeps
# values the trained model never learned to handle -- the feature
# is "winsorized" in name only.

# Monitor drift explicitly instead of silently re-fitting:
pct_clipped_today = ((live_sig <= lo) | (live_sig >= hi)).mean()
# a rising clip rate over time is a genuine feature-drift signal,
# not something to paper over by re-deriving fresh bounds daily`,
    trap: `Treating this the same as cross-sectional z-scoring, where recomputing the mean and std PER DATE is correct and expected (each date's cross-section is its own reference group by design). Winsorization bounds meant to reflect "how extreme is extreme, per the model's training experience" are a different kind of parameter -- they belong to the model artifact's fit, not to each day's cross-section, and conflating the two patterns is the source of this bug.`,
    followUp: `Six months after launch, the live clip rate has crept from 2% to 11% of the cross-section. Is that primarily a signal-quality problem or a feature-drift problem, and what's your first diagnostic? (Feature drift, most likely -- check whether the raw signal's underlying distribution has shifted (universe composition change, a data vendor's methodology update) before concluding anything about the model itself; the frozen bounds are doing their job by flagging the drift rather than hiding it.)`,
  },
  {
    id: "qr-features-20260928-nan-vs-sentinel-vs-median-fill",
    module: "features",
    title: "Undefined ratio features: NaN, a sentinel, or sector-median fill?",
    difficulty: "core",
    question: `You're building a value factor from trailing P/E = price / earnings. About 15% of your universe has negative trailing earnings, making P/E either negative or nonsensical as a "cheapness" signal. Do you leave those as NaN, set them to some large sentinel value, or fill with the sector median P/E? Walk through the tradeoffs.`,
    thinking: `A negative denominator doesn't just add noise to the ratio, it flips what the number even means -- a mildly negative P/E (small loss) and a very negative P/E (huge loss) can land close together or even reversed, so the raw ratio actively misleads if used as-is, it isn't just "missing." NaN is the honest choice, but it only works if the downstream ranking or z-scoring pipeline is deliberate about how it treats missing values, since silently dropping those rows in a regression or rank correlates with a real economic state -- unprofitable, often small or distressed names -- vanishing from your signal without anyone deciding that on purpose. A sentinel (ranking negative-earnings names as most expensive) encodes a real view and is defensible only as an explicit, documented choice. Sector-median fill is usually the wrong move for a value factor specifically, because it erases the very information -- this company is posting losses -- that made the ratio undefined in the first place.`,
    answer: `NaN is the most honest choice if your ranking/z-scoring pipeline is deliberate about how it treats missing values, because a negative-earnings name is a real, distinct economic state, not a data gap -- sector-median fill would erase that distinction. A sentinel (rank as most expensive) is defensible only as an explicit, documented factor-construction choice, never a way to dodge writing NaN-aware code. Never silently median-fill a ratio whose undefined-ness is itself information.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": ["A", "B", "C", "D"],
    "sector": ["tech", "tech", "fin", "fin"],
    "price": [50, 80, 30, 45],
    "earnings": [5, -2, 3, -1],   # B and D are unprofitable
})

df["pe"] = df["price"] / df["earnings"]
# B: 80/-2 = -40 (posting a loss, not a "cheapness" number at all)
# D: 45/-1 = -45 (similar-looking ratio, very different loss magnitude)

# option 1: mark undefined explicitly -- separate the "why" from the "what"
df["pe_signal"] = np.where(df["earnings"] > 0, df["pe"], np.nan)
df["is_unprofitable"] = df["earnings"] <= 0   # keep the state as its OWN feature

# rank cross-sectionally, deciding on purpose where NaN lands
df["value_rank"] = df["pe_signal"].rank(pct=True, na_option="bottom")
# na_option="bottom" is a DELIBERATE choice: treat unprofitable as "not cheap"
# -- a documented factor-construction decision, not a default left unexamined`,
    trap: `Filling negative-P/E rows with the sector median "so the pipeline doesn't crash on NaN." That silently tells the model a lossmaking company is priced like an average, profitable peer -- destroying exactly the information a value factor most needs to be honest about.`,
    followUp: `You switch from P/E to earnings yield (earnings/price) instead. Does that ordering change eliminate the negative-denominator problem, or just relocate it?`,
  },
  {
    id: "qr-features-20260929-multivariate-residualization",
    module: "features",
    title: "Residualizing a feature against multiple risk factors in one multivariate regression instead of sequential orthogonalization",
    difficulty: "hard",
    question: `Your value signal is correlated with both sector and size, so you want it clean of both before it goes into the model. A teammate suggests orthogonalizing against sector first, then taking that residual and orthogonalizing against size in a second pass. Why can this two-step sequential approach give a different, and generally worse, answer than a single multivariate regression against both controls at once?`,
    thinking: `Sequential orthogonalization only removes what's explained by sector in step one, and then, in step two, removes what's explained by size out of what's left -- but if sector and size are themselves correlated (small-caps cluster in certain sectors), step two's size regression is contaminated by whatever sector-related variance survived step one, and the order you pick (sector-then-size vs size-then-sector) changes the answer. A single multivariate regression -- value ~ sector_dummies + size, solved jointly -- partials out each control's effect controlling for the other simultaneously, which is exactly what "residualize against both" should mean and is invariant to any ordering. The two-step version is really only safe when the controls are close to orthogonal to each other; the moment they're correlated, sequential residualization silently double-counts or under-corrects depending on which control went first.`,
    answer: `Sequential orthogonalization removes each control's effect one at a time, so when the controls are themselves correlated the order changes the result and typically leaves some cross-contamination behind. A single multivariate regression of the signal on all controls simultaneously partials out each control's effect while holding the others fixed, giving one order-independent residual -- the theoretically correct generalization of "orthogonalize against X."`,
    python: `import numpy as np
import pandas as pd

n = 2000
rng = np.random.default_rng(0)

size = rng.normal(size=n)
# sector dummy correlated with size -- small-caps cluster in certain sectors
sector = pd.get_dummies(
    pd.cut(size + rng.normal(scale=0.5, size=n), bins=3, labels=["A", "B", "C"]),
    drop_first=True,
).astype(float)
value_signal = 0.6 * size - 0.3 * sector["B"] + rng.normal(scale=1.0, size=n)

X = pd.concat([sector, pd.Series(size, name="size")], axis=1)
X.insert(0, "const", 1.0)

# single joint regression: partials out sector AND size together
beta = np.linalg.lstsq(X.values, value_signal, rcond=None)[0]
residual_joint = value_signal - X.values @ beta

# sequential version, for comparison -- residualize vs sector, THEN
# residualize that residual vs size, order chosen arbitrarily
Xs = pd.concat([pd.Series(1.0, index=X.index, name="const"), sector], axis=1)
beta1 = np.linalg.lstsq(Xs.values, value_signal, rcond=None)[0]
resid_step1 = value_signal - Xs.values @ beta1

Xsize = np.column_stack([np.ones(n), size])
beta2 = np.linalg.lstsq(Xsize, resid_step1, rcond=None)[0]
residual_sequential = resid_step1 - Xsize @ beta2

# the two residuals differ whenever sector and size are correlated --
# residual_joint is the order-independent, theoretically correct one`,
    trap: `Assuming orthogonalizing against A then B is the same as controlling for A and B jointly -- true only when A and B are themselves uncorrelated. With correlated controls (common: size and sector), the sequential result depends on which control goes first and leaves residual contamination the joint regression wouldn't.`,
    followUp: `What if one of your controls is itself derived from a noisy estimate (e.g. an estimated beta rather than a clean sector dummy)? Does the multivariate regression still fully remove its effect? (No -- a noisily measured control suffers attenuation bias in the regression, so some of its true effect leaks into the residual regardless of joint vs sequential.)`,
  },
  {
    id: "qr-features-20260930-target-encoding-leakage",
    module: "features",
    title: "Mean target encoding leaks a row's own label into its encoded feature unless computed leave-one-out",
    difficulty: "hard",
    question: `You're encoding a high-cardinality "originating desk" categorical feature by replacing each desk with the mean of your training label within that desk: df.groupby("desk")["label"].transform("mean"). A teammate flags that this feature is suspiciously predictive in training but far weaker out of sample. What's wrong with the encoding, and how do you fix it?`,
    thinking: `transform("mean") computes each group's mean INCLUDING the current row's own label, so every row's encoded feature is contaminated with a little piece of the very target it's supposed to predict -- a direct, if diluted, form of label leakage. The contamination is worst for small groups (a desk with 3 rows has each row's own label contributing a full third of its own encoded feature) and nearly negligible for huge groups, so the leakage severity varies silently across the population in a way that's easy to miss in an aggregate metric. The standard fix is leave-one-out target encoding: compute each row's encoded value from the group's mean EXCLUDING that row, so the feature never sees its own label -- and even then, apply the encoding using ONLY training-fold statistics at inference time, never recomputing group means that include validation or live rows.`,
    answer: `groupby().transform("mean") folds each row's own label into the group mean used to encode that same row -- direct target leakage, worse for small groups where one row is a large share of its own group's average. Fix with leave-one-out encoding: for each row, use (group sum minus that row's own label) divided by (group count minus one). Compute the encoding map from training data only, and apply it unchanged to validation and live data -- never let a validation or live row's label participate in the mean it's encoded with.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "desk": ["A", "A", "A", "B", "B", "C"],
    "label": [1, 0, 1, 0, 0, 1],
})

# LEAKY: each row's own label is baked into its own encoded value
leaky_encoding = df.groupby("desk")["label"].transform("mean")
# desk C has only 1 row -- its "encoding" IS its own label, verbatim

# leave-one-out: exclude the row's own label from its group's mean
group_sum = df.groupby("desk")["label"].transform("sum")
group_count = df.groupby("desk")["label"].transform("count")
loo_encoding = (group_sum - df["label"]) / (group_count - 1)
# desk C's single row now has an undefined (NaN) LOO encoding --
# correctly so, since there's no OTHER row in that group to encode from

global_mean = df["label"].mean()
loo_encoding = loo_encoding.fillna(global_mean)

# at inference time: freeze the TRAINING group means (full-sample,
# not leave-one-out -- LOO is only needed to encode the training rows
# themselves) and map validation/live desks through that frozen table,
# never recomputing means that include validation or live labels
train_map = df.groupby("desk")["label"].mean()`,
    trap: `Applying transform("mean") once on the full dataset before splitting into train/validation. Even leave-one-out doesn't fully save you here -- a desk's mean still needs to be computed from TRAINING rows only and then looked up (not recomputed) for validation rows, or validation labels leak into the encoding map itself.`,
    followUp: `A brand-new desk appears in the live feed that never existed in training. What does your encoding table return for it, and is that the right fallback? (An unmapped lookup returns NaN unless you explicitly default to the global training-label mean for unseen categories -- deciding that fallback in advance, rather than discovering a NaN feature in production, is part of the encoding's actual specification.)`,
  },
  {
    id: "qr-features-20261001-rank-vs-zscore-fat-tails",
    module: "features",
    title: "Cross-sectional rank vs z-score normalization: robustness to fat-tailed outliers",
    difficulty: "core",
    question: `You normalize a raw feature cross-sectionally each day two different ways: a z-score ((x - mean) / std) and a percentile rank scaled to [-1, 1]. On a day with one extreme outlier (a data error ten standard deviations out), the two normalized versions of the feature look very different for every OTHER name in the universe, not just the outlier. Why, and which one would you trust more by default?`,
    thinking: `A z-score's mean and standard deviation are both computed from every observation, including the extreme one, so a single ten-sigma outlier drags the mean and inflates the standard deviation for the WHOLE cross-section -- every other name's z-score shrinks toward zero that day, even though nothing about those other names changed. That's the classic lack of robustness in moment-based statistics: one bad point corrupts the normalization of every good point. A rank-based transform only cares about ORDER -- the outlier just becomes whichever name has the single highest or lowest raw value, occupying one rank slot, and every other name's rank relative to its neighbors is completely unaffected by how extreme that one value is. The tradeoff is information: rank throws away the magnitude of genuine, non-outlier differences (a name 2% better than its neighbor gets the same rank-gap as one 20% better), so z-score is more informative when the data is actually clean, and rank is the safer default whenever the feature is prone to fat tails, data errors, or you can't fully trust the cleaning upstream of it.`,
    answer: `Z-score normalization uses the mean and standard deviation of the whole cross-section, so a single extreme outlier distorts both statistics and shrinks every other name's z-score toward zero that day -- one bad point corrupts the whole day's normalization. Rank-based normalization only depends on each value's ORDER, so an outlier just occupies one extreme rank slot without changing anyone else's relative position. Default to rank when the feature is fat-tailed or cleaning isn't fully trusted; use z-score when you've verified the data is clean and want to preserve genuine magnitude differences, not just ordering.`,
    python: `import pandas as pd
import numpy as np

np.random.seed(0)
raw = pd.Series(np.random.normal(0, 1, 20))
raw.iloc[5] = 50.0  # one extreme data error, 10+ std out

zscore = (raw - raw.mean()) / raw.std()
rank_scaled = raw.rank(pct=True) * 2 - 1  # percentile rank mapped to [-1, 1]

# compare a name UNAFFECTED by the outlier under each normalization
clean_idx = 0
print(round(zscore.iloc[clean_idx], 3))       # shrunk toward zero --
                                                # std was inflated by the outlier
print(round(rank_scaled.iloc[clean_idx], 3))  # unchanged by the outlier --
                                                # its RANK among the other 19
                                                # didn't move at all

# the outlier itself just takes the top rank slot, nothing more
print(rank_scaled.iloc[5])  # 1.0 -- same treatment any genuine max would get`,
    trap: `Assuming rank is strictly "safer" and defaulting to it everywhere. Rank discards real magnitude information -- if your signal's edge actually comes from HOW extreme a value is (not just its order), rank-normalizing it throws away exactly the information the signal needs, so the right choice depends on whether the feature's informativeness lives in its ordering or its magnitude.`,
    followUp: `What if the outlier isn't a data error but a genuine, correct extreme value (e.g. a real 40% one-day return from a biotech binary event)? Does your answer change? (It should move toward z-score, or a winsorized z-score -- a genuine extreme is exactly the kind of magnitude information rank would throw away, so the right fix depends on classifying the outlier as an error vs a real event, not on a blanket normalization choice.)`,
  },
  {
    id: "qr-features-20261002-thin-day-zscore-instability",
    module: "features",
    title: "A thin trading day makes cross-sectional z-scores blow out from noise, not news",
    difficulty: "warmup",
    question: `Your daily cross-sectional z-score feature, computed as (value - mean) / std across all names trading that day, looks fine on a normal day with 2,000 names in the universe. On a day where a data outage drops coverage to just 15 names, a handful of z-scores blow out to +/-4 even though nothing unusual happened to those stocks. What's going on, and what would you check or change?`,
    thinking: `A cross-sectional z-score's mean and std are themselves estimates, computed fresh from whatever names happen to be in that day's cross-section -- and estimates from 15 points are far noisier than estimates from 2,000. With few names, a single mildly-above-average value can swing the sample mean enough, and the sample std (which itself has high sampling variance at small n) can shrink enough, that an ordinary value divides out to an extreme z-score purely from small-sample noise, not because that stock did anything unusual. This is the same statistical fact as a small-sample standard error being wide: the feature's reliability is implicitly a function of that day's cross-sectional breadth, something a naive z-score calculation never encodes. The practical fix is a floor on the day's name count before trusting the z-score at all, and/or shrinking the day's estimated std toward a longer-run typical value when the cross-section is thin, so an unlucky small sample can't manufacture artificial extremes.`,
    answer: `The z-score's mean and std are sample estimates recomputed fresh each day from whatever names are present, and estimates from 15 names are far noisier than from 2,000 -- so an ordinary value can produce an extreme z-score purely from small-sample noise in the denominator, not a real outlier. Fix: set a minimum cross-sectional count below which you don't trust (or don't compute) that day's z-score, and/or shrink the day's std toward a longer-run rolling average when breadth is thin, so a noisy small sample can't manufacture a fake extreme.`,
    python: `import pandas as pd
import numpy as np

def safe_cs_zscore(day: pd.Series, min_names: int = 50,
                    fallback_std: float | None = None) -> pd.Series:
    n = day.notna().sum()
    if n < min_names:
        # too few names to trust a fresh std estimate -- fall back to a
        # longer-run typical std instead of the day's own noisy one
        std = fallback_std if fallback_std is not None else day.std()
    else:
        std = day.std()
    return (day - day.mean()) / std

# normal day: 2000 names, std estimate is stable
normal_day = pd.Series(np.random.randn(2000))
z_normal = safe_cs_zscore(normal_day)

# outage day: only 15 names -- std estimate is unreliable on its own
outage_day = pd.Series(np.random.randn(15))
rolling_typical_std = 1.0   # e.g. a 60-day rolling median of daily cross-sectional std
z_outage = safe_cs_zscore(outage_day, min_names=50, fallback_std=rolling_typical_std)
# without fallback_std, a thin day's own noisy std can produce spurious +/-4 scores`,
    trap: `Trusting every day's z-score equally regardless of how many names went into it. A signal backtest that doesn't flag or filter thin-coverage days will have its tails dominated by data-outage artifacts rather than genuine extreme observations, inflating apparent hit rate on exactly the days least worth trusting.`,
    followUp: `Besides a hard minimum-name-count cutoff, how could you make the std estimate itself more robust on thin days without throwing the day out entirely? (Blend the day's own std with a longer-run rolling average via a shrinkage weight that increases as the day's name count falls -- full weight on the day's own std when breadth is ample, more weight on the rolling average when it's thin.)`,
  },
  {
    id: "qr-features-20261003-winsorize-before-after-zscore",
    module: "features",
    title: "Winsorizing before vs after cross-sectional z-scoring: order changes the answer",
    difficulty: "core",
    question: `You're building a daily cross-sectional feature: z-score (subtract the mean, divide by the standard deviation) a raw signal across all 2000 names, then winsorize -- clip extreme values to a bound -- the z-scores at +/-3 before feeding a model. A colleague says winsorize the RAW signal first, then z-score. Does order matter, and which do you prefer?`,
    thinking: `Walk through what each step measures. A z-score's mean and standard deviation are computed FROM the raw cross-section, so if a few extreme raw values are still present when you compute it, they inflate the standard deviation used for everyone -- a single name with an absurd raw value compresses every OTHER name's z-score toward zero, muting exactly the differentiation a z-score is supposed to give you. Winsorizing the raw values first removes that contamination from the denominator before it does damage, so z-scoring the cleaned data gives every name a score computed against an honest estimate of spread. Winsorizing AFTER z-scoring only clips the already-damaged output -- it hides the symptom (one extreme value) without fixing the cause (a corrupted standard deviation that already touched every other name's score too).`,
    answer: `Order matters, and winsorize-then-z-score is the right order. Z-scoring first lets a few extreme raw outliers inflate the standard deviation used in the formula, quietly compressing every other name's z-score toward zero -- clipping afterward only trims the visible symptom, not the corrupted scale that already touched the whole cross-section. Winsorizing the raw values first gives a clean standard deviation, so the z-score is trustworthy for every name, not just the ones you later clip.`,
    python: `import numpy as np
import pandas as pd

np.random.seed(0)
raw = pd.Series(np.random.normal(0, 1, 2000))
raw.iloc[0] = 500   # one data error (or a genuine extreme event), dwarfing the rest

def winsorize(s: pd.Series, lower=0.01, upper=0.99) -> pd.Series:
    lo, hi = s.quantile([lower, upper])
    return s.clip(lo, hi)

# WRONG order: z-score first (std is already poisoned by the outlier),
# then clip the z-scores -- fixes the symptom, not the corrupted scale
z_then_clip = ((raw - raw.mean()) / raw.std()).clip(-3, 3)

# RIGHT order: clean the raw values first, so std reflects the true spread
raw_clean = winsorize(raw)
clip_then_z = (raw_clean - raw_clean.mean()) / raw_clean.std()

print(f"poisoned std used in wrong order: {raw.std():.3f}")
print(f"clean std used in right order:    {raw_clean.std():.3f}")
# the poisoned std is inflated by the single extreme value, compressing every
# OTHER name's z-score toward zero in the wrong-order version`,
    trap: `Checking only that the final z-scores are bounded within +/-3 and concluding the pipeline is clean, regardless of order. Both orders produce bounded output; only one of them produces a standard deviation that honestly reflects the other 1999 names, and the difference shows up as muted signal dispersion, not as an obviously wrong number.`,
    followUp: `What should winsorizing the RAW signal use as its bounds -- a fixed percentile like 1st/99th every day, or a rule tied to the signal's own historical distribution? What goes wrong with a fixed percentile on a day when a real, not erroneous, extreme event hits many names at once (e.g. a market-wide circuit-breaker day)?`,
  },
  {
    id: "qr-features-20261004-no-zscore-onehot-dummies",
    module: "features",
    title: "Don't z-score one-hot sector dummies alongside your continuous features",
    difficulty: "warmup",
    question: `You're building a design matrix for a cross-sectional regression: a momentum feature, a value feature, and sector membership one-hot-encoded into 10 dummy columns. A teammate suggests running the whole matrix through a single StandardScaler so "everything is on the same scale." What goes wrong if you z-score the one-hot columns too?`,
    thinking: `Z-scoring assumes a column is a continuous quantity where "distance from the mean in standard deviations" is a meaningful number. A one-hot dummy only ever takes the values 0 or 1, so standardizing it just rescales those two values to two different constants (something like -0.3 and 3.1 depending on how rare that sector is) -- it doesn't make the column more Gaussian or more comparable, it just makes a binary indicator harder to read, and worse, makes rare sectors get a disproportionately large nonzero value because their standard deviation is small. The actual goal -- putting continuous features on comparable scales -- has nothing to do with dummy columns, which are already perfectly comparable to each other on their native 0/1 scale. Scale only the continuous columns; leave dummies alone, which matters most in anything regularized (ridge/lasso) where scale directly drives the penalty term.`,
    answer: `Z-scoring a one-hot column doesn't make it more normal -- it's still binary, just rescaled to two arbitrary numbers, and a rare sector (small std) ends up with an inflated nonzero value that can dominate a regularized model's penalty term. Standardize only the genuinely continuous features (momentum, value) and leave the dummy columns on their native 0/1 scale, typically also dropping one dummy as the reference category.`,
    python: `import pandas as pd
from sklearn.preprocessing import StandardScaler

df = pd.DataFrame({
    "momentum": [0.05, -0.02, 0.10, 0.01, -0.08],
    "value": [1.2, -0.5, 0.3, -1.1, 0.8],
    "sector": ["tech", "tech", "energy", "tech", "energy"],
})
dummies = pd.get_dummies(df["sector"], prefix="sector", drop_first=True)  # energy as reference

# WRONG: scaling everything together distorts the dummy's meaning
full = pd.concat([df[["momentum", "value"]], dummies], axis=1)
wrong = pd.DataFrame(StandardScaler().fit_transform(full), columns=full.columns)
print(wrong["sector_tech"].unique())  # two arbitrary nonzero numbers, not 0/1 anymore

# RIGHT: scale only the continuous block, leave the already-comparable dummies alone
continuous_scaled = pd.DataFrame(
    StandardScaler().fit_transform(df[["momentum", "value"]]),
    columns=["momentum", "value"],
)
design_matrix = pd.concat([continuous_scaled, dummies.reset_index(drop=True)], axis=1)
print(design_matrix["sector_tech"].unique())  # still clean 0/1`,
    trap: `Running one scaler over the whole concatenated matrix because it's simpler code, without checking which columns are actually continuous. The bug is invisible in the shape of the output -- it still looks like a normal-looking float matrix -- and only shows up as a model that's oddly sensitive to how rare a category is.`,
  },
  {
    id: "qr-features-20261005-rolling-apply-raw-param",
    module: "features",
    title: "rolling().apply(raw=False): the convenience that quietly kills vectorized speed",
    difficulty: "warmup",
    question: `You write a rolling feature with df["price"].rolling(20).apply(lambda s: s.iloc[-1] / s.iloc[0] - 1) to get a 20-day return, and it's noticeably slower than you'd expect for a one-line pandas operation. What's the hidden cost, and how do you fix it?`,
    thinking: `rolling().apply() defaults to raw=False, which wraps each 20-row window as an actual pandas Series (carrying its index, name, and dtype machinery) before handing it to your function -- that's convenient when you genuinely need Series methods like .iloc or .name inside the window, but it means Python-level object construction and attribute lookups happen once per window, for every single window in the whole column, which defeats the entire point of vectorization. Setting raw=True instead hands your function a bare numpy array per window, skipping all that Series overhead, and your function only needs to change if it was relying on Series-specific behavior rather than plain array indexing. For a rolling return calculation like this one, array[-1] / array[0] - 1 is both correct and far cheaper, since numpy array indexing has none of the pandas Series construction cost.`,
    answer: `The default raw=False wraps every rolling window as a full pandas Series before calling your function, and constructing that Series costs real time, repeated once per window across the whole column -- the opposite of vectorized. raw=True passes a bare numpy array instead, which is much cheaper, and works fine here since array[-1]/array[0]-1 needs no Series-specific features. Only keep raw=False when the function genuinely needs something array indexing can't give it, like the window's index labels.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
price = pd.Series(100 + np.cumsum(rng.normal(0, 1, 50_000)))

# raw=False (default): wraps every window as a pandas Series -- real, repeated overhead
ret_series = price.rolling(20).apply(lambda s: s.iloc[-1] / s.iloc[0] - 1, raw=False)

# raw=True: hands the function a bare numpy array per window -- much cheaper
ret_array = price.rolling(20).apply(lambda a: a[-1] / a[0] - 1, raw=True)

print(ret_series.equals(ret_array))  # True -- identical result, very different cost

# best of all for THIS specific calculation: skip apply() entirely
ret_vectorized = price / price.shift(19) - 1
print(np.allclose(ret_vectorized.dropna(), ret_array.dropna()))  # True`,
    trap: `Reaching for rolling().apply() as the default tool for any custom rolling calculation. Many rolling calculations that look like they need a custom function -- rolling returns, rolling ranges, rolling z-scores -- have a fully vectorized shift()/rolling() built-in equivalent that's faster than even raw=True, because it avoids the per-window Python function call entirely.`,
    followUp: `What's an example of a rolling feature that genuinely CANNOT be written as a built-in vectorized rolling operation and actually needs apply() (raw=True or otherwise)?`,
  },
  {
    id: "qr-features-20261006-group-demean-vs-regression-residual",
    module: "features",
    title: "Industry-neutralizing a factor: demeaning within group is regression on group dummies in disguise",
    difficulty: "hard",
    question: `A teammate neutralizes a momentum factor against industry by subtracting each stock's industry-group mean (df.groupby("industry")["momentum"].transform(lambda x: x - x.mean())). Another runs an explicit OLS regression of momentum on a full set of industry dummy variables and uses the residuals. Are these actually doing different things, and does the answer change once you add a SECOND continuous control variable like market cap to the regression?`,
    thinking: `Regressing a variable on a complete set of mutually exclusive, exhaustive group dummies is mathematically identical to demeaning within each group -- OLS on dummies alone finds the fitted value for each group that minimizes squared residuals, which is exactly the group mean, so the residual is exactly x minus that group's mean. The two approaches are the same operation written two different ways, which is worth knowing because it means you can mentally "demean" instead of running a full regression whenever the only control is categorical. That equivalence BREAKS the moment you add a second, continuous regressor (market cap) into the SAME regression alongside the dummies: now each coefficient is estimated jointly, controlling for the other, so the residual isn't simply "momentum minus industry mean" anymore -- it's momentum minus industry mean minus whatever part of momentum is linearly explained by market cap WITHIN each industry, net of the cross-industry correlation between cap and momentum. Demeaning by group and then separately demeaning by cap would NOT reproduce a joint regression's residual in general, because it ignores the covariance between the two controls.`,
    answer: `With industry as the only control, group-demeaning and OLS-on-dummies are mathematically the same operation -- a complete set of group dummies' fitted values are exactly the group means, so the residuals match exactly. That equivalence breaks once you add a second continuous control (like market cap) into the SAME joint regression: the joint model's residual nets out momentum's relationship with cap WITHIN each industry, accounting for covariance between cap and industry, which sequential group-demean-then-cap-demean does not reproduce.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
n = 300
industry = rng.choice(["Tech", "Energy", "Healthcare"], size=n)
market_cap = rng.normal(0, 1, n)
momentum = 0.4 * market_cap + rng.normal(0, 1, n)
df = pd.DataFrame({"industry": industry, "market_cap": market_cap, "momentum": momentum})

# approach 1: demean momentum within each industry group
group_demeaned = df.groupby("industry")["momentum"].transform(lambda x: x - x.mean())

# approach 2: OLS residual from regressing momentum on industry dummies ONLY --
# mathematically identical to approach 1
dummies = pd.get_dummies(df["industry"], drop_first=False).astype(float)
beta = np.linalg.lstsq(dummies.values, df["momentum"].values, rcond=None)[0]
fitted = dummies.values @ beta
ols_residual_dummies_only = df["momentum"].values - fitted
print(np.allclose(group_demeaned.values, ols_residual_dummies_only))  # True

# approach 3: JOINT regression on dummies AND market_cap together --
# no longer equal to group-demean, because cap and momentum covary within industry
design = np.column_stack([dummies.values, df["market_cap"].values])
beta_joint = np.linalg.lstsq(design, df["momentum"].values, rcond=None)[0]
joint_residual = df["momentum"].values - design @ beta_joint
print(np.allclose(group_demeaned.values, joint_residual))  # False`,
    trap: `Assuming that because demeaning-by-group equals a dummies-only regression, chaining "demean by industry, then separately demean by cap" must equal a full joint regression on both. It doesn't, except in the special case where cap happens to be uncorrelated with industry -- which is exactly the case that doesn't need checking in practice.`,
    followUp: `If you wanted to neutralize against BOTH industry and market cap but keep the simplicity of sequential demeaning instead of a joint regression, what would you need to be true about the relationship between cap and industry for the sequential approach to be a safe approximation?`,
  },
  {
    id: "qr-features-20261007-rolling-spearman-corr",
    module: "features",
    title: "Rolling Spearman correlation: why .rolling().corr() isn't it",
    difficulty: "core",
    question: `You want a feature that tracks the rolling 60-day rank correlation between a signal and forward returns, to see if the signal's monotonic relationship with returns is strengthening or weakening over time. A teammate writes signal.rolling(60).corr(fwd_ret). Does that give you rolling Spearman correlation?`,
    thinking: `rolling().corr() computes rolling PEARSON correlation on the raw values in each window -- linear co-movement, sensitive to magnitude and to any single outlier sitting in that window. Spearman instead measures monotonic co-movement: rank the values WITHIN each window, then take Pearson correlation of the ranks. The two diverge whenever the true signal-return relationship is monotonic but nonlinear (strong in the tails, flat in the middle) or whenever an outlier in one window would dominate a linear correlation but gets flattened to a single rank. Pandas has no built-in rolling-Spearman, because ranking is a whole-window operation that doesn't decompose into an incremental update the way a rolling mean or variance does -- so there's no cheap streaming trick, only re-ranking each window from scratch, which is the performance cost you accept in exchange for a more robust number.`,
    answer: `rolling().corr() is rolling Pearson, not rolling Spearman -- it correlates raw values, not ranks, so it's sensitive to outliers and only captures a LINEAR relationship within each window. True rolling Spearman needs each window's values converted to within-window ranks first; pandas has no built-in for that, so you compute it with rolling().apply() calling a rank-correlation per window (e.g. scipy's spearmanr), accepting the O(n * window) cost since ranking doesn't support an incremental rolling update the way a mean does.`,
    python: `import pandas as pd
import numpy as np
from scipy.stats import spearmanr

rng = np.random.default_rng(0)
n = 300
signal = pd.Series(rng.normal(size=n))
fwd_ret = pd.Series(0.3 * signal.rank(pct=True) + rng.normal(scale=0.5, size=n))

# WRONG for "rank correlation": this is rolling PEARSON on raw values
pearson_roll = signal.rolling(60).corr(fwd_ret)

# RIGHT: rolling Spearman -- re-rank and re-correlate from scratch each window.
# No incremental shortcut exists because ranks aren't a running statistic.
def rolling_spearman(window_vals, other):
    idx = window_vals.index   # look up the matching fwd_ret window by date
    rho, _ = spearmanr(window_vals.values, other.loc[idx].values)
    return rho

spearman_roll = signal.rolling(60).apply(
    lambda w: rolling_spearman(w, fwd_ret), raw=False
)

print(pearson_roll.tail(3))
print(spearman_roll.tail(3))
# the two series can diverge sharply in windows with one extreme outlier,
# or where the signal-return link is monotonic but not linear`,
    trap: `Reporting signal.rolling(60).corr(fwd_ret) as "the rolling rank-IC" in a research writeup. It's a real, usable number -- just not the one being claimed, and it quietly understates how monotonic (vs linear) the true relationship is, or gets dragged around by whichever window currently contains the biggest outlier.`,
    followUp: `For a universe-wide daily rank-IC (cross-sectional Spearman between signal and forward return across ALL names on each date, not a single name's time series), would you still reach for this same per-window apply pattern, or is there a faster vectorized route?`,
  },
  {
    id: "qr-features-20261008-shrinking-universe-decile-inconsistency",
    module: "features",
    title: "Decile buckets built before your universe reaches full size",
    difficulty: "warmup",
    question: `You bucket a signal into deciles (10 equal-population groups) with pd.qcut every day back to 2010, but your universe only had 40 names until 2014 and grew to 2000 by 2020. What goes wrong with the early-history decile buckets, and how does it bias a long-run backtest?`,
    thinking: `qcut always carves into 10 equal-POPULATION groups no matter how many names exist that day, so a 40-name universe still produces 10 deciles -- about 4 names each. A decile portfolio of 4 names is vastly noisier (idiosyncratic risk barely diversified away) than one built from the roughly 200 names per decile you get once the universe reaches 2000 names, so the exact same "decile 10 minus decile 1" spread statistic is a totally different animal in 2010 than in 2020, despite looking like one continuous series on a chart. The bias is structural, not a data error: it comes purely from applying a fixed bucket COUNT to a universe size that was never constant, which silently blends two different experiments -- noisy small-universe deciles, cleaner large-universe deciles -- into one reported long-run statistic.`,
    answer: `qcut always creates the requested number of equal-population buckets regardless of universe size, so a 40-name universe still gets split into 10 deciles of about 4 names each -- far noisier than the roughly 200-name deciles you get once the universe reaches 2000 names. That noise difference makes early and late history structurally different experiments blended into one backtest, which can inflate or distort the reported long-run Sharpe depending on which period the noise happens to favor. Either scale the bucket count with universe size, or flag and discount the pre-threshold period instead of treating the whole history as one consistent sample.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)

def decile_spread(universe_size: int) -> float:
    signal = pd.Series(rng.normal(size=universe_size))
    fwd_ret = 0.1 * signal + rng.normal(scale=1.0, size=universe_size)
    decile = pd.qcut(signal, 10, labels=False, duplicates="drop")
    # top decile minus bottom decile -- same recipe, wildly different name counts per bucket
    return fwd_ret[decile == decile.max()].mean() - fwd_ret[decile == decile.min()].mean()

small_universe_spreads = [decile_spread(40) for _ in range(500)]     # ~4 names/decile
large_universe_spreads = [decile_spread(2000) for _ in range(500)]   # ~200 names/decile

print("std of decile spread, 40-name universe:  ", np.std(small_universe_spreads))
print("std of decile spread, 2000-name universe:", np.std(large_universe_spreads))
# the small universe's spread is far noisier despite using the IDENTICAL qcut(10) recipe`,
    trap: `Looking at a smooth-looking equity curve for the long-short decile strategy and concluding the signal "worked consistently" across the full history, when the early years' smoothness (or wildness) is actually a sample-size artifact of the bucket count being fixed while the universe size was not.`,
    followUp: `Instead of a fixed 10 buckets, you switch to a rule like "number of buckets = max(3, universe_size // 20)" so each bucket averages about 20 names. What does that do to the comparability of the "decile 1" and "decile 10" labels across years, if you still want to describe "the top decile" as one consistent concept over time?`,
  },
  {
    id: "qr-features-20261009-rank-shift-from-universe-change",
    module: "features",
    title: "A cross-sectional percentile rank can move for a stock whose own signal value didn't change at all",
    difficulty: "core",
    question: `You compute a daily cross-sectional percentile rank of a value signal with df.groupby("date")["value_score"].rank(pct=True). A teammate flags that AAPL's rank jumped from the 40th to the 55th percentile between Monday and Tuesday even though AAPL's own value_score is identical on both days, to several decimal places. Is this a bug?`,
    thinking: `Not necessarily -- a percentile rank is a RELATIVE statistic, defined entirely by where a value sits among its peers on that date, so it can move even when the value itself is frozen, purely because the peer set changed. Two mechanisms cause this with no bug anywhere: the universe's membership can change day to day (a name gets added or dropped from coverage, shifting the denominator of "how many names are below me"), or other names' OWN signal values moved around AAPL's fixed value, pushing it up or down the distribution without AAPL doing anything. This matters operationally because a rank-based feature's day-to-day CHANGE is not a clean measure of "how much did this stock's characteristic move" the way a raw value's change would be -- it's a mix of the stock's own change and everyone else's. Before calling it a bug, check whether the universe's row count changed between the two dates and whether neighboring names' raw values shifted; a rank-based momentum or turnover feature inherits this noise source by construction.`,
    answer: `Not a bug -- a percentile rank is relative to the day's peer set, so it moves whenever the universe's membership changes or other names' own values shift, even with AAPL's score completely unchanged. Check whether the day-to-day row count in the cross-section differs and whether other names near AAPL in the distribution moved; either alone fully explains a rank shift with no error in the computation. Any rank-based feature's turnover inherits this peer-driven noise, which is a real cost of using ranks rather than raw values, not something to patch away.`,
    python: `import pandas as pd

mon = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG", "AMZN"],
    "value_score": [1.10, 1.50, 0.80, 1.20],
})
tue = pd.DataFrame({
    # AAPL's score is IDENTICAL -- but GOOG dropped out of coverage
    # and a new name (NVDA) entered with a low score, changing the peer set
    "ticker": ["AAPL", "MSFT", "AMZN", "NVDA"],
    "value_score": [1.10, 1.50, 1.20, 0.60],
})

rank_mon = mon.set_index("ticker")["value_score"].rank(pct=True)
rank_tue = tue.set_index("ticker")["value_score"].rank(pct=True)

print("AAPL score Mon vs Tue:", mon.loc[mon.ticker == "AAPL", "value_score"].iat[0],
      tue.loc[tue.ticker == "AAPL", "value_score"].iat[0])
print("AAPL rank  Mon vs Tue:", rank_mon["AAPL"], rank_tue["AAPL"])
# the score never moved -- the rank moved purely because GOOG left
# and a lower-scoring NVDA entered, shrinking AAPL's relative position

print("universe size Mon vs Tue:", len(mon), len(tue))`,
    trap: `Debugging a rank-based feature by only looking at the single stock's own history, the way you would for a raw value. Since rank is defined relative to the whole cross-section, a correct explanation for a rank change often lives entirely in OTHER rows' data on the same date, not in that stock's own time series at all -- and searching only one ticker's history will never find it.`,
    followUp: `Would switching from rank(pct=True) to a cross-sectional z-score make this specific peer-driven instability go away, or does a z-score have the same relative-to-peers property just expressed differently?`,
  },
  {
    id: "qr-features-20261010-cut-vs-qcut",
    module: "features",
    title: "pd.cut vs pd.qcut: equal-width bins vs equal-population bins",
    difficulty: "warmup",
    question: `You want to bucket a cross-sectional signal into 5 groups for a simple decile-style long-short test. A teammate uses pd.cut(signal, 5) and gets wildly uneven group sizes -- one bucket with 400 names, another with 12. What's the mismatch, and which function should they have used?`,
    thinking: `pd.cut carves the VALUE RANGE into equal-width intervals, regardless of how many observations land in each one -- it's a statement about the x-axis, not about population. If the signal is skewed, with a handful of extreme outliers stretching the range, most of the mass crowds into one or two of those equal-width bins while the tail bins sit nearly empty. pd.qcut instead carves by equal POPULATION: each bin gets roughly the same number of observations, with edges chosen from the data's own quantiles. For a long-short decile strategy, what you almost always want is equal-sized groups so the long and short legs have comparable name counts, rather than quietly trading 400 names against 12. Reach for cut only when the bucket boundaries matter on their own terms, like fixed credit-rating bands, not when "deciles of the cross-section" is the actual goal.`,
    answer: `pd.cut bins by equal-width value ranges, so a skewed signal with outliers crowds most names into one bin and leaves others nearly empty. pd.qcut bins by equal population using empirical quantiles as edges, giving roughly equal group sizes regardless of the signal's distribution. For a decile-style long-short test, qcut is almost always the right call; reach for cut only when the bin boundaries themselves are meaningful fixed values, not when equal-sized groups are the goal.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
# skewed cross-section: mostly small values, a few huge outliers
signal = pd.Series(np.concatenate([rng.normal(0, 1, 495), rng.normal(50, 5, 5)]))

# cut: equal-WIDTH value ranges -- the outliers stretch the range, so
# almost everything crowds into whichever bin covers the bulk of the data
cut_sizes = pd.cut(signal, 5).value_counts().sort_index()

# qcut: equal-POPULATION bins using empirical quantiles as edges --
# roughly equal group sizes regardless of how skewed the values are
qcut_sizes = pd.qcut(signal, 5).value_counts().sort_index()

print("cut group sizes: ", cut_sizes.tolist())    # e.g. [495, 0, 0, 0, 5] -- lopsided
print("qcut group sizes:", qcut_sizes.tolist())   # e.g. [100, 100, 100, 100, 100]`,
    trap: `Assuming qcut always produces exactly equal bins. With a mass of tied values in the signal, qcut collapses duplicate edges and the resulting groups can still be uneven -- equal population is the target the quantile edges aim for, not a guarantee once ties are involved.`,
    followUp: `Your signal has a long tail of near-zero values from an illiquid sub-universe. Does cut or qcut handle that better for building a usable long-short spread, and why might neither be quite right?`,
  },
  {
    id: "qr-features-20261011-winsorize-order-vs-zscore",
    module: "features",
    title: "Winsorizing before vs after cross-sectional z-scoring changes which names get clipped",
    difficulty: "core",
    question: `Your feature pipeline z-scores a raw signal cross-sectionally each day, then winsorizes the z-scores at +/-3. A teammate instead winsorizes the RAW signal at its 1st/99th percentile first, then z-scores the winsorized values. Both "handle outliers," but do they produce the same result, and which order would you actually pick?`,
    thinking: `Trace what each statistic is computed FROM. Z-score first means the mean and standard deviation used to standardize the whole cross-section are themselves computed from the raw, outlier-contaminated data -- a few extreme values can inflate the std enough to compress every OTHER name's z-score toward zero before you ever clip anything, so the outlier already did its damage to the denominator by the time you winsorize. Winsorize-raw-first instead caps the extreme values before they ever touch the mean/std calculation, so the standardization itself is computed on a cleaner distribution and is less sensitive to exactly how extreme the worst outlier happened to be that day. Neither order eliminates clipping, but winsorizing raw first generally gives more STABLE day-to-day z-scores for the bulk of the cross-section, because the moments feeding the standardization aren't themselves outlier-driven.`,
    answer: `They're not equivalent. Z-scoring first lets outliers inflate the mean/std used to standardize everyone else, so the whole cross-section's z-scores are already distorted before any clipping happens -- winsorizing the result only trims the worst offenders, not the damage already done to the denominator. Winsorizing the raw signal first caps extremes before they reach the mean/std calculation, giving a standardization that's less sensitive to how extreme that day's single worst outlier was, and generally more stable day-to-day for the bulk of names. Prefer winsorize-then-zscore unless the raw signal's scale is too inconsistent across days to winsorize meaningfully.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(1)
raw = pd.Series(np.concatenate([rng.normal(0, 1, 199), [500.0]]))  # one huge outlier

# order A: z-score first (std is inflated by the outlier), clip after
z_first = (raw - raw.mean()) / raw.std()
z_first_clipped = z_first.clip(-3, 3)
print("order A -- std used for standardization:", round(raw.std(), 2))

# order B: winsorize raw at 1st/99th pct FIRST, then z-score the clean values
lo, hi = raw.quantile([0.01, 0.99])
raw_winsorized = raw.clip(lo, hi)
z_after = (raw_winsorized - raw_winsorized.mean()) / raw_winsorized.std()
print("order B -- std used for standardization:", round(raw_winsorized.std(), 2))

# the bulk of names (excluding the outlier) end up with noticeably
# different z-scores under each order, because the DENOMINATOR differs
print("sample name, order A z:", round(z_first_clipped.iloc[0], 3),
      " order B z:", round(z_after.iloc[0], 3))`,
    trap: `Assuming "winsorize" is a single well-defined step whose position in the pipeline doesn't matter because "it's just clipping outliers either way." The clipping threshold itself is defined relative to a distribution's moments or percentiles, and which distribution (raw vs already-standardized) those are computed from changes the result for every name, not just the clipped ones.`,
    followUp: `If you instead used a robust standardization from the start -- median and MAD instead of mean and std -- does the winsorize-order question become less important, or does a similar order-dependence resurface somewhere else?`,
  },
  {
    id: "qr-features-20261012-cross-sectional-rank-vs-timeseries-percentile",
    module: "features",
    title: "Cross-sectional rank vs time-series percentile: two different things called 'rank'",
    difficulty: "warmup",
    question: `Two teammates both say they're "ranking" the same momentum feature, but their numbers disagree every single day. One computes df.groupby("date")["mom"].rank(pct=True); the other computes df.groupby("ticker")["mom"].rolling(252).apply(lambda x: x.rank(pct=True).iloc[-1]). What is each one actually measuring?`,
    thinking: `These are two different questions wearing the same word "rank." Grouping by date and ranking pct=True asks a CROSS-SECTIONAL question: on this one day, where does this stock's momentum sit relative to every OTHER stock trading that day -- a number that's meaningless without the rest of that day's universe. Grouping by ticker and rolling a rank over the last 252 observations asks a TIME-SERIES question: relative to its OWN history, is today's momentum reading unusually high or low for THIS stock specifically -- it never looks at any other ticker at all. A stock can rank in the top decile cross-sectionally while sitting at its own historical median, or vice versa, and conflating the two is a real bug: a "momentum rank" feature meant to compare stocks against peers that's actually built the time-series way carries no relative-value information at all.`,
    answer: `groupby("date").rank(pct=True) is cross-sectional: where this stock stands today relative to every OTHER stock trading that day. The rolling version grouped by ticker is time-series: where today's reading stands relative to THIS stock's own trailing history, never looking at peers at all. They answer different questions and can disagree in either direction -- a name can be a cross-sectional top-decile mover while sitting at its own historical median.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": pd.to_datetime(["2026-10-09"] * 3 + ["2026-10-12"] * 3),
    "ticker": ["A", "B", "C"] * 2,
    "mom": [0.02, 0.05, -0.01, 0.03, 0.04, 0.10],
})

# cross-sectional: compares A, B, C against EACH OTHER on the same date
df["xs_rank"] = df.groupby("date")["mom"].rank(pct=True)

# time-series: compares each ticker against its OWN trailing history only
# (toy example uses a 2-obs window; a real one would use ~252)
df = df.sort_values("date")
df["ts_pct"] = df.groupby("ticker")["mom"].transform(
    lambda s: s.rolling(2, min_periods=1).apply(lambda x: x.rank(pct=True).iloc[-1])
)
print(df)`,
    trap: `Using a time-series percentile where a cross-sectional rank was intended for a relative-value or long-short signal. The feature still produces a number between 0 and 1 that LOOKS like a valid rank, so nothing errors -- it just silently carries no information about how this stock compares to its peers, which is usually the entire point of the signal.`,
    followUp: `Could you combine both into a single feature, and what would it actually mean if you did?`,
  },
  {
    id: "qr-features-20261013-shift-rolling-order",
    module: "features",
    title: "shift() before rolling() vs rolling() before shift(): do they give the same feature?",
    difficulty: "warmup",
    question: `You want a 5-day moving average of returns, known only as of yesterday (no lookahead). One teammate writes df["ret"].rolling(5).mean().shift(1); another writes df["ret"].shift(1).rolling(5).mean(). Do these produce the same feature?`,
    thinking: `Both are no-lookahead and, for a plain rolling mean, they actually land on the same numbers -- shifting a window of 5 consecutive values by one day and then averaging is the same five numbers as averaging first and shifting the already-computed average by one day, since rolling mean only depends on which raw observations fall in the window, not on when you happen to shift the output. The order stops being interchangeable the moment the rolling function depends on something OTHER than just "which five raw values," e.g. a rolling rank, a custom apply that uses the window's own index positions, or a groupby-rolling where shifting after can leak across a group boundary that shifting before respects. So for a simple mean/sum/std, either order is fine and it's a readability choice; the moment you add a groupby or a positionally-aware custom function, shift first, then roll, because that guarantees the lag is applied to the raw series your window selection is also respecting.`,
    answer: `For a plain rolling mean (or sum/std), yes -- both orders select the same five raw values, so shift-then-roll and roll-then-shift agree exactly. They diverge once the rolling operation is group-aware or positionally sensitive: a groupby().rolling() followed by a plain shift() can leak the last value of a different group into this group's lagged feature, where shifting first keeps the lag inside each group correctly. Default to shifting first when a groupby is involved.`,
    python: `import pandas as pd

ret = pd.Series([0.01, -0.02, 0.015, 0.005, -0.01, 0.02, 0.0])

roll_then_shift = ret.rolling(5).mean().shift(1)
shift_then_roll = ret.shift(1).rolling(5).mean()
print((roll_then_shift == shift_then_roll).all())  # True for a plain mean -- same 5 raw values either way

# but with groupby, order matters: shift AFTER a groupby-rolling can leak across tickers
df = pd.DataFrame({
    "ticker": ["A", "A", "A", "B", "B", "B"],
    "ret": [0.01, 0.02, -0.01, 0.03, -0.02, 0.01],
})
wrong = df.groupby("ticker")["ret"].rolling(2).mean().reset_index(level=0, drop=True).shift(1)
right = df.groupby("ticker")["ret"].shift(1).rolling(2).mean()
print(wrong.tolist())
print(right.tolist())  # differs at the B-group boundary -- shifting first respects the group split`,
    trap: `Assuming the order-invariance of a plain rolling mean generalizes to every rolling function. It does not hold once the window computation is anything other than a pure function of "which raw values are in the window" -- a rolling rank, a custom apply touching .index, or any groupby-rolling combination.`,
    followUp: `Does the same order-invariance hold for a rolling STANDARD DEVIATION the way it does for the mean? Why or why not?`,
  },
  {
    id: "qr-features-20261014-diff-vs-pct-change-stationarity",
    module: "features",
    title: "diff() vs pct_change(): which transform actually makes a feature stationary",
    difficulty: "warmup",
    question: `You're building a feature off a price level that's clearly non-stationary -- its mean and variance drift over years. A teammate says "just call .diff() on it to make it stationary." Is diff() always the right transform, and when would pct_change() be the better choice instead?`,
    thinking: `diff() removes a trend by looking at level CHANGES instead of levels, which does make a lot of non-stationary series stationary -- but it assumes the right scale for "a change" is constant in absolute terms. For a price series, a $1 move means something very different at a $10 stock than a $500 stock, and it means something different for the SAME stock at $50 in 2015 versus $500 after a decade of growth -- the variance of diff() grows with the price level, so you've removed the trend in the mean but left a trend in the variance (heteroskedasticity), which is still a form of non-stationarity. pct_change() (or equivalently, diff() on the log of the series) normalizes by the level itself, so a 2% move is treated the same whether the stock is at $10 or $500. The right choice depends on what's actually growing: additive (constant-dollar) moves want diff(), multiplicative (constant-percentage) moves want pct_change() or log-diff, and most price-like series in finance are closer to the multiplicative case.`,
    answer: `diff() removes a trend in the mean by looking at level changes, but it assumes a constant-dollar change means the same thing across the whole history -- for a price series whose scale grows over time, that leaves the variance still trending even after the mean looks flat. pct_change() (or log-diff) normalizes by the price level itself, so a given percentage move is treated consistently regardless of scale. Use diff() for series where additive changes are the natural unit; use pct_change()/log-diff for anything price-like where the right unit is a percentage.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
# a price that compounds a roughly constant PERCENTAGE return each day --
# multiplicative growth, so its dollar-scale grows a lot over the window
price = 20 * np.cumprod(1 + rng.normal(0.0005, 0.01, 2500))
price = pd.Series(price)

level_diff = price.diff()
pct_diff = price.pct_change()

# rolling std of the two transforms, split early vs late in the sample
early_diff_std = level_diff.iloc[:500].std()
late_diff_std = level_diff.iloc[-500:].std()
early_pct_std = pct_diff.iloc[:500].std()
late_pct_std = pct_diff.iloc[-500:].std()

print(early_diff_std, late_diff_std)  # grows a lot -- diff() still has a variance trend
print(early_pct_std, late_pct_std)    # stays roughly flat -- pct_change() removed it`,
    trap: `Calling .diff() on any non-stationary series and checking only that the MEAN now looks flat (e.g. with a quick plot or an ADF test on the level), without separately checking whether the VARIANCE is still trending. A series can pass a naive "looks stationary now" eyeball check on the mean while still being heteroskedastic, which quietly breaks any downstream step -- a rolling z-score, a regression's standard errors -- that assumes a constant-variance input.`,
    followUp: `Your price series occasionally has a single-day move that's genuinely huge (an earnings gap), not just scale drift. Does log-diff handle that single large outlier any better or worse than plain pct_change(), and why?`,
  },
  {
    id: "qr-features-20261015-soft-clip-tanh-vs-winsorize",
    module: "features",
    title: "Soft-clipping a feature with tanh instead of hard winsorization",
    difficulty: "core",
    question: `A raw feature -- say, a 1-day dollar-volume spike ratio -- has a few genuinely extreme values that would dominate a cross-sectional regression if left alone. Hard winsorizing (clipping at the 1st/99th percentile) is the usual fix, but it piles every extreme value up at the exact same boundary number and throws away how extreme each one actually was. What's an alternative that keeps the ordering and a smoother tail?`,
    thinking: `Hard winsorization replaces anything beyond a cutoff with the cutoff value itself, so a value of 15 and a value of 40 become indistinguishable once both get clipped to the same boundary -- useful for bounding influence, bad for preserving information. A soft clip standardizes the feature by a robust scale (MAD-based, so one outlier doesn't corrupt the scale estimate itself), then passes it through a bounded monotonic function like tanh, which is nearly linear near zero (so the gradient stays informative where most of the data lives) and compresses smoothly toward a fixed bound far from zero instead of hitting a hard wall. The tradeoff: this is the right tool for a real, extreme but genuine observation you still want ranked above a less-extreme one; it is the wrong tool for a true data error, since tanh will happily compress a fat-finger typo into a plausible-looking slightly-extreme number instead of flagging it for removal.`,
    answer: `Standardize the feature with a robust (MAD-based) scale, then pass it through tanh and rescale back. Near zero this is almost linear, so the gradient near the bulk of the data is unaffected; far out, it compresses smoothly toward a bound instead of piling every extreme value onto one identical clipped number the way hard winsorizing does. It preserves rank order in the tail that clip() destroys -- but only for genuine extreme observations, not for data errors that should be censored outright.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "ticker": list("ABCDE"),
    "vol_spike": [0.8, 1.1, -0.5, 15.2, 0.3],   # D is a genuine, extreme spike
})

robust_scale = (df["vol_spike"] - df["vol_spike"].median()).abs().median() * 1.4826  # MAD -> std-equivalent

# hard winsorize: ties every extreme value to the SAME boundary number, so D and
# a hypothetical value of 40 would become indistinguishable
hard = df["vol_spike"].clip(df["vol_spike"].quantile(0.01), df["vol_spike"].quantile(0.99))

# soft clip: standardize, squash through tanh, scale back -- near zero this is
# almost linear, but far out it compresses smoothly instead of hitting a wall,
# so D still ranks above a value of 5 without dominating the regression the way
# an unclipped 15.2 would
z = (df["vol_spike"] - df["vol_spike"].median()) / robust_scale
soft = np.tanh(z / 3) * 3 * robust_scale + df["vol_spike"].median()

print(pd.DataFrame({"raw": df["vol_spike"], "hard_clip": hard, "soft_clip": soft}))`,
    trap: `Applying tanh soft-clipping to a genuine DATA ERROR (a fat-finger typo, a decimal-shift bug) rather than a real extreme observation. Soft-clipping is for compressing real tail magnitude while preserving order; it will just as happily compress a data bug into a smaller, plausible-looking number instead of flagging it for removal.`,
    followUp: `The soft-clip divisor (the /3 in z/3) controls how aggressively the tail gets compressed. How would you choose that constant from the data itself, rather than picking it by eye?`,
  },
  {
    id: "qr-features-20261016-ewm-span-halflife-alpha",
    module: "features",
    title: "ewm's span, halflife, and alpha: three parameterizations of the same decay, easy to mismatch across a codebase",
    difficulty: "warmup",
    question: `You're building a fast/slow EWMA crossover feature. A teammate's existing code uses .ewm(span=20) for the fast average; your new code uses .ewm(halflife=10). Are those two the same decay rate just written differently, and how would you check?`,
    thinking: `pandas' ewm() accepts span, halflife, com (center of mass), or alpha directly as four different ways of specifying the exact same underlying smoothing constant, each with its own closed-form conversion to alpha: alpha = 2 / (span + 1) for span, and alpha = 1 - exp(-ln(2) / halflife) for halflife. These two formulas are NOT simply related by span = 2*halflife or any other clean rule of thumb, so two features specified with "equivalent-sounding" parameters of 20 and 10 can end up with meaningfully different effective alphas. The practical habit: whenever you specify decay, also compute and log the effective alpha pandas actually used underneath, so a "fast" feature described in span and a "slow" one described in halflife can be compared on the same footing instead of trusting that the numbers you chose happen to line up.`,
    answer: `No, not necessarily -- span and halflife convert to alpha through different formulas (alpha = 2/(span+1) vs alpha = 1 - exp(-ln(2)/halflife)), and there's no exact rule of thumb linking the two parameterizations directly. Convert both to a common alpha (or halflife) before comparing "fast" vs "slow," and log the effective alpha pandas actually used any time decay is specified, since mixing parameterizations across a codebase is a common source of silently mismatched feature pairs.`,
    python: `import numpy as np
import pandas as pd

span = 20
halflife = 10

alpha_from_span = 2 / (span + 1)
alpha_from_halflife = 1 - np.exp(-np.log(2) / halflife)

print("alpha from span=20:     ", round(alpha_from_span, 4))
print("alpha from halflife=10: ", round(alpha_from_halflife, 4))
# different alphas -- these are NOT the same decay rate despite looking "matched"

rets = pd.Series(np.random.default_rng(0).normal(0, 0.01, 60))
fast_by_span = rets.ewm(span=span).mean()
fast_by_halflife_equiv = rets.ewm(alpha=alpha_from_span).mean()   # same alpha, explicit
print((fast_by_span - fast_by_halflife_equiv).abs().max())        # ~0 -- confirms the formula`,
    trap: `Assuming "span is roughly twice the halflife" as a mental shortcut and treating span=20 and halflife=10 as interchangeable -- the actual alpha values differ (0.0952 vs 0.0670 here), so a crossover built this way isn't comparing the ratio of decay rates you think it is.`,
    followUp: `A third teammate's code specifies com=9 for yet another part of the pipeline. Without converting anything, can you tell at a glance whether that's faster or slower decay than span=20?`,
  },
  {
    id: "qr-features-20261017-rolling-center-lookahead",
    module: "features",
    title: "rolling(center=True) uses future observations -- fine for a chart, forbidden for a live feature",
    difficulty: "warmup",
    question: `A teammate's rolling 5-day average smooths a price series for a chart using .rolling(5, center=True).mean(). You copy that same line into a feature used by a live trading signal. What breaks, and why does the problem only show up once the signal goes live?`,
    thinking: `center=True changes which days a rolling window actually averages over: instead of looking back over the trailing 5 days ending today (the default, causal behavior), it centers the window ON today, averaging 2 days before, today, and 2 days after. In a backtest run on a static historical DataFrame, that "after" data already exists in memory, so the code runs fine and even looks like a smoother, nicer feature -- there's no error, no NaN where you'd notice it, nothing to tip you off. The problem only surfaces live, where the data 2 days in the future doesn't exist yet: either the call errors out on the most recent rows, or more dangerously, if there's any buffering in the pipeline, it computes using whatever happens to be sitting around, silently feeding leaked information into a feature that's supposed to be real-time. The rule of thumb: center=True is a visualization tool, never a live-feature tool -- any feature feeding a trading decision must use strictly trailing data (the default, center=False).`,
    answer: `center=True shifts the rolling window to be symmetric around each row -- 2 days before AND 2 days after for a 5-day window -- which uses future data that simply doesn't exist yet in live trading. It passes silently in a backtest because the full historical DataFrame already contains those future rows, so nothing errors; the leak only becomes visible, or dangerous, once the same code runs live with no future rows available. Keep center=False (the default) for anything feeding a live decision, and reserve center=True for charts and reports only.`,
    python: `import pandas as pd

prices = pd.Series([100, 101, 99, 103, 104, 102], name="price")

# causal (correct for a LIVE feature): window ends at today, uses only past+present
trailing = prices.rolling(5, center=False).mean()

# centered (fine for a CHART, forbidden for a live feature): window straddles today
centered = prices.rolling(5, center=True).mean()

print(pd.DataFrame({"trailing": trailing, "centered": centered}))
# at row index 2 (price=99): the trailing average uses only rows 0..2, no future
# data at all; the centered average already blends in rows 3 and 4 -- data from
# "the future" relative to row 2, which doesn't exist yet the moment row 2 prints live`,
    trap: `Because a backtest's DataFrame already holds every future row, center=True produces a perfectly valid-looking, even BETTER-looking (smoother) backtest result -- the leak doesn't show up as a bug until the exact same code is pointed at a live, growing series where tomorrow's row simply isn't there yet.`,
    followUp: `Suppose instead of center=True someone used a correct trailing 5-day window but forgot to shift the resulting feature forward by one day before using it to predict tomorrow's return. Is that the same bug, a different one, or worse?`,
  },
  {
    id: "qr-features-20261018-cumcount-days-since-listing",
    module: "features",
    title: "groupby().cumcount() for a 'trading days since listing' feature, and its silent sort-order assumption",
    difficulty: "warmup",
    question: `You want a "trading days since this ticker started trading" feature, to down-weight or exclude very newly-listed names from a signal. You write df.groupby("ticker").cumcount() on a long panel. What does cumcount() actually give you here, and what's the one thing you need to get right before trusting it?`,
    thinking: `cumcount() numbers the rows WITHIN each group in whatever order they currently appear in the DataFrame, starting at 0 for the first row of each group -- it's purely about row position inside the group, with zero awareness of dates unless the rows are already sorted by date within each ticker. That makes it a perfect, one-line way to build a "days since listing" counter (0, 1, 2, ... for each ticker's own history) as long as the panel is sorted by (ticker, date) before you call it. The one thing that breaks this silently: if the panel arrived in some other order -- say, sorted by date across all tickers, or shuffled by an upstream merge -- cumcount() still runs without error and still returns integers starting at 0 per group, it just numbers the WRONG rows as day 0, day 1, etc., because it has no idea what a "date" column even means. There's no error message for this; the bug only shows up when you notice a ticker's "days since listing" column doesn't actually increase monotonically with its date column.`,
    answer: `cumcount() numbers rows within each group by their current POSITION in the DataFrame, not by date -- it has no awareness of a date column at all. It only gives a correct "days since listing" feature if you explicitly sort_values(["ticker","date"]) first; if the panel's row order doesn't already match chronological order per ticker, cumcount() still runs and still returns 0,1,2,... per group, just numbering the wrong rows, with no error to flag it.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL", "MSFT", "MSFT"],
    "date": pd.to_datetime(
        ["2026-01-03", "2026-01-02", "2026-01-04", "2026-01-02", "2026-01-03"]
    ),
})

# WRONG: panel isn't sorted by date within each ticker -- cumcount() still
# runs fine and returns 0,1,2 per group, just numbering rows out of order
panel["days_since_listing_bug"] = panel.groupby("ticker").cumcount()

# CORRECT: sort by (ticker, date) first, so row position == chronological order
panel = panel.sort_values(["ticker", "date"]).reset_index(drop=True)
panel["days_since_listing"] = panel.groupby("ticker").cumcount()
print(panel)`,
    trap: `cumcount() never raises an error or returns NaN when the panel is out of order -- it silently produces a plausible-looking integer sequence that just doesn't correspond to chronological days, which is worse than an error because nothing flags the bug.`,
    followUp: `Two tickers list on the exact same calendar date but one trades on a market holiday the other observes. Does "trading days since listing" need a real exchange calendar instead of row position, once two universes with different holiday calendars are mixed in one panel?`,
  },
  {
    id: "qr-features-20261019-sector-neutralize-demean-vs-residual",
    module: "features",
    title: "Group-demeaning vs regression-residual for sector-neutralizing a signal",
    difficulty: "core",
    question: `You need to sector-neutralize a raw signal (say, earnings yield) before using it, because it's structurally higher in some sectors (energy) than others (tech) for reasons that have nothing to do with the signal's predictive content. One approach: subtract each stock's sector's cross-sectional mean. Another: regress the signal on sector dummy variables and keep only the residual. Are these the same thing, and when would you pick one over the other?`,
    thinking: `Group-demeaning (subtract each name's own sector mean, cross-sectionally, on each date) and regressing on a complete set of sector dummy variables and keeping the residual are mathematically IDENTICAL when sector is the only thing being controlled for -- a regression on a full set of mutually exclusive dummies with no intercept is, by construction, exactly equivalent to group-demeaning, so there's no modeling reason to prefer one over the other in that single-factor case. Where they diverge is the moment you want to neutralize against more than one thing at once -- sector AND a market-cap bucket AND a beta estimate simultaneously. Group-demeaning only naturally handles one categorical grouping at a time, while a regression extends cleanly: throw every control (dummies, continuous factors like log market cap) into one regression and take the residual, which properly accounts for how those controls correlate with each other. Regression also lets you use continuous controls directly, which demeaning can't do without first discretizing them into buckets.`,
    answer: `For a single categorical grouping like sector alone, group-demeaning and regressing on sector dummies and keeping the residual are mathematically identical -- a regression on a complete, non-overlapping set of dummies with no intercept equals subtracting the group mean. They diverge once you need multiple controls at once (sector, cap bucket, beta) or a continuous control (log market cap): regression handles combining and correlated controls naturally, while demeaning only cleanly handles one categorical grouping at a time.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(5)
n = 300
sector = rng.choice(["energy", "tech", "financials"], size=n)
# earnings yield is structurally higher in energy, lower in tech, for sector reasons
raw_signal = rng.normal(0, 1, n) + np.where(
    sector == "energy", 2.0, np.where(sector == "tech", -1.5, 0.0)
)
df = pd.DataFrame({"sector": sector, "raw_signal": raw_signal})

# method 1: group-demean -- subtract each name's own sector's cross-sectional mean
demeaned = df["raw_signal"] - df.groupby("sector")["raw_signal"].transform("mean")

# method 2: regress on sector dummies (no intercept), keep the residual
dummies = pd.get_dummies(df["sector"]).astype(float)
beta, *_ = np.linalg.lstsq(dummies.values, df["raw_signal"].values, rcond=None)
residual = df["raw_signal"].values - dummies.values @ beta

print(np.allclose(demeaned.values, residual, atol=1e-8))
# True -- single-grouping demean and dummy regression residual are identical`,
    trap: `Dropping one dummy column and adding an intercept changes the regression's interpretation (each coefficient becomes a contrast against the reference sector) but the RESIDUAL is still identical to group-demeaning -- it's easy to assume dropping a dummy breaks the equivalence when it only changes what the coefficients themselves mean, not the residual.`,
    followUp: `You add log market cap as a second, continuous control alongside sector dummies in the same regression. Does the residual from that combined regression equal group-demeaning done twice in sequence (once by sector, once by cap bucket), or something genuinely different?`,
  },
  {
    id: "qr-features-20261020-qcut-duplicate-bin-edges",
    module: "features",
    title: "pd.qcut's duplicate bin-edge crash when too many names tie at the same feature value",
    difficulty: "warmup",
    question: `You rank a cross-sectional feature into deciles each day with pd.qcut(df["feature"], 10, labels=False), and it works fine most days but occasionally raises a ValueError about duplicate edges. What's causing that, and what's the simplest fix that doesn't just hide the problem?`,
    thinking: `qcut tries to find 10 bin edges that split the data into equal-count groups, which requires those edges to be strictly distinct values. If a meaningful fraction of names tie at the exact same feature value on a given day -- common for a feature with a lot of zeros, or a small universe where many names round to the same number -- two or more of the computed quantile edges can collapse onto the same value, and qcut refuses to silently create ambiguous bins. The quick fix, duplicates="drop", lets qcut merge those collapsed edges and return fewer than 10 actual bins that day instead of raising -- honest about what's happening rather than forcing a fake 10-way split. What to actually watch: is this a rare, expected degenerate cross-section, or a sign the feature itself is broken (e.g., accidentally zero for most of the universe)? duplicates="drop" fixes the crash but doesn't tell you which is true.`,
    answer: `Too many names tying at the exact same value means qcut's computed quantile edges can collapse onto each other, and qcut refuses to build ambiguous bins from non-distinct edges, so it raises instead of guessing. Pass duplicates="drop" to let it merge collapsed edges and return fewer than 10 actual bins that day -- an honest outcome given the data -- but still check whether the tie-heavy day is a benign degenerate cross-section or a sign the feature itself is broken.`,
    python: `import pandas as pd

feature = pd.Series([0.0, 0.0, 0.0, 0.0, 0.0, 0.01, 0.02, 0.5, 1.2, 3.4])

# raises ValueError: Bin edges must be unique -- half the values are tied at 0.0,
# so several of the 10 quantile edges land on the exact same number
# pd.qcut(feature, 10, labels=False)

# duplicates="drop" merges the collapsed edges instead of raising -- honest
# about having fewer distinct bins than requested, not a fake 10-way split
decile = pd.qcut(feature, 10, labels=False, duplicates="drop")
print(decile)
print("actual number of bins today:", decile.nunique())

# separately worth checking: is a degenerate day like this expected, or does
# it signal the feature computation itself broke for most of the universe?
share_zero = (feature == 0).mean()
print("share of universe stuck at exactly zero:", share_zero)`,
    trap: `Adding duplicates="drop" everywhere as a blanket fix the first time the error appears, without separately checking whether the degenerate day is rare and benign or evidence the feature itself computed to zero (or some other repeated constant) for most of the universe that day -- the flag silences the crash but says nothing about which case you're in.`,
    followUp: `Your downstream code assumes every day's decile column has exactly 10 unique values, e.g. to join against a fixed decile-to-weight lookup table. What breaks on a day where duplicates="drop" returns only 6 actual bins, and how would you make that join robust to a variable bin count?`,
  },
  {
    id: "qr-features-20261021-zscore-interaction-dispersion-confound",
    module: "features",
    title: "Multiplying two z-scored features for an interaction term quietly creates a feature correlated with that day's dispersion, not just co-movement",
    difficulty: "hard",
    question: `You z-score a value signal and a momentum signal cross-sectionally each day, then multiply them to build an interaction feature meant to capture "cheap stocks with momentum." On high-dispersion days you notice the interaction feature's magnitude is systematically larger than on calm days, even for a stock holding the exact same relative rank on both signals. Why does that happen, and does it bias anything downstream?`,
    thinking: `A cross-sectional z-score's magnitude for a given stock depends on how spread out that day's whole distribution is, not just on the stock's rank within it -- z-scoring only fixes the day's mean to 0 and std to 1, so the same rank can map to a bigger or smaller z-score depending on the day's dispersion. Multiplying two such z-scores compounds that: the product's typical scale on a given day tracks the PRODUCT of that day's two cross-sectional dispersions, which themselves drift with market volatility regimes over time. The interaction feature is therefore quietly also a volatility-regime feature, inflating on high-vol days regardless of whether the value-momentum relationship actually got any stronger. Downstream, a combiner that isn't itself scale-invariant effectively overweights whatever happened on high-dispersion days, which looks like "the interaction predicts better in volatile periods" when it may just be riding scale.`,
    answer: `A cross-sectional z-score's magnitude reflects the day's whole dispersion, not just a stock's rank, so multiplying two z-scores compounds both days' dispersions into the product's scale. The interaction feature ends up implicitly riding the day's volatility regime, not just the value-momentum co-movement story. Re-standardize the interaction term itself cross-sectionally each day (z-score the product, not only the inputs) if you want it comparable across days on relationship strength alone.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)

def cross_sectional_zscore(s):
    return (s - s.mean()) / s.std()

# same relative ranks on both signals, but day 2 has much wider dispersion
calm_day = pd.Series([1.0, 2.0, 3.0, 4.0, 5.0])
wide_day = pd.Series([1.0, 20.0, 40.0, 60.0, 80.0])

z_calm = cross_sectional_zscore(calm_day)
z_wide = cross_sectional_zscore(wide_day)

interaction_calm = z_calm * z_calm.sort_values().values   # same ranks, as a stand-in signal
interaction_wide = z_wide * z_wide.sort_values().values

print(interaction_calm.abs().max(), interaction_wide.abs().max())
# the wide-dispersion day's interaction magnitude is larger for the same ranks

# fix: re-standardize the product itself, cross-sectionally, each day
fixed_wide = cross_sectional_zscore(interaction_wide)
print(fixed_wide.std())   # back to a comparable, day-independent scale`,
    trap: `Assuming that because the two INPUTS are already z-scored, the interaction feature inherits the same "zero mean, unit variance, comparable across days" property automatically -- a product of two standardized variables is not itself standardized, and its scale drifts with each day's own dispersion.`,
    followUp: `If instead of multiplying z-scores you multiplied the two signals' RANKS (scaled to 0-1), would the same day-to-day dispersion-scaling problem still show up, or does working in ranks sidestep it?`,
  },
  {
    id: "qr-features-20261022-np-where-vs-mask-where-nan",
    module: "features",
    title: "np.where vs Series.where/.mask for a conditional feature: who propagates NaN and who doesn't",
    difficulty: "core",
    question: `You build a feature: positive_momentum = np.where(momentum > 0, momentum, 0). A teammate says you should use momentum.where(momentum > 0, 0) instead. Functionally these look like they do the same thing -- when does it actually matter?`,
    thinking: `The difference is entirely about what happens where the condition itself is NaN or undefined, which is the common case in a cross-sectional panel with partial coverage. np.where evaluates the condition as a plain boolean array -- momentum > 0 where momentum is NaN comes out False, since numpy's comparisons against NaN are always False, never NaN -- so np.where silently routes every missing-momentum name into the "false" branch and assigns it 0, manufacturing a real value for a name that should have stayed missing. Series.where(cond, other), by contrast, is NaN-aware: it keeps the original value only where cond is True and uses other elsewhere, and a NaN input to where() stays NaN in the output rather than getting coerced into whichever branch the raw boolean happened to land on. Concretely: for a name with missing momentum, np.where hands you a hard 0 (a real number that will sit at the bottom of every cross-sectional rank), while .where() preserves the NaN so it drops out of the cross-section entirely, which is almost always the correct behavior for a feature with partial coverage.`,
    answer: `np.where evaluates the condition as a plain boolean, and NaN compared to anything is always False -- so for a row with missing momentum, np.where quietly assigns it the 0 default, a real value that then competes in every downstream cross-sectional rank. Series.where(cond, other) preserves the input's own NaN where the input was already missing, instead of coercing it into a branch, so a name with no momentum signal correctly stays missing rather than getting mistaken for "momentum is exactly zero or negative."`,
    python: `import numpy as np
import pandas as pd

momentum = pd.Series([0.05, -0.02, np.nan, 0.0])

# np.where: NaN > 0 evaluates to False -> the NaN row gets the "else" value, 0
via_np_where = pd.Series(np.where(momentum > 0, momentum, 0.0), index=momentum.index)
print(via_np_where.tolist())
# [0.05, 0.0, 0.0, 0.0]  -- row 2 (truly missing) now looks identical to row 3 (real zero)

# .where(): the missing row's own NaN survives, rather than being forced into a branch
via_where = momentum.where(momentum > 0, 0.0)
print(via_where.tolist())
# [0.05, 0.0, nan, 0.0]  -- row 2 correctly stays missing

# downstream, a cross-sectional rank treats these very differently:
print(via_np_where.rank())   # row 2 gets ranked as if it were a real, known value of 0
print(via_where.rank())      # row 2 is excluded from the ranking entirely, as it should be`,
    trap: `Assuming np.where and .where()/.mask() are interchangeable because they read almost the same and usually agree on fully-populated data -- they only disagree exactly where coverage is partial, which is precisely the case where getting it wrong silently corrupts a feature instead of erroring.`,
    followUp: `If instead of a scalar 0 you pass another Series as the "else" branch to both np.where and .where(), does the NaN-propagation gap get better, worse, or stay exactly the same?`,
  },
  {
    id: "qr-features-20261023-sign-threshold-near-zero-noise",
    module: "features",
    title: "Thresholding a signal with np.sign(): a value hovering near zero flips the discrete feature between -1 and +1 run to run on pure noise",
    difficulty: "warmup",
    question: `You build a discrete directional feature as np.sign(momentum_score), where momentum_score is a continuous, z-scored value. For names whose momentum_score sits very close to zero, you notice the sign feature flips between -1 and +1 day to day even when the underlying z-score barely moved -- say from 0.01 to -0.01. Why does this happen, and what's a simple fix?`,
    thinking: `sign() is a step function: it is maximally sensitive exactly at zero and completely insensitive everywhere else. A z-score crawling from 0.01 to -0.01 is a tiny, probably meaningless move in the continuous value, but sign() has no concept of "tiny" -- it only asks which side of zero you're on, so that tiny move produces the single largest possible jump the feature can make, from -1 all the way to +1. There's also a quietly-skipped third case: np.sign(0) returns exactly 0, a value most downstream code that expects only +1/-1 never handles. The fix is to stop treating zero as a knife-edge: add a dead zone around it (treat |score| below some small threshold as 0, i.e. "no view"), or require the score to persist past the threshold for more than one day before flipping (hysteresis), so a single noisy crossing doesn't instantly flip the position.`,
    answer: `np.sign() is a discontinuous step exactly at zero, so it has no notion of a "small" move -- a z-score crossing from +0.01 to -0.01 produces the maximum possible jump in the feature, from -1 to +1, even though nothing economically meaningful happened. Fix it with a dead zone (treat values inside some small band around zero as 0, meaning "no view") or hysteresis (require the score to persist past the threshold for more than one period before flipping), so noise-driven crossings don't trigger a full feature flip and the turnover it would cause downstream.`,
    python: `import numpy as np
import pandas as pd

momentum_score = pd.Series([0.01, -0.01, 0.02, -0.03, 0.01, 1.8, -2.1])

naive_sign = np.sign(momentum_score)
print(naive_sign.tolist())
# [1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0] -- the first five flip constantly on pure noise

# dead zone: anything inside [-0.5, 0.5] is treated as "no view" instead of forced +1/-1
threshold = 0.5
dead_zone_sign = pd.Series(
    np.select(
        [momentum_score > threshold, momentum_score < -threshold],
        [1.0, -1.0],
        default=0.0,
    ),
    index=momentum_score.index,
)
print(dead_zone_sign.tolist())
# [0.0, 0.0, 0.0, 0.0, 0.0, 1.0, -1.0] -- only the two genuinely large moves keep a view`,
    trap: `Assuming a small change in the continuous input produces a correspondingly small change in the feature, because that's true for almost every OTHER transform you use (z-score, rank, clip) -- sign() is the one common transform where that assumption is false by construction.`,
    followUp: `If this sign feature feeds directly into position sizing (a +1 means long the full target weight, -1 means short it), how does the noise-driven flipping near zero show up in the backtest's measured turnover and transaction costs?`,
  },
  {
    id: "qr-features-20261024-get-dummies-inference-schema-drift",
    module: "features",
    title: "pd.get_dummies at inference time silently produces a different column set than training when the live batch is missing a category that appeared during training",
    difficulty: "warmup",
    question: `You one-hot-encode a "sector" feature with pd.get_dummies(df["sector"]) at training time across 11 GICS sectors, and train a model on those 11 columns. In production today, only 9 sectors trade anything, so get_dummies on the live batch produces 9 columns. What breaks, and why doesn't it error?`,
    thinking: `get_dummies builds its column set purely from the categories it actually SEES in whatever Series you hand it -- it has no memory of a fixed schema from training, so running it again on a smaller live batch that happens to have fewer distinct sector values just as happily returns fewer columns, with no warning that anything differs from before. Feeding that directly into a model expecting 11 specific named columns either raises on a shape mismatch in the best case, or silently misaligns which column means which sector if you're feeding a plain array instead of a column-aligned DataFrame -- worse, because it fails quietly instead of loudly. The fix is to make the category set an explicit, persisted part of the model artifact (a fixed list of training-time columns, or a Categorical dtype with categories= set), not something re-derived from whatever happens to be in today's batch.`,
    answer: `get_dummies infers its output columns from whatever categories are present in the input it's given right then, with no awareness of what it produced at training time, so a live batch missing some categories just silently returns fewer columns. Fix it by persisting the training-time category list and reindexing the dummy output to that fixed column set (filling missing ones with 0), or by using a Categorical dtype with an explicit categories= argument, so inference always produces the same schema regardless of what's in today's batch.`,
    python: `import pandas as pd

train_sectors = pd.Series(["Tech", "Health", "Energy", "Tech", "Financials"])
train_dummies = pd.get_dummies(train_sectors)
TRAINING_COLUMNS = train_dummies.columns.tolist()   # persist this alongside the trained model

# live batch today happens to have no Energy or Financials names trading
live_sectors = pd.Series(["Tech", "Health", "Tech"])

# WRONG: re-deriving columns from today's data gives a DIFFERENT, smaller schema
live_dummies_naive = pd.get_dummies(live_sectors)
print(live_dummies_naive.columns.tolist())   # ['Health', 'Tech'] -- missing columns the model expects

# RIGHT: reindex onto the persisted training-time column set, filling absent categories with 0
live_dummies_fixed = live_dummies_naive.reindex(columns=TRAINING_COLUMNS, fill_value=0)
print(live_dummies_fixed.columns.tolist())   # matches training exactly, in the same order`,
    trap: `Feeding get_dummies' output into a model as a plain numpy array instead of a column-aligned DataFrame -- a shape mismatch at least raises an error, but a silently-reordered or truncated column set that happens to match the expected WIDTH can get fed into the model with each column meaning the wrong sector, and nothing will ever tell you.`,
    followUp: `If a brand-new sector classification genuinely never existed at training time, should reindex's fill_value=0 be treated as correct, or does that silently tell the model something false about that name's exposure?`,
  },
  {
    id: "qr-features-20261025-diff-vs-pct-change-level-sensitivity",
    module: "features",
    title: "diff() vs pct_change(): additive vs multiplicative level sensitivity when building a momentum feature",
    difficulty: "core",
    question: `You're building a 20-day price-change feature across a universe spanning a $4 penny stock and a $400 large-cap. Someone on the team used .diff(20) (a plain price difference) instead of .pct_change(20). What goes wrong cross-sectionally, and in what situation would diff() actually be the right choice instead?`,
    thinking: `diff() measures an absolute price change in dollars, so the same percentage move produces wildly different magnitudes depending on the price level -- a $4 stock that doubles shows a diff of +4, while a $400 stock moving just 1% also shows a diff of +4, meaning diff() can't distinguish a modest move in an expensive name from a massive move in a cheap one. Cross-sectionally ranking or z-scoring on diff() ends up dominated by whichever names happen to sit at a high dollar price level, which is pure noise for a return-predicting feature and has nothing to do with the economics you're trying to capture. pct_change() normalizes by the starting price and is the right default for a return-like feature. diff() is appropriate instead when the underlying series is ALREADY a rate or a level that doesn't scale with price -- a spread in bps, a yield, a z-scored residual, or a quantity whose percentage change near zero is unstable.`,
    answer: `diff() returns an absolute dollar change, so it scales with the stock's price level and will be dominated cross-sectionally by expensive names regardless of how large their percentage move actually was -- pct_change() normalizes by the starting price and is the right default for a return-predicting feature. diff() is correct instead when the series is already a rate or level that doesn't scale with price, like a spread in basis points, a yield, or a quantity whose percentage change is unstable near zero.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "penny_stock": [4.00, 4.00, 8.00],      # +100% over the window
    "large_cap": [400.00, 400.00, 404.00],  # +1% over the window
}, index=pd.date_range("2026-09-01", periods=3, freq="10D"))

price_diff = prices.diff(1)
print(price_diff.iloc[-1])
# penny_stock  4.0
# large_cap    4.0   -- identical diff despite a 100% move vs a 1% move

pct = prices.pct_change(1)
print(pct.iloc[-1])
# penny_stock  1.00   -- correctly shows the 100% move
# large_cap    0.01   -- correctly shows the 1% move

# diff() IS the right tool for a series that's already a rate, not a price level --
# e.g. a credit spread quoted in basis points, where "pct_change of a spread" is unstable
spread_bps = pd.Series([120, 118, 125], index=prices.index)
spread_change_bps = spread_bps.diff(1)   # a 2bp widening is meaningful on an absolute scale
print(spread_change_bps.iloc[-1])   # 7`,
    trap: `Using pct_change() unconditionally "to be safe" everywhere -- it breaks down the same way diff() does, just in the other direction, on a series that legitimately crosses or sits near zero (a spread, a net exposure, a z-scored signal), where a small base makes the percentage change explode or flip sign for an economically tiny move.`,
    followUp: `If a feature needs to combine a price-level series and a rate-level series into one composite score, what normalization makes them comparable without picking diff() or pct_change() incorrectly for either one?`,
  },
  {
    id: "qr-features-20261026-rare-category-pooling",
    module: "features",
    title: "Pooling rare categorical levels into 'Other' before one-hot encoding a sector feature",
    difficulty: "warmup",
    question: `You one-hot encode a "sector" categorical feature for a cross-sectional model. One micro-cap sub-sector has only 3 names in a universe of 2,000. What's wrong with one-hot encoding it as-is, and what's the simple fix?`,
    thinking: `A one-hot column for a sector with 3 names out of 2000 is nonzero for 3 rows and zero for the other 1997 -- a model fit on that column has essentially 3 data points to estimate whatever coefficient it assigns, so the estimate is almost pure noise, and on any day one of those 3 names is a temporary outlier (a halt, an earnings gap), that single row can swing the coefficient for the entire dummy. This isn't really a one-hot encoding problem specifically, it's a sample-size problem wearing a categorical-encoding costume: any level with too few observations to estimate reliably should be pooled into a coarser bucket BEFORE encoding, not after the model has already tried and failed to fit it. The fix is cheap and should happen upstream of the encoder: pick a minimum count threshold, and relabel every level below it to a single catch-all "other" category.`,
    answer: `Pool any category level below some minimum count threshold (e.g. 20-30 names) into a single "Other" bucket before one-hot encoding, rather than giving a 3-name sub-sector its own dummy column. A dummy fit on 3 observations is almost pure noise and highly sensitive to any single outlier among those 3 names; collapsing rare levels fixes the sample-size problem at its source instead of letting the model try and fail to estimate it.`,
    python: `import pandas as pd

sectors = pd.Series(
    ["Tech"] * 500 + ["Finance"] * 400 + ["Energy"] * 300 +
    ["Healthcare"] * 790 + ["NicheMicrocap"] * 3 + ["SPAC"] * 7
)

counts = sectors.value_counts()
print(counts)

# WRONG: one-hot encoding every level as-is gives NicheMicrocap and SPAC
# dummy columns with almost no support -- 3 and 7 rows respectively out of 2000
bad_dummies = pd.get_dummies(sectors)
print(bad_dummies.sum().sort_values())

# RIGHT: pool any level below a minimum count into "Other" before encoding
MIN_COUNT = 20
rare_levels = counts[counts < MIN_COUNT].index
pooled = sectors.where(~sectors.isin(rare_levels), "Other")
good_dummies = pd.get_dummies(pooled)
print(good_dummies.sum().sort_values())`,
    trap: `Pooling rare levels AFTER already splitting into train/test, using counts computed only on the training fold -- if a level is rare enough to need pooling, it is also rare enough that the test fold may not contain it at all, so the pooling rule itself must be decided and frozen on the training data alone, same as any other fitted preprocessing step.`,
    followUp: `If the rare sector is rare not by chance but by design (a universe that deliberately includes only a handful of names in a given industry), is pooling it into "Other" still the right call, or does that destroy real information?`,
  },
  {
    id: "qr-features-20261027-cross-sectional-vs-panel-winsorize",
    module: "features",
    title: "Winsorizing a feature cross-sectionally (per day) vs over the whole panel history: why per-day is almost always the right default",
    difficulty: "warmup",
    question: `You have a raw feature -- say, a value multiple -- computed for every stock on every day over 5 years, and some values are extreme outliers you want to clip before feeding the model. Would you winsorize using percentile cutoffs computed over the ENTIRE panel's history, or separately for EACH day's cross-section? Why does it matter?`,
    thinking: `The feature is going to be used to rank or compare stocks against each other on a given day, so the clip thresholds should come from that same day's own distribution, not from a fixed window that mixes in years of unrelated history. A single global cutoff lets one historically volatile period (a 2020-style vol spike) set the clip boundary for every other day too -- too loose during the crisis itself, too tight in calm periods, exactly backwards from what you want. Winsorizing per day instead lets the threshold track that day's actual spread and preserves the shape of that day's relative ranking, which is the thing the model actually consumes.`,
    answer: `Winsorize cross-sectionally, per day -- compute each day's own percentile cutoffs (e.g., clip at the 1st/99th percentile across that day's universe) rather than one fixed cutoff over the full panel's history. A feature used to rank stocks against each other on a given day should be clipped relative to that day's own distribution; a single global cutoff lets one volatile historical period set thresholds that are too loose during that crisis and too tight in calm periods, which is backwards from what you want.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2020-01-01", periods=3, freq="D")
tickers = [f"T{i}" for i in range(50)]
panel = pd.DataFrame(
    {"value_multiple": rng.normal(15, 5, size=len(dates) * len(tickers))},
    index=pd.MultiIndex.from_product([dates, tickers], names=["date", "ticker"]),
)

# WRONG default: one global clip threshold over the whole panel's history --
# a single crisis day's extreme values set the cutoff for every other day too
lo, hi = panel["value_multiple"].quantile([0.01, 0.99])
panel["clipped_global"] = panel["value_multiple"].clip(lo, hi)

# RIGHT: clip against each day's OWN cross-sectional distribution, so the
# threshold moves with that day's actual spread instead of being fixed
def clip_cross_section(day_slice: pd.Series) -> pd.Series:
    lo_d, hi_d = day_slice.quantile([0.01, 0.99])
    return day_slice.clip(lo_d, hi_d)

panel["clipped_daily"] = panel.groupby("date")["value_multiple"].transform(clip_cross_section)`,
    trap: `Computing a single clip threshold once over the full training history and reusing it unchanged going forward -- that threshold silently drifts out of date as the feature's overall level shifts (e.g., multiples re-rating across a rate cycle), clipping too aggressively or not at all years later.`,
    followUp: `What changes if you're winsorizing a time-series feature like a single stock's rolling volatility, where there's no cross-section to pool at each date?`,
  },
  {
    id: "qr-features-20261028-rank-method-tie-break-thin-universe",
    module: "features",
    title:
      "rank()'s method parameter -- average vs first vs dense -- changes which names look like outliers when many values tie, and ties are common in a thin universe",
    difficulty: "core",
    question: `You're building a cross-sectional rank feature on a day where a small-cap universe has only 40 names, and 6 of them report the exact same analyst rating score. With rank(pct=True)'s default method, what rank do those 6 tied names get, and why might that default be the wrong choice for a feature that feeds a long-short decile split?`,
    thinking: `pandas's rank() default, method="average", gives every tied value the AVERAGE of the ranks they'd occupy if broken arbitrarily -- so 6 names tied in the middle of 40 all get the same midpoint rank, which is often exactly right for a continuous score where ties are a coincidence of rounding. But in a thin universe with discrete, coarse ratings, ties aren't coincidental, they're structural -- lots of names genuinely share the same analyst score -- and averaging smushes all 6 into one indistinguishable pile right at the median, which can push names that should obviously be "neutral" just over a decile boundary into the long or short book, or vice versa, purely from where the average happens to land relative to your cutoffs. method="first" (ranks ties by row order) avoids the pileup but introduces its own problem: it manufactures FAKE differentiation between names that are genuinely identical on the one piece of information you have, which looks like signal but is actually random row-order noise -- and that's often worse, since a backtest will "discover" an edge in something structurally meaningless. The real fix usually isn't the ranking method at all, it's recognizing that a feature this coarse needs a wider neutral band around the median, or a finer-grained input, rather than a tie-breaking trick to force a decile split the data doesn't actually support.`,
    answer: `With the default method="average", all 6 tied names get the same averaged rank, clustering them at one point. That's usually fine for genuinely continuous data with incidental ties, but for a coarse, discretely-tied input like an analyst score, it can push structurally-identical names across a decile boundary based on where the average happens to fall. method="first" avoids the pileup by giving each tied name a distinct rank based on row order, but that manufactures fake differentiation between names with literally no distinguishing information, which is arguably worse. The real fix is usually a wider neutral zone around ties or a finer underlying feature, not a different tie-breaking method.`,
    python: `import pandas as pd

scores = pd.Series([5, 5, 5, 5, 5, 5, 4, 3, 2, 1], name="analyst_score")  # 6-way tie at the top

avg_rank = scores.rank(pct=True, method="average")
first_rank = scores.rank(pct=True, method="first")

print(avg_rank.head(6).round(2).tolist())
# all six tied names get the SAME averaged percentile -- indistinguishable, by design
print(first_rank.head(6).round(2).tolist())
# six DIFFERENT percentiles, purely from row order -- looks like signal, isn't

# the actual question to ask before picking a method: how many names tie, relative
# to how fine your decile split is? six ties in forty names is 15% of the universe
# sharing one value -- too coarse for a ten-way split regardless of tie-breaking
tie_fraction = scores.duplicated(keep=False).mean()
print(round(tie_fraction, 2))
# 0.6 -- most of this universe is tied; the feature itself is too coarse for this split`,
    trap: `Switching from method="average" to method="first" specifically because it broke an annoying pileup at the decile boundary, without checking whether the resulting rank differences are economically meaningful or just an artifact of whatever order the rows happened to load in.`,
    followUp: `If the tied score is itself derived from a small integer scale (1 to 5 stars), would you rather rank it cross-sectionally every day, or treat it as a categorical dummy and skip ranking it at all -- and what does that choice imply for how it combines with your other, continuous features?`,
  },
  {
    id: "qr-features-20261029-combining-features-different-scales-without-standardizing",
    module: "features",
    title:
      "Averaging log market cap (around 20-25) and daily volatility (around 0.01-0.05) into one composite score lets the larger-magnitude feature dominate by raw numeric scale, not by design",
    difficulty: "warmup",
    question: `You build a simple composite signal as the unweighted average of two raw features: log market cap and 20-day realized volatility. Backtesting it, the composite's returns look almost identical to trading log market cap alone, even though you intended a 50/50 blend. Why?`,
    thinking: `Log market cap for real stocks typically sits around 18-26; daily realized vol is a small decimal around 0.01-0.05. Averaging the two RAW numbers means the vol term is numerically dwarfed and contributes almost nothing to the sum, regardless of its intended "50%" weight -- an unweighted average of raw units implicitly weights each feature by its own native scale, not by any deliberate decision you made. That's the core bug: "50/50" was intended as a WEIGHT, but delivered on RAW UNITS, and those are only the same thing if the two features happen to already live on comparable scales, which they essentially never do. The fix is to standardize each feature first -- a cross-sectional z-score, or a percentile rank -- onto a common scale before combining, so that a stated 50/50 weight actually controls 50/50 influence on the combined score, independent of each feature's arbitrary native units.`,
    answer: `Log market cap's raw values (roughly 18-26) are orders of magnitude larger than daily realized vol's raw values (roughly 0.01-0.05), so an unweighted average of the raw numbers is dominated almost entirely by market cap -- vol contributes a rounding error's worth of signal. An intended 50/50 weighting only works if it's applied to features already on a comparable scale. The fix is to z-score (or rank) each feature cross-sectionally first, then average the standardized versions, so the stated weights control influence rather than each feature's arbitrary native units.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "log_mcap": [22.1, 24.8, 19.5, 23.0],
    "vol_20d": [0.018, 0.042, 0.031, 0.015],
})

# WRONG: averaging raw units -- log_mcap's scale (~20) swamps vol's scale (~0.03)
naive_composite = (df["log_mcap"] + df["vol_20d"]) / 2
print(naive_composite.round(3).tolist())
# essentially just log_mcap / 2 plus noise -- vol never meaningfully moves the number

# RIGHT: z-score each feature cross-sectionally first, so each one's spread
# is comparable before they're combined with an actual 50/50 weight
z_mcap = (df["log_mcap"] - df["log_mcap"].mean()) / df["log_mcap"].std()
z_vol = (df["vol_20d"] - df["vol_20d"].mean()) / df["vol_20d"].std()
standardized_composite = 0.5 * z_mcap + 0.5 * z_vol
print(standardized_composite.round(3).tolist())
# now both features genuinely move the combined score`,
    trap: `Checking that a composite score's correlation to each input feature "looks reasonable" without checking each input's actual numeric scale -- a high correlation to the dominant feature and a near-zero one to the suppressed feature is exactly what this bug produces, and it's easy to misread as "the dominant feature is just more predictive" rather than "it's an artifact of units."`,
    followUp: `If you rank-transform both features to [0, 1] percentiles before averaging instead of z-scoring, does that change which feature dominates when one feature has a much fatter-tailed distribution than the other?`,
  },
  {
    id: "qr-features-20261030-ewm-adjust-true-vs-false-early-window-bias",
    module: "features",
    title:
      "ewm()'s adjust=True vs adjust=False changes the effective weights near the start of each ticker's history, biasing young names",
    difficulty: "core",
    question: `You compute a 20-day-halflife EWM average of daily returns per ticker with groupby("ticker").ewm(halflife=20).mean(), using the default adjust=True. A name that IPO'd eight days ago has a materially different EWM value than one computed with adjust=False on the exact same eight returns. Why, and which one would you want for a feature that gets compared across tickers with very different listing ages?`,
    thinking: `An exponentially weighted mean is, in the infinite-history limit, just sum(weight_i * x_i) / sum(weight_i) with weights decaying geometrically into the past -- but near the START of a series, you only have a few terms, so how you normalize matters a lot. adjust=True computes the TRUE weighted average of the available points at each step: it explicitly renormalizes by the sum of weights seen so far, so with only 3 observations it's averaging over exactly those 3, weighted correctly, no implicit decay applied to "missing" history before day one. adjust=False instead uses the recursive form y_t = alpha*x_t + (1-alpha)*y_{t-1}, seeded with y_0 = x_0, which implicitly treats the very first observation as if it already represented an infinitely-long steady state -- so the recursive version is systematically MORE anchored to that first print than the true weighted average would be, right when you have the least information to justify that anchoring. For a cross-sectional feature you're about to rank or z-score across tickers of wildly different ages, that means young names get a feature value with a different statistical character (more sensitive to one early print) than old, seasoned names -- a confound that has nothing to do with the signal you're trying to measure.`,
    answer: `adjust=True renormalizes by the actual sum of weights of the observations seen so far, so early in a series it's the true weighted average of however many points exist. adjust=False uses the recursive update seeded at the first observation, which implicitly over-weights that first print relative to the true average -- it behaves as if history existed before day one. For a feature compared across tickers of very different listing ages, that's a real confound: use adjust=True (the default) so a young name's EWM is a correctly-normalized average of its actual short history rather than an artifact of how the recursion was seeded.`,
    python: `import pandas as pd
import numpy as np

returns = pd.Series([0.03, -0.01, 0.02])  # a name's first 3 days of returns ever

true_weighted = returns.ewm(halflife=1, adjust=True).mean()
recursive = returns.ewm(halflife=1, adjust=False).mean()
print(true_weighted.iloc[-1], recursive.iloc[-1])
# different values -- adjust=False is pulled harder toward the first 0.03
# because its recursion implicitly treats day 0 as already "settled"

# in a cross-sectional panel, this bites young names specifically
panel = pd.DataFrame({
    "ticker": ["OLD"] * 200 + ["NEW"] * 5,
    "ret": np.concatenate([np.random.randn(200) * 0.01, [0.03, -0.01, 0.02, 0.01, -0.02]]),
})
panel["ewm_feature"] = panel.groupby("ticker")["ret"].transform(
    lambda s: s.ewm(halflife=20, adjust=True).mean()  # correct: true weighted avg at every length
)`,
    trap: `Assuming adjust=True vs adjust=False is purely a performance/memory micro-choice (the docs note adjust=False is cheaper to compute) -- the numerical difference is largest exactly where you can least afford it: short histories, which is precisely the case for every recently-listed name in your universe.`,
    followUp: `If instead of per-ticker EWMs you were computing one EWM of a market-wide index return series that's decades long, would the adjust=True vs False choice still matter in practice by today -- and after how many halflives does the difference become negligible?`,
  },
  {
    id: "qr-features-20261031-zero-inflated-feature-zscore-breaks",
    module: "features",
    title: "Z-scoring a zero-inflated feature like buyback yield treats 'no buyback' as a real number, not a missing category",
    difficulty: "hard",
    question: `You build a buyback-yield feature (dollars repurchased divided by market cap, trailing twelve months) for your value composite. On any given day, roughly 80% of your universe has a buyback yield of exactly zero -- no program -- and the remaining 20% have a continuous positive value. If you cross-sectionally z-score this feature every day like your other continuous features, what goes wrong?`,
    thinking: `A standard z-score assumes the underlying distribution is roughly continuous and that distance from the mean is meaningful everywhere -- but here 80% of the mass sits at a single point, zero, which isn't "a weak buyback signal," it's "no buyback program," a structurally different state, not a point on a continuum. Z-scoring the whole thing mixes the two semantics: the mean and std get pulled around by whatever the 20% of active repurchasers are doing, so on a day when a few mega-cap names announce huge buybacks, EVERY zero-value name's z-score shifts too, purely because the denominator moved, even though its own "no program" status didn't change at all. That's a name with a constant, unchanged economic situation getting a different feature value day to day, driven by other companies' actions, not its own -- a problem baked into treating a point-mass-at-zero variable like a smooth one.`,
    answer: `Z-scoring mixes two different things -- "has an active buyback program, how big" and "has none at all" -- as if they're one continuous scale, so the 80% of names sitting at a structural zero get a z-score that moves whenever the OTHER 20%'s buyback activity shifts the mean and std, even though nothing changed about the zero-names themselves. The fix is usually a two-part treatment: a binary "has a program" indicator plus a z-score (or rank) computed only within the active subset, rather than one z-score over the whole zero-inflated population.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 100
has_program = rng.random(n) < 0.2
buyback_yield = np.where(has_program, rng.uniform(0.01, 0.08, n), 0.0)
df = pd.DataFrame({"ticker": range(n), "buyback_yield": buyback_yield})

# naive: one z-score over everything, zero-names included
naive_z = (df["buyback_yield"] - df["buyback_yield"].mean()) / df["buyback_yield"].std()
print(round(naive_z[~has_program].std(), 4))   # NOT zero -- "no program" names still show spread

# better: a binary indicator plus a z-score computed only within active names
df["has_program"] = has_program.astype(int)
active_mean = df.loc[has_program, "buyback_yield"].mean()
active_std = df.loc[has_program, "buyback_yield"].std()
df["active_z"] = np.where(
    has_program, (df["buyback_yield"] - active_mean) / active_std, 0.0
)
print(df.loc[~has_program, "active_z"].std())   # exactly 0 -- zero-names are now a stable, separate state`,
    trap: `Assuming any feature with mostly-zero values is just "sparse" and fine to z-score as-is because the math doesn't error -- it runs fine and produces numbers, which is exactly what makes this bug easy to miss in a code review.`,
    followUp: `Would the same two-part treatment (indicator + conditional z-score) make sense for a feature like short-interest ratio, where zero also means "nothing to report," or does short interest behave differently?`,
  },
  {
    id: "qr-features-20261101-fractional-differencing",
    module: "features",
    title: "Fractional differencing: stationarity without throwing away as much memory as diff()",
    difficulty: "hard",
    question: `Your momentum feature needs a stationary input, so you've been using the log-price first difference (i.e. returns) as the base series. A colleague argues a full first difference removes more memory (predictive structure from the level) than is strictly needed to achieve stationarity, and proposes fractional differencing instead. What's the idea, and why might it produce a better feature?`,
    thinking: `Integer differencing is binary -- you either difference once (d=1), which is usually more than enough to kill a unit root, or you don't (d=0), which usually isn't enough. There's no dial in between, so you're forced to overshoot and strip out level-dependent memory you might actually want a momentum feature to retain, like slow-moving trend information. Fractional differencing generalizes the difference operator to a non-integer order d via a binomial-series expansion of the lag-operator difference, letting you dial in exactly enough differencing to pass a stationarity test (e.g. ADF) while leaving as much memory as possible. In practice this means a weighted sum of past lags with weights that decay but never fully vanish, truncated to a fixed window for a practical implementation. The payoff is a feature that's stationary enough to behave well in a regression or a rolling z-score, but that still correlates with where the price has been, which pure returns throw away completely.`,
    answer: `Integer differencing only offers d=0 (no transform) or d=1 (full differencing), which usually overshoots what's needed for stationarity and destroys memory along with the unit root. Fractional differencing uses a non-integer order d, found via a binomial-series expansion of the difference operator, to remove just enough memory to pass a stationarity test while retaining as much of the level's predictive structure as possible -- useful when the raw return series is "too stationary" for a feature that wants to keep some trend information.`,
    python: `import numpy as np
import pandas as pd

def fracdiff_weights(d: float, window: int, threshold: float = 1e-4) -> np.ndarray:
    # binomial-series weights for the fractional difference operator, truncated
    # once they decay below threshold
    w = [1.0]
    for k in range(1, window):
        w_k = -w[-1] * (d - k + 1) / k
        if abs(w_k) < threshold:
            break
        w.append(w_k)
    return np.array(w[::-1])   # oldest lag first, to dot with a trailing price window

def fixed_window_fracdiff(prices: pd.Series, d: float, window: int = 100) -> pd.Series:
    log_prices = np.log(prices)
    weights = fracdiff_weights(d, window)
    n = len(weights)
    # each output point is a weighted sum over the trailing n log-prices -- no lookahead
    return log_prices.rolling(n).apply(lambda w: np.dot(weights, w), raw=True)

prices = pd.Series(100 * np.exp(np.cumsum(np.random.normal(0.0003, 0.01, 1000))))
feature = fixed_window_fracdiff(prices, d=0.4)   # try several d, pick the smallest that passes ADF
print(feature.dropna().head(3))`,
    trap: `Assuming d has to be 0 or 1 just because that's the only choice numpy's diff() exposes -- stationarity is a continuum property, and reaching for the smallest d that passes an ADF test (rather than defaulting straight to d=1 "to be safe") preserves meaningfully more signal.`,
    followUp: `The fixed-window implementation above re-weights a rolling window rather than the true infinite-memory expansion. What does truncating the weights at a fixed window cost you, and how would you check whether your window is long enough for the chosen d?`,
  },
  {
    id: "qr-features-20261102-rolling-rank-pct-self-inclusion",
    module: "features",
    title:
      "rolling().rank(pct=True) ranks each day against a window that includes itself -- is that a lookahead, and is it the feature you actually want?",
    difficulty: "core",
    question: `You build a feature as df["close"].rolling(252).rank(pct=True) to get "today's close as a percentile of its trailing year." A colleague flags it as a possible lookahead because the window ending at today technically includes today's own value in the percentile calculation. Is that actually a lookahead, and does including today's own value change what the feature means?`,
    thinking: `It's not a lookahead in the point-in-time sense -- a lookahead means using information from AFTER the timestamp you're claiming to know it at, and today's own close is legitimately known as of today's close, so including it violates nothing about causality or availability. What it does change is the feature's definition: percentile-of-trailing-252-including-today means today's value is being ranked partly against itself, which mechanically compresses the extremes a little, since today can never be more extreme than "tied with itself" at the boundary. The real question to ask isn't "is this a lookahead" (it isn't) but "do I want today ranked against the prior 252 days, or against itself plus the prior 251 days" -- those are two different, both valid feature definitions, and the second is what rolling(252).rank(pct=True) gives you by default, not a bug, just a choice worth making on purpose rather than by accident of pandas' default window alignment.`,
    answer: `It's not a point-in-time lookahead, since today's own close is genuinely known by today -- causality isn't violated. What changes is the feature's precise definition: including today ranks it partly against itself, slightly compressing how extreme a percentile can read, versus ranking today strictly against the prior 252 days. Both are legitimate features; the fix if you want the latter is ranking against a window of the prior 252 closes excluding today, not treating the default as broken.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
close = pd.Series(100 + np.cumsum(rng.normal(0, 1, 300)))

# default: today's percentile rank INCLUDES today's own value in the window
pct_including_today = close.rolling(252).rank(pct=True)

# alternative: rank today against only the PRIOR 252 days, excluding itself --
# a deliberately different definition, built from a window ending yesterday
prior_only = close.shift(1).rolling(252).rank(pct=True)

print(pct_including_today.iloc[-1], prior_only.iloc[-1])
# two different, both legitimate numbers -- pick the one your feature actually means to measure

# at a new record high, the two definitions diverge most: including itself
# caps out at 1.0 (tied for the max); excluding itself can also read 1.0 if
# today beats every one of the prior 252 days outright
new_high_case = pd.concat([close, pd.Series([close.max() + 10])], ignore_index=True)
print(new_high_case.rolling(252).rank(pct=True).iloc[-1])`,
    trap: `Reflexively "fixing" this by shifting the whole feature by one day because it sounds safer -- that solves a problem that doesn't exist (there's no lookahead) while silently changing what the feature measures, a real cost if the rest of your pipeline assumed the include-today definition.`,
    followUp: `If instead of rank(pct=True) you used a rolling z-score (value minus rolling mean, over rolling std) with the same window, does including today's own value in the mean and std create a meaningfully different self-referential effect than it does for rank?`,
  },
  {
    id: "qr-features-20261103-rolling-panel-no-groupby",
    module: "features",
    title:
      "Calling .rolling() directly on a multi-ticker panel sorted by (ticker, date) without groupby() blends the tail of one ticker's window into the next ticker's feature",
    difficulty: "warmup",
    question: `You have a long-format panel sorted by ticker then date, and you build a 5-day rolling mean with df["close"].rolling(5).mean() directly on the whole column, no groupby. The first few rows of every ticker after the first one look suspiciously smooth. What's wrong, and what's the one-line fix?`,
    thinking: `rolling() has no awareness of ticker boundaries at all -- it is purely a positional operation over whatever order the rows happen to be in, so a window of 5 rows ending at the 2nd row of ticker B's block is built from the last 3 rows of ticker A plus the first 2 rows of ticker B, blending two unrelated securities' prices into one meaningless average. This is easy to miss because the output still looks like plausible numbers (prices of similar magnitude blend into other plausible-looking prices), and it only visibly affects a handful of rows right at each ticker boundary, which can slip past a quick sanity check on a large panel. The fix is grouping by ticker before rolling, so the window resets at every boundary: df.groupby("ticker")["close"].rolling(5).mean(), which also then needs a result index aligned back correctly, since the groupby-rolling result carries a ticker level that a plain .rolling() call never adds.`,
    answer: `.rolling() operates purely on row position, with no idea where one ticker's data ends and the next begins, so a window spanning a boundary mixes both tickers' prices together -- wrong but plausible-looking for exactly the first (window-1) rows of every ticker after the first. Fix by grouping before rolling: df.groupby("ticker")["close"].rolling(5).mean(), which resets the window at every ticker boundary instead of sliding straight through it.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["A", "A", "A", "B", "B", "B"],
    "date": pd.date_range("2026-01-01", periods=3).tolist() * 2,
    "close": [10, 11, 12, 100, 101, 102],   # B is a completely different price level
})

# WRONG: rolling(3) ignores ticker boundaries entirely
panel["bad_roll"] = panel["close"].rolling(3).mean()
print(panel[["ticker", "close", "bad_roll"]])
# row 3 (B's first row) averages A's last two closes with B's first -- meaningless blend

# RIGHT: group by ticker so the window resets at each boundary
panel["good_roll"] = (
    panel.groupby("ticker")["close"].rolling(3).mean().reset_index(level=0, drop=True)
)
print(panel[["ticker", "close", "good_roll"]])
# B's first two rows are correctly NaN -- not enough same-ticker history yet`,
    trap: `Checking the rolling feature's output in the middle of a single ticker's block, where it happens to look completely fine, and never specifically inspecting the first (window-1) rows of every OTHER ticker, which is exactly where this bug lives.`,
    followUp: `If the panel were instead sorted by date-then-ticker (all tickers for Jan 1, then all tickers for Jan 2, ...) rather than ticker-then-date, would a plain .rolling() call be just as broken, more broken, or differently broken?`,
  },
  {
    id: "qr-features-20261104-time-since-event-decay",
    module: "features",
    title: "Converting an irregular event into a smooth 'time since' decay feature",
    difficulty: "core",
    question: `You want a feature that captures how recently a stock had an earnings surprise, decaying in relevance as time passes, to feed into a daily cross-sectional model. Earnings happen roughly once a quarter and your panel is daily. How do you turn "days since the last earnings surprise" into something your model can actually use well, instead of a raw day-count?`,
    thinking: `A raw integer day-count (0, 1, 2, ..., 89, then reset to 0) is a terrible feature on its own: it's unbounded, its scale is wildly different for a stock three days post-earnings versus eighty days post-earnings, and worse, it has a sawtooth discontinuity -- the model sees "89 days" and "0 days" as maximally FAR APART numerically right at the moment they should be treated as similar (both "stale, uninformative" states). The fix is to convert elapsed time into a bounded decay score via something like exp(-days_since / halflife), which maps 0 days to 1.0 (maximally fresh), decays smoothly and monotonically toward 0 as time passes, and never resets discontinuously -- the day right after a NEW earnings event just jumps back up to near 1.0, which is the actual economically meaningful behavior you want, rather than a raw counter wrapping back to zero. You pick the halflife to match how fast the market actually digests an earnings surprise (days to a couple weeks, not the full quarter), and that choice is itself worth sanity-checking empirically against how fast the signal's own predictive power decays.`,
    answer: `Don't feed a raw day-count into the model -- it's unbounded and has a discontinuous reset every time a new event occurs. Convert elapsed time into an exponential decay score, exp(-days_since_event / halflife), which is bounded in (0, 1], decays smoothly, and correctly treats "just had an event" as the same kind of state every time regardless of how long the PREVIOUS gap was. Choose the halflife empirically to match how fast the market actually prices in the event, not the full gap between events.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=120, freq="D")
events = pd.Series(False, index=dates)
events.iloc[[10, 95]] = True   # earnings-surprise days

event_dates = pd.Series(pd.NaT, index=dates)
event_dates[events] = dates[events]
event_dates = event_dates.ffill()           # carry the most recent event date forward

days_since = (pd.Series(dates, index=dates) - event_dates).dt.days.astype(float)
days_since[event_dates.isna()] = np.nan     # no prior event yet -- genuinely undefined

halflife = 10.0   # days -- calibrate against how fast this signal's IC actually decays
decay_score = np.exp(-days_since * np.log(2) / halflife)

print(decay_score.iloc[[9, 10, 11, 20, 94, 95, 96]].round(3).tolist())
# jumps back toward 1.0 right at each event, decays smoothly in between -- no sawtooth reset`,
    trap: `Checking the feature right after you build it on a window that only contains ONE event and concluding it "decays fine" -- the bug that matters is the discontinuity exactly AT the next event boundary, which a single-event test window can't show you.`,
    followUp: `If two earnings events for the same stock happened only 3 days apart (an earnings restatement following the original release), would this decay formula handle that gracefully, or does it need an explicit rule for overlapping decay windows?`,
  },
  {
    id: "qr-features-20261105-cross-sectional-rank-ties-halted-names",
    module: "features",
    title: "Cross-sectional rank(pct=True) tie-breaking on a day with many halted names compresses a factor's effective dispersion",
    difficulty: "core",
    question: `You build a daily cross-sectional rank feature with df.groupby("date")["momentum"].rank(pct=True). On a day where 200 of 3,000 names are halted and report a flat (zero) return, all 200 tie on the momentum factor. How does pandas's default tie-handling affect their ranks, and why can that quietly weaken the feature on exactly the days you'd most want it to behave normally for the other 2,800 names?`,
    thinking: `rank()'s default method is "average": every value in a tied group gets the mean of the ranks that group would occupy under any arbitrary tie-break, so 200 names tied for ranks 1,401 through 1,600 all get the identical rank 1,500.5, squeezed into one point instead of spread across the range they'd occupy. This barely disturbs the OTHER 2,800 names' relative order, but it means a cross-sectional model's design matrix has 200 rows with an IDENTICAL feature value that day, silently shrinking that row's information content and distorting anything downstream that assumes rank values are roughly spread out -- a rank-IC calculation sees artificially reduced variance from the halted block, and a decile-sort construction can dump all 200 into the same bucket as an artifact of the tie, not because they're genuinely similar. There's no real information to break the tie WITH, so the fix isn't artificial tie-breaking -- it's being deliberate: exclude halted names from that day's cross-section entirely, since a halted name's momentum reading isn't comparable information to begin with, rather than letting silent tie-averaging decide their contribution by accident.`,
    answer: `rank(pct=True)'s default "average" method assigns every tied value the mean of the ranks it would span, so 200 halted names tied at zero return all get the identical percentile score -- collapsing them to one point, with no error or warning. That's harmless for a handful of accidental ties but becomes a real distortion when a market-wide halt ties 200 names at once, silently feeding a downstream model or decile-sort 200 identical, uninformative rows that day. Exclude halted names from the day's cross-section explicitly rather than let the tie-handling default decide their contribution.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "date": ["2026-11-05"] * 6,
    "ticker": ["A", "B", "C", "D", "E", "F"],
    "momentum": [0.03, -0.01, 0.0, 0.0, 0.0, 0.05],   # C, D, E halted: tied at exactly 0
    "halted": [False, False, True, True, True, False],
})

# WRONG: ranking everyone together hides that three rows carry zero real information
panel["rank_pct_naive"] = panel.groupby("date")["momentum"].rank(pct=True)
print(panel[["ticker", "momentum", "rank_pct_naive"]])
# C, D, E all land on the identical percentile -- a tie, not a real measurement

# RIGHT: exclude halted names from the day's cross-section before ranking
active = panel.loc[~panel["halted"]].copy()
active["rank_pct_clean"] = active.groupby("date")["momentum"].rank(pct=True)
print(active[["ticker", "momentum", "rank_pct_clean"]])
# halted names get no rank at all this day -- explicit and honest, not silently averaged`,
    trap: `Noticing several names share the same rank and assuming it's a harmless, rare coincidence worth ignoring, rather than checking whether the ties are concentrated in exactly the subset of names (halted, newly listed, thinly traded) whose factor reading that day isn't real information to begin with.`,
    followUp: `If instead of excluding halted names you used rank(method="first") to force a strict ordering among the tied zeros, what would that actually encode about those three names, and is that a defensible signal or pure noise dressed up as a decision?`,
  },
  {
    id: "qr-features-20261106-12-1-momentum-skip-month",
    module: "features",
    title: "12-1 momentum: why skip the most recent month, and how to build the skip without lookahead",
    difficulty: "hard",
    question: `The classic academic momentum factor uses the trailing 12-month return but deliberately SKIPS the most recent month (a "12-1" or "t-12 to t-1" formation), rather than just using the full trailing 12-month return ending today. Why is the skip there, and how do you implement it in pandas without accidentally reintroducing the very effect you're trying to exclude?`,
    thinking: `Distinguish two return-persistence regimes at different horizons. Over roughly three to twelve months, past winners tend to keep winning, genuine momentum, the thing you want. Over the most recent month the opposite dominates: short-term reversal, partly mechanical and partly behavioral. A plain trailing twelve-month return blends both effects, and the reversal component partially cancels the momentum signal, diluting it. Skipping the most recent month removes the reversal-contaminated part while keeping the eleven months of genuine momentum. The implementation trap: naively subtracting a separately computed one-month return from a separately computed twelve-month return gets the algebra wrong. The clean way is a ratio of two past prices, roughly one month ago over roughly twelve months ago, minus one, so today's price never enters the formation return at all.`,
    answer: `Trailing twelve-month returns blend genuine three to twelve month momentum with short-term reversal over the most recent month, which is largely mechanical mean-reversion that partially cancels the momentum signal if included. Skipping the most recent month removes the reversal-contaminated piece while keeping the momentum. Implement it as a ratio of two shifted past prices, roughly one month ago over roughly twelve months ago, minus one, so the formation return uses only prices from before the most recent month.`,
    python: `import pandas as pd

price = pd.Series(range(100, 400), dtype=float)   # placeholder daily close series

# WRONG instinct: full trailing 12-month return including the most recent
# month bakes in short-term reversal, diluting the momentum signal
naive_12m = price.pct_change(252)

# RIGHT: 12-1 momentum -- return from (t - 12 months) to (t - 1 month),
# skipping the most recent ~21 trading days entirely
days_per_month = 21
formation_12_1 = price.shift(days_per_month) / price.shift(12 * days_per_month) - 1.0

# formation_12_1 never touches today's price, so it cannot leak into
# whatever forward return you label it against
forward_return = price.pct_change(21).shift(-21)   # the label, computed separately
print(formation_12_1.tail(3))
print(forward_return.tail(3))`,
    trap: `Computing the skip by taking the full 12-month return and literally subtracting the most recent month's return, which looks equivalent algebraically but is NOT -- returns don't subtract that way across different compounding periods, and this approach is also easy to get backwards. Build the skip directly from two shifted price levels instead of algebraically combining two already-computed returns.`,
    followUp: `If you ran this same 12-1 formation on a small-cap universe instead of large-caps, would you expect the optimal skip window to still be about 1 month, or does the right skip length depend on how fast the specific universe's short-term reversal decays?`,
  },
  {
    id: "qr-features-20261107-interaction-reintroduces-exposure",
    module: "features",
    title: "An interaction feature built from two already-neutralized signals can quietly reintroduce the very exposure neutralization was supposed to remove",
    difficulty: "hard",
    question: `You have a value signal and a momentum signal, each cross-sectionally z-scored and sector-neutralized separately, so neither one carries a net sector bet by construction. You build an interaction feature as value_z times momentum_z to capture "cheap AND improving" stocks together. Does the interaction feature inherit that sector-neutral property automatically, and if not, why not?`,
    thinking: `Neutralizing a signal removes its FIRST moment within each group -- a sector-demeaned z-score has mean zero within every sector, by construction -- but multiplying two mean-zero variables together does not generally produce another mean-zero variable, because the product's expectation involves the covariance between the two signals within that sector, not just their individual means. If value and momentum happen to covary positively within one particular sector (say, a sector where cheap names also tend to be the ones improving), the interaction term picks up a positive mean specifically in that sector even though both inputs individually average to zero there -- and that nonzero sector mean is exactly the kind of sector tilt the original neutralization was built to eliminate. The fix is to neutralize the interaction feature itself, AFTER constructing it, rather than assuming neutrality is inherited from its ingredients.`,
    answer: `No -- neutralizing two signals separately only guarantees each one has zero sector mean individually; it says nothing about their cross-moment. If value and momentum covary differently across sectors, their product can have a nonzero mean within a sector even though both inputs average to zero there, reintroducing a sector tilt. Re-neutralize the interaction feature itself after construction rather than assuming the inputs' neutrality carries through the multiplication.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
n_per_sector = 200
sectors = ["Tech", "Energy"]

rows = []
for sec in sectors:
    value_z = rng.normal(0, 1, n_per_sector)
    # in Tech, value and momentum happen to covary positively; in Energy, negatively --
    # both individual z-scores still average to ~0 within each sector
    corr_sign = 1.0 if sec == "Tech" else -1.0
    momentum_z = corr_sign * 0.6 * value_z + rng.normal(0, 0.8, n_per_sector)
    rows.append(pd.DataFrame({"sector": sec, "value_z": value_z, "momentum_z": momentum_z}))

df = pd.concat(rows, ignore_index=True)
df["interaction"] = df["value_z"] * df["momentum_z"]

sector_means = df.groupby("sector")[["value_z", "momentum_z", "interaction"]].mean()
print(sector_means)
# value_z and momentum_z sector means are both ~0 as designed, but
# "interaction" has a sizeable nonzero mean of OPPOSITE sign in each sector --
# a sector bet hiding inside a feature built from two sector-neutral inputs

# RIGHT: re-demean the interaction feature itself, sector by sector
df["interaction_neutral"] = df["interaction"] - df.groupby("sector")["interaction"].transform("mean")
print(df.groupby("sector")["interaction_neutral"].mean())  # now ~0 in both sectors`,
    trap: `Checking only that the two INPUT signals pass a sector-neutrality test and concluding any feature built from them is safe -- neutrality is not closed under multiplication, and this exact failure mode is easy to miss because each ingredient individually looks perfectly clean.`,
    followUp: `Would adding (rather than multiplying) two sector-neutral signals have the same problem, or does addition behave differently here because it only involves first moments, not a cross moment?`,
  },
  {
    id: "qr-features-20261108-groupby-transform-vs-apply-alignment",
    module: "features",
    title: "groupby().transform() vs groupby().apply() for a per-sector cross-sectional z-score: one guarantees the output re-aligns to df's original row order, the other doesn't",
    difficulty: "core",
    question: `You compute a per-sector, per-day z-score of a factor two ways: a groupby(...).transform(lambda x: (x - x.mean()) / x.std()) and a groupby(...).apply(lambda x: (x - x.mean()) / x.std()). On most days they give identical numbers in a different shape. Under what condition can the apply() version come back in an order that no longer lines up with df's original rows if you grab its .values directly, and why doesn't transform() have that problem?`,
    thinking: `transform() is contract-bound to return something the same length and in the same original row order as the input column, so assigning its result straight into a new column always just works regardless of how groupby split things up internally. apply() has no such guarantee: when the function returns a Series per group, pandas concatenates those group results in GROUP order (sorted by group key), each sub-indexed by the original row positions WITHIN that group -- so the result's index is still correct for an index-aligned assignment, but grabbing its raw .values silently inherits whatever order groupby's internal sorting produced, not df's original row order. Any sector alphabetically before another (say "Energy" before "Tech") ends up first in apply()'s output regardless of where those rows actually sat in df.`,
    answer: `transform() always returns a result the same shape and original index order as the input, so df["z"] = grouped.transform(...) is always safe. apply() returns one Series per group, concatenated in groupby's own sorted-by-key order; its result index is still valid for index-aligned assignment (df["z"] = grouped.apply(...) works via index alignment), but grabbing .values directly silently adopts that reordered sequence instead of df's original row order, scrambling any column assigned that way.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-01-02"] * 4,
    "sector": ["Tech", "Energy", "Tech", "Energy"],  # not sorted by sector
    "factor": [1.0, 5.0, 3.0, 7.0],
})

# RIGHT: transform always comes back in df's original row order
df["z_transform"] = df.groupby(["date", "sector"])["factor"].transform(
    lambda s: (s - s.mean()) / s.std()
)

# apply()'s result index is still correct for index-aligned assignment...
z_apply = df.groupby(["date", "sector"])["factor"].apply(
    lambda s: (s - s.mean()) / s.std()
)
df["z_apply_aligned"] = z_apply.droplevel(["date", "sector"])  # safe: aligns by index

# ...but its raw .values is in groupby's SORTED-BY-SECTOR order (Energy, Energy,
# Tech, Tech), not df's original row order (Tech, Energy, Tech, Energy)
print("z_apply.values would scramble df's rows if assigned directly:", z_apply.values)
print(df[["sector", "factor", "z_transform", "z_apply_aligned"]])`,
    trap: `Calling .reset_index(drop=True) on apply()'s result "to clean it up" before assigning it -- that discards the very index that made correct alignment possible, turning a safe assignment into exactly the scrambled .values case the fix was supposed to avoid.`,
    followUp: `If the aggregation function returns a SCALAR per group instead of a Series (just the group's mean, say), does transform() still broadcast that single value back to every row in the group, or does the shape-preservation argument stop applying?`,
  },
  {
    id: "qr-features-20261109-permutation-importance-within-date",
    module: "features",
    title: "Permutation importance for a cross-sectional feature: shuffle within date, not globally across the stacked panel",
    difficulty: "core",
    question: `You want to measure a feature's importance to a cross-sectional ranking model by permutation importance: shuffle the feature's values and see how much the model's rank-IC degrades. A teammate shuffles the feature column globally across the whole stacked (date, ticker) panel. Why does that overstate the feature's true importance, and what should you shuffle instead?`,
    thinking: `A globally-shuffled feature doesn't just destroy the feature's relationship to the LABEL, it also destroys its relationship to every OTHER feature and to the cross-sectional distribution it's being ranked against on any given day, including swapping values across completely different dates with different volatility regimes and universes -- so some of the measured IC degradation comes from breaking cross-sectional structure the model never actually depended on, not just from removing the feature's genuine predictive content. Shuffling WITHIN each date (permuting only among the tickers present that day) breaks the feature's relationship to the label while preserving the date's own cross-sectional distribution, universe membership, and correlation structure with other features, isolating the damage to exactly the thing permutation importance is supposed to measure.`,
    answer: `Shuffle within each date (permuting the feature only among that day's tickers), not globally across the whole stacked panel. A global shuffle also scrambles the feature across different dates' volatility regimes and universes, so some of the measured IC drop comes from breaking cross-sectional structure the model never relied on, inflating the apparent importance. A within-date shuffle isolates the damage to the feature's actual predictive link to the label.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(3)
df = pd.DataFrame({
    "date": np.repeat(["2026-01-02", "2026-01-05"], 4),
    "ticker": ["A", "B", "C", "D"] * 2,
    "feature": rng.normal(size=8),
})

# WRONG: global shuffle mixes values across dates with different
# cross-sectional scales/universes -- not what the model actually sees
df["feature_shuffled_global"] = rng.permutation(df["feature"].values)

# RIGHT: shuffle only within each date's own group of tickers,
# preserving each day's cross-sectional structure
df["feature_shuffled_by_date"] = (
    df.groupby("date")["feature"].transform(lambda s: rng.permutation(s.values))
)

print(df)`,
    trap: `Thinking a global shuffle is "more random" and therefore a stricter, more conservative test -- it's not more conservative, it's testing a different and less relevant null hypothesis (destroying cross-date structure the model never used), which systematically makes every feature look more important than a within-date shuffle would.`,
    followUp: `If the model is a time-series (not cross-sectional) model that predicts one ticker's own future return from its own past features, does "shuffle within date" even make sense, or does the distinction need to be redefined around shuffling within ticker instead?`,
  },
  {
    id: "qr-features-20261110-decouple-mean-vol-windows",
    module: "features",
    title: "A rolling z-score ties the mean-estimation window to the vol-scaling window -- why decoupling them (long window for the mean, short for the vol) often works better",
    difficulty: "hard",
    question: `You're building a rolling cross-sectional z-score: (feature - rolling_mean) / rolling_std, both computed over the same 60-day window. In a sudden vol spike, the z-scores blow out and stay elevated for weeks even after the spike passes. A teammate suggests just shortening the window to react faster. What actually goes wrong with that fix, and what's the better structural change?`,
    thinking: `The mean and the standard deviation are estimating two different things with two different natural timescales -- the mean is tracking the feature's slow-moving central tendency, which genuinely benefits from a longer window because a longer window averages out more noise around a number that doesn't move fast, while the standard deviation is tracking current DISPERSION, specifically current vol regime, which can change abruptly (a vol spike) and needs to react quickly to avoid staying stale. Tying both to the same 60-day window forces a single bad compromise -- shortening it to help the vol estimate react faster also shortens the mean estimate, making the mean itself noisier and more reactive to short-term swings, which is the wrong direction for a quantity that should be stable. The better fix recognizes these are separable estimation problems and gives them separate windows -- a long window (or even an expanding one) for the mean, a short, fast-reacting window (or an EWMA with a short halflife) for the vol -- so the vol estimate adapts quickly to the regime change without dragging the mean's stability down with it.`,
    answer: `Shortening the single shared window helps the vol estimate react faster but also makes the mean estimate noisier, which is the wrong tradeoff -- the mean should be stable and slow-moving, while vol genuinely needs to react fast to regime changes. The fix is decoupling the two: use a long (or expanding) window to estimate the mean, and a short, fast-reacting window or EWMA for the vol used in the denominator, so each is estimated on the timescale that actually matches what it's tracking.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(7)
feature = pd.Series(rng.normal(0, 1, 300))
feature.iloc[150:160] += rng.normal(0, 6, 10)  # inject a short vol spike

# WRONG: one shared 60-day window drives both mean and vol
mean_60 = feature.rolling(60).mean()
std_60 = feature.rolling(60).std()
z_coupled = (feature - mean_60) / std_60

# RIGHT: long window for the slow-moving mean, short EWMA for fast-reacting vol
mean_long = feature.rolling(120, min_periods=60).mean()
vol_fast = feature.ewm(halflife=10).std()
z_decoupled = (feature - mean_long) / vol_fast

print("z stays elevated longer after the spike (coupled): ", z_coupled.iloc[160:170].abs().mean().round(2))
print("z recovers faster after the spike (decoupled):     ", z_decoupled.iloc[160:170].abs().mean().round(2))`,
    trap: `Assuming "shorter window = more responsive = strictly better" -- responsiveness is only good for the quantity that SHOULD move fast (vol); applying the same logic to the mean trades away stability it actually needs, so the fix isn't "shorter," it's "different windows for different jobs."`,
    followUp: `If you used an EWM halflife for the vol instead of a fixed short rolling window, how would you choose the halflife, and what's the tradeoff between a halflife short enough to catch the spike quickly versus one that makes the z-score itself noisy day to day?`,
  },
  {
    id: "qr-features-20261111-winsorize-global-vs-per-date",
    module: "features",
    title: "Winsorizing a cross-sectional feature globally across history, instead of per-date, lets one volatile regime set the clipping bounds for every other day",
    difficulty: "core",
    question: `You winsorize (clip extreme values to a percentile cutoff, rather than deleting them, so outliers are tamed without losing the row) a raw factor at the 1st/99th percentile before z-scoring it cross-sectionally each day. You compute those percentile cutoffs once, over the entire multi-year panel. A teammate says this is backwards. What's the actual bug, and does it show up as a lookahead problem or something else?`,
    thinking: `There are two separate issues bundled together here, and it's worth untangling them. The one that jumps out first is lookahead: computing a global percentile over the WHOLE history (including future dates) and using it on an early date is a point-in-time violation, since on that early date those future values weren't observable yet. But even if you fixed that by only using trailing history, there's a second, independent bug -- a single global cutoff (even a trailing one) gets dominated by whichever period in that history was most volatile. A crash month with huge raw factor swings sets a wide clipping band that then gets applied to calm months too, under-winsorizing them relative to what their own day's cross-section would call "extreme." The right fix clips PER DATE, against that day's own cross-sectional distribution, so the clipping bound adapts to each day's own dispersion instead of inheriting one from whichever day happened to be wildest.`,
    answer: `Computing the percentile cutoffs over the full history is a lookahead if any future dates are included, but the deeper bug survives even with trailing-only data: a single global cutoff gets set by whichever period was most volatile, so it under-winsorizes calm periods and over-winsorizes relative to their own day's actual dispersion. The fix is to winsorize per date, against that day's own cross-sectional distribution, so the clipping bound adapts to each day instead of being inherited from one dominant regime.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2026-01-01", periods=5)
tickers = [f"T{i}" for i in range(50)]
panel = pd.DataFrame(
    {d: rng.normal(0, 1 if i != 2 else 8, size=50) for i, d in enumerate(dates)},  # one volatile day
    index=tickers,
).T  # rows = dates, cols = tickers

# WRONG: one global clip bound for the whole panel, set by the volatile day's wide tails
lo_g, hi_g = panel.stack().quantile([0.01, 0.99])
wrong = panel.clip(lower=lo_g, upper=hi_g, axis=0)

# RIGHT: clip each date against that date's own cross-section
right = panel.apply(lambda row: row.clip(*row.quantile([0.01, 0.99])), axis=1)

calm_day = dates[0]
print("calm day's own 1st/99th pct:", panel.loc[calm_day].quantile([0.01, 0.99]).round(2).tolist())
print("global bound applied instead:", [round(lo_g, 2), round(hi_g, 2)])
# the global bound is much wider than the calm day's own distribution needs -- it barely clips anything that day`,
    trap: `Fixing only the lookahead half of the bug (switching to a trailing, expanding-window global percentile) and declaring it solved -- that removes the point-in-time violation but keeps a single dominant-regime cutoff bleeding into every other day's winsorization.`,
    followUp: `If one date has very few names (an early period with a small universe), is per-date winsorization at the 1st/99th percentile still well-defined, and what would you do differently on a day with only 20 names in the cross-section?`,
  },
  {
    id: "qr-features-20261112-time-based-vs-count-rolling",
    module: "features",
    title: "Rolling window by row count vs by calendar time",
    difficulty: "core",
    question: `You write price.rolling(20).mean() to build a 20-day moving-average feature. The ticker had a 3-day trading halt last month, and your data only has rows for days it actually traded. Is this a "last 20 calendar days" average or something else, and does the halt change what the feature actually computes?`,
    thinking: `Start from what rolling(20) literally counts: ROWS in your dataframe, not calendar days. Pandas has no idea a halt happened -- it just grabs whichever 20 rows are physically present and averages them. Right after the halt, those 20 rows span 23 calendar days instead of 20, so the feature quietly becomes a longer, more sluggish average exactly when the gap happened, while still being labeled "20-day" everywhere downstream. That's fine if what you actually want is "the last 20 observations, whatever calendar span that takes" -- true for most liquid names most of the time. But if the feature's economic meaning depends on a FIXED calendar horizon (matching an options expiry, or comparing across tickers with different halt histories), count-based and time-based windows diverge, and you need pandas' offset-string rolling ("20D") against a sorted DatetimeIndex instead, which asks "how many rows fall in the last 20 calendar days" and can return fewer than 20 right after a gap.`,
    answer: `rolling(20) counts rows, not days: it averages whichever 20 observations are present, so after a gap (halt, missing print, holiday) those 20 rows actually span more than 20 calendar days while still being labeled a "20-day" average. A genuine calendar-time window needs a sorted DatetimeIndex and rolling("20D"), which includes however many rows fall in the trailing 20 calendar days -- fewer right after a gap, not stretched further back. Use count windows for "last n observations" and time windows when a fixed calendar horizon actually matters.`,
    python: `import pandas as pd
import numpy as np

# daily closes with a 3-day gap (simulated trading halt) removed from the index
dates = pd.date_range("2026-01-01", periods=30, freq="D")
dates = dates.delete([10, 11, 12])  # drop 3 consecutive days -- the halt
prices = pd.Series(np.linspace(100, 115, len(dates)), index=dates)

# WRONG framing: calling this "the 20-calendar-day average" -- it isn't one
count_based = prices.rolling(20).mean()

# RIGHT: an actual 20-calendar-day window needs the offset string + DatetimeIndex
time_based = prices.rolling("20D").mean()

check_date = dates[dates.get_indexer([pd.Timestamp("2026-01-25")], method="nearest")[0]]
window_rows_count = prices.loc[:check_date].tail(20)
print("count-based window spans (days):", (window_rows_count.index[-1] - window_rows_count.index[0]).days)
# -> more than 19 days once the gap falls inside the trailing 20 rows

window_rows_time = prices.loc[:check_date].loc[check_date - pd.Timedelta("20D"):check_date]
print("time-based window actual row count:", len(window_rows_time))
# -> fewer than 20 rows right after the gap, because rolling("20D") only counts
#    what's actually present in the last 20 calendar days`,
    trap: `Assuming rolling(20) already means "20 trading days" just because the index happens to be dates -- it means 20 ROWS regardless of what the index is, so it silently drifts whenever rows are missing. The opposite mistake is assuming rolling("20D") always returns exactly 20 rows -- it returns however many rows actually fall in that calendar span, which can quietly shrink your effective sample size (and increase estimator noise) right after any gap.`,
    followUp: `If you groupby a stacked multi-ticker panel and want a true calendar-time rolling window per ticker (not per row), what do you need to change about how the DatetimeIndex is set up for rolling("20D") to work correctly inside a groupby?`,
  },
  {
    id: "qr-features-20261113-rank-before-after-universe-filter",
    module: "features",
    title: "Computing a cross-sectional rank before vs after dropping names with insufficient history changes every other name's rank value",
    difficulty: "core",
    question: `You compute rank(pct=True) across the day's full universe, then separately drop newly-listed names that don't have enough history for a 252-day lookback feature. A teammate instead drops those names first, then ranks. Both seem reasonable -- do they give the same feature?`,
    thinking: `A cross-sectional percentile rank is defined relative to whatever population it's computed over -- it's a RELATIVE statistic, not a property of one name in isolation, so the order of "filter" and "rank" is not interchangeable even though both operations individually look harmless. Ranking first, over the full universe, then dropping some names afterward keeps every surviving name's rank exactly as it was among the larger population. Filtering first, then ranking only the smaller surviving population, recomputes every single percentile from scratch over a different denominator -- a name that was at the 80th percentile of 3000 names can land somewhere else entirely once ranked among only the 2800 that passed the history filter, even though its own raw signal value never changed. Neither order is "wrong" in the abstract, but they are DIFFERENT features, and mixing the two inconsistently across a pipeline's history is itself a source of subtle non-stationarity.`,
    answer: `No -- percentile rank is relative to the population it's computed over, so filtering before ranking recomputes every surviving name's percentile against a smaller denominator, while ranking before filtering just truncates the already-computed ranks. A name's rank can shift meaningfully between the two approaches even though its underlying raw signal value never changed. Pick one order deliberately and apply it consistently, since switching between them mid-history silently changes what the feature means.`,
    python: `import pandas as pd

raw = pd.Series([5, 1, 9, 3, 7, 2], index=["A", "B", "C", "D", "E", "F"])
has_enough_history = pd.Series(
    [True, True, True, False, True, True], index=raw.index
)  # D is too new

# order 1: rank over the FULL universe, then drop
rank_then_filter = raw.rank(pct=True)[has_enough_history]

# order 2: drop first, then rank only the survivors
filter_then_rank = raw[has_enough_history].rank(pct=True)

print("rank-then-filter:\\n", rank_then_filter.sort_index())
print("filter-then-rank:\\n", filter_then_rank.sort_index())
# every surviving name's percentile differs between the two -- same raw
# values, different ranks, because the population being ranked against changed`,
    trap: `Assuming the two orders must agree because "the same six raw numbers go in either way" -- the trap is forgetting that percentile rank is defined relative to the CURRENT population, so removing even one name before ranking changes the denominator for everyone else, not just for the removed name.`,
    followUp: `If you instead used a z-score (mean/std) rather than a rank, would filter-before-vs-after still matter, and why or why not?`,
  },
  {
    id: "qr-features-20261114-residual-momentum",
    module: "features",
    title: "Residual momentum: orthogonalizing price momentum against beta before using it as a standalone feature",
    difficulty: "hard",
    question: `Your desk's 12-1 month momentum factor has been showing up as mostly a bet on high-beta names during risk-on months. How would you build a momentum feature that isn't just relabeled beta exposure, and what's the mechanism?`,
    thinking: `When a factor you built to capture one thing (price persistence) turns out to load heavily on another thing you didn't intend (market beta), the fix is the same orthogonalization trick used for sector and size neutralization, just against a different exposure: regress each name's trailing return on its beta (or on the market return over the same window) and keep the RESIDUAL as your feature instead of the raw return. The residual is, by construction, the part of the trailing performance that beta doesn't explain -- stock-specific persistence, which is closer to what you actually wanted momentum to measure. This doesn't eliminate the need for downstream sector/size neutralization too; it specifically targets the beta contamination, and you should check whether the residualized version still shows the same cross-sectional IC as raw momentum, weaker, or stronger, since that tells you how much of the raw signal's historical edge was actually just beta timing in disguise.`,
    answer: `Regress trailing 12-1 month return on beta (or market return over the same window) cross-sectionally, and use the residual as the feature instead of the raw return. That residual is stock-specific performance with the beta component removed, so it stops rewarding "just held high-beta names during a rally," and should be re-tested for IC against the raw version to see how much of the original signal was beta in disguise.`,
    python: `import numpy as np
import pandas as pd

# one date's cross-section: trailing 12-1 month return and each name's beta
df = pd.DataFrame({
    "ticker": ["AAPL", "TSLA", "KO", "NVDA", "PG"],
    "mom_12_1": [0.18, 0.55, 0.02, 0.62, 0.03],
    "beta": [1.1, 2.0, 0.5, 1.8, 0.4],
})

# fit momentum ~ beta cross-sectionally -- one feature, so this is just
# the closed-form OLS slope/intercept, no modeling library needed
x = df["beta"].to_numpy()
y = df["mom_12_1"].to_numpy()
slope, intercept = np.polyfit(x, y, deg=1)

# the residual is the momentum NOT explained by beta -- this is the feature
df["mom_predicted_by_beta"] = intercept + slope * df["beta"]
df["residual_momentum"] = df["mom_12_1"] - df["mom_predicted_by_beta"]

print(df[["ticker", "mom_12_1", "beta", "residual_momentum"]])
# TSLA and NVDA's huge raw momentum shrinks once their high beta is
# priced in -- what's left is what beta alone didn't already explain`,
    trap: `Running this regression with the SAME window used to estimate beta itself without checking for circularity -- if beta was estimated using data through today and momentum covers the same window, the residual can end up more sensitive to beta-estimation noise than to any real stock-specific signal, especially for short lookbacks.`,
    followUp: `Would you expect residual momentum's IC to be higher or lower than raw momentum's IC on average, and why might the desk still care about raw momentum separately?`,
  },
  {
    id: "qr-features-20261115-sequential-vs-joint-neutralization",
    module: "features",
    title: "Neutralizing a factor against sector first, then market cap, isn't the same as one joint regression on both -- unless you partial cap against sector too",
    difficulty: "hard",
    question: `You neutralize a value factor against sector first (regress out sector dummies, keep the residual), then neutralize that residual against market cap (regress out cap, keep the residual again). A colleague instead runs ONE regression with both sector dummies and market cap as regressors simultaneously. Do these two approaches give the same residual, and does it matter which you use?`,
    thinking: `This is the kind of question where the honest answer is "it depends on exactly how you do each step," and the gap between the two sequential steps is where people get tripped up. If sector and market cap are correlated -- biotech skews small, utilities and banks skew large, that's realistic -- then naively regressing the sector-residual against the RAW market cap column in step two is not the same as one joint regression with both sector dummies and cap included together. The joint regression finds the coefficient on cap only after already accounting for sector's effect on cap itself (this is the Frisch-Waugh-Lovell theorem); the naive sequential version never does that second part, so it ends up attributing some of sector's effect to cap. To make the two steps actually agree with the joint regression, you'd need to also regress cap on sector first and use THAT residual as your step-two regressor, not raw cap.`,
    answer: `No, they're generally not the same, and the gap matters whenever the control variables are themselves correlated. By the Frisch-Waugh-Lovell theorem, a joint regression's coefficient on cap equals what you'd get from a two-step version only if, in step two, you regress the factor's sector-residual against CAP'S sector-residual -- not raw cap. Skipping that extra partialling step lets cap's coefficient silently absorb some of sector's effect, producing a residual that differs from the joint regression's.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 500
sector = rng.choice(["bio", "bank", "tech"], size=n)
sector_dummies = pd.get_dummies(sector, drop_first=True).astype(float).to_numpy()

# bake in correlation between sector and cap: bio skews small, bank skews large
cap_base = {"bio": -1.0, "bank": 1.0, "tech": 0.0}
mcap = np.array([cap_base[s] for s in sector]) + rng.standard_normal(n) * 0.5
factor = 0.4 * mcap + rng.standard_normal(n)  # factor genuinely correlated with cap

X_joint = np.column_stack([sector_dummies, mcap, np.ones(n)])
beta_joint, *_ = np.linalg.lstsq(X_joint, factor, rcond=None)
resid_joint = factor - X_joint @ beta_joint

# naive sequential: residualize on sector, then regress that against RAW cap
X_sector = np.column_stack([sector_dummies, np.ones(n)])
sector_resid = factor - X_sector @ np.linalg.lstsq(X_sector, factor, rcond=None)[0]
beta_naive = np.polyfit(mcap, sector_resid, deg=1)
resid_naive = sector_resid - np.polyval(beta_naive, mcap)

print("max abs difference, naive vs joint:", np.max(np.abs(resid_naive - resid_joint)))
# nonzero -- the two residuals disagree because mcap was never
# partialled against sector before entering the second step`,
    trap: `Assuming any sequence of single-variable regressions that removes all the same control variables must end up in the same place as one multiple regression -- order and correlation between the controls both matter, and the only way to guarantee equivalence is to partial each new control against everything already removed, not just hand it the raw column.`,
    followUp: `If sector and market cap were perfectly uncorrelated in your universe, would naive sequential and joint regression agree?`,
  },
  {
    id: "qr-features-20261116-ratio-winsorize-independent-vs-direct",
    module: "features",
    title: "Winsorizing a ratio feature's numerator and denominator independently, then dividing, doesn't bound the resulting ratio the way winsorizing the ratio directly would",
    difficulty: "core",
    question: `You're building a valuation ratio feature, something like earnings divided by price. A teammate winsorizes the earnings column at the 10th/90th percentile, separately winsorizes the price column at the 10th/90th percentile, and THEN divides to get the ratio. You instead winsorize the ratio itself after computing it on raw inputs. Do these two approaches give you the same protection against outliers?`,
    thinking: `Winsorizing is a clipping operation on a single distribution, and clipping two different distributions separately gives you no guarantee about what happens to a new quantity built by combining them. If earnings and price are winsorized independently, an extreme combination -- a clipped-small earnings value paired with a clipped-small price value -- can still produce a ratio far outside what you'd get from winsorizing the ratio's own distribution directly, because the correlation structure between numerator and denominator gets ignored entirely. You're bounding two marginals, not the thing you actually care about. The safer default is almost always to compute the ratio first on raw inputs, then winsorize that one resulting distribution directly, since that's the quantity whose tails you're actually trying to control.`,
    answer: `No -- winsorizing the numerator and denominator separately only bounds each one's own marginal distribution, not the ratio's distribution, so the resulting ratio can still land far out in the tail, especially when the denominator is itself small. Compute the ratio on raw inputs first, then winsorize the ratio's own distribution directly if that's the quantity you actually need bounded.`,
    python: `import pandas as pd

earnings = pd.Series([1.0, 2.0, 0.05, 3.0, 1.5])
price = pd.Series([50.0, 60.0, 0.08, 70.0, 55.0])  # one near-zero price

def winsorize(s, lower=0.1, upper=0.9):
    lo, hi = s.quantile([lower, upper])
    return s.clip(lo, hi)

# WRONG: clipping each input separately, then dividing -- the near-zero
# price row still produces a wild ratio because clipping never saw the ratio
earnings_w = winsorize(earnings)
price_w = winsorize(price)
ratio_from_clipped_inputs = earnings_w / price_w
print(ratio_from_clipped_inputs)

# RIGHT: build the ratio on raw inputs first, winsorize the ratio itself
raw_ratio = earnings / price
ratio_clipped_directly = winsorize(raw_ratio)
print(ratio_clipped_directly)`,
    trap: `Believing that because both inputs are "safely" winsorized, the output must be safe too -- clipping doesn't compose through division, so two individually tame distributions can still combine into an extreme one.`,
    followUp: `What changes if the denominator can legitimately be exactly zero or negative, like a company with negative earnings?`,
  },
  {
    id: "qr-features-20261117-hampel-filter",
    module: "features",
    title: "Hampel filter: a rolling-median-based outlier flag that doesn't need a fixed global threshold",
    difficulty: "core",
    question: `You want to flag outliers in a feature using a rolling window instead of one full-sample MAD z-score (which can't run online and gets dominated by regime shifts). What's the Hampel filter, and why might it behave better than a rolling mean +/- k*std band?`,
    thinking: `A rolling mean and rolling std are themselves corrupted by the very outliers you're trying to catch -- one huge spike drags the rolling mean toward it and inflates the rolling std, which can mask the next few points or flag ordinary ones as the window slowly recovers. The Hampel filter instead centers each window on the rolling MEDIAN, which barely moves for a single extreme value, and scales deviations by the rolling MAD times 1.4826 (the constant that makes MAD a consistent estimator of std under a normal distribution), flagging a point if it's more than k scaled-MADs from the local median. Because both the center and the scale are robust statistics, one bad tick doesn't drag the threshold toward itself the way a mean/std band would.`,
    answer: `The Hampel filter flags a point as an outlier if it's more than k times the rolling MAD away from the rolling median, instead of k times the rolling std away from the rolling mean. Median and MAD are robust to a single extreme value, so one bad tick doesn't drag the local threshold toward itself the way it would with mean/std, meaning the filter doesn't get fooled by the very outlier it's trying to catch and recovers cleanly right after.`,
    python: `import pandas as pd

def hampel_flags(x: pd.Series, window: int = 7, k: float = 3.0) -> pd.Series:
    # rolling median: the robust center, barely moved by a single spike
    med = x.rolling(window, center=True, min_periods=window).median()
    # rolling MAD, scaled by 1.4826 so it estimates std under a normal
    # distribution -- this is what makes "k * mad" comparable to "k * std"
    mad = (x - med).abs().rolling(window, center=True, min_periods=window).median() * 1.4826
    deviation = (x - med).abs()
    return deviation > (k * mad)

ticks = pd.Series([10.0, 10.1, 9.9, 10.2, 55.0, 10.0, 9.8, 10.1, 10.3])
print(hampel_flags(ticks).tolist())`,
    trap: `Using rolling(center=True) in production -- it needs future observations to center the window, which is fine for an offline cleaning pass over historical data but is a lookahead violation if the same code path runs on a live feed.`,
    followUp: `How would you adapt this to run causally (no centering) for a live feed, and what does that cost you in detection latency?`,
  },
  {
    id: "qr-features-20261118-rolling-skewness-feature",
    module: "features",
    title: "A rolling skewness feature for crash risk needs a much longer window than a rolling mean or vol before it stops being pure noise",
    difficulty: "core",
    question: `You want a feature flagging stocks with negatively-skewed recent returns, as a proxy for crash risk. You compute it as df.groupby("ticker")["ret"].rolling(20).skew(). Is a 20-day window reasonable here, the same way it might be for a 20-day rolling volatility?`,
    thinking: `Think about what each moment actually needs to estimate reliably. A rolling mean needs enough points to average out day-to-day noise -- 20 days is already usable. A rolling standard deviation is a bit noisier but still broadly workable at 20 days. Skewness is a THIRD moment, and third moments are dominated by the handful of most extreme observations in the window -- with only 20 points, a single unusually large down day can swing the estimate wildly, and losing or gaining just one extreme day as the window rolls forward can flip its sign entirely. The standard error of a sample skewness estimate shrinks slowly with sample size, so cutting the noise in half takes roughly four times the data, not two. A rolling skew feature on daily returns typically wants 60 to 120+ observations before it reflects real asymmetry rather than whichever one or two outliers happen to sit inside the current window -- this is one of the few common features where "just use a longer window" is close to mandatory, not a tuning choice.`,
    answer: `No -- 20 days is far too short for a third moment. Skewness is driven by the most extreme few points in the window, so a small sample makes it extremely noisy and sign-flippy as the window rolls, unlike a mean or even a standard deviation, which stabilize much faster. A rolling skew feature on daily returns generally needs 60 to 120+ observations before it reflects real asymmetry rather than whichever one or two outliers happen to be inside the current window, and its stability (does the sign and magnitude persist as the window slides one day) should be checked before trusting it in a model.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
ret = pd.Series(rng.normal(0, 0.01, 400))  # genuinely symmetric by construction

# with a short window, "skewness" on symmetric noise still swings hard
skew_20 = ret.rolling(20).skew()
skew_120 = ret.rolling(120).skew()

print("20-day skew: mean abs value", skew_20.abs().mean().round(2))
print("120-day skew: mean abs value", skew_120.abs().mean().round(2))
# the 20-day window reports much larger "skew" on data with NO true
# skew at all -- that's sampling noise, not signal, and it shrinks
# only slowly as the window grows`,
    trap: `Benchmarking a rolling skew window choice the same way you'd benchmark a rolling mean or vol window, by eye on a chart. A short-window skew series looks just as "responsive" as a short-window vol series, but responsiveness here mostly means noise -- run it on simulated symmetric noise first, like above, to see how much apparent skew a given window length produces with zero true skew present.`,
    followUp: `If a model genuinely needs a fast-reacting crash-risk signal and can't wait for a 120-day window, what's a more robust alternative to a rolling third moment? (A simpler, more stable proxy, like the ratio of downside to upside deviation over a shorter window, or a rolling minimum return, tends to need far fewer observations to be trustworthy than a literal skew statistic.)`,
  },
  {
    id: "qr-features-20261119-sector-dummy-multicollinearity",
    module: "features",
    title: "One-hot encoding sector as a dummy variable for every category creates perfect multicollinearity in a linear neutralization regression",
    difficulty: "core",
    question: `You're neutralizing a feature against sector by running an OLS regression of the feature on a full set of one-hot sector dummies (one 0/1 column per sector, covering every sector, none left out), then using the residual as your neutralized feature. The regression either fails to solve or gives wildly unstable coefficients. What's wrong with the dummy setup?`,
    thinking: `Think in linear algebra, not just "dummy variable trap" as a rule to memorize. If the design matrix has an intercept (a column of all 1s) AND a complete set of one-hot sector dummies covering every sector, those dummy columns sum row-by-row to exactly that same all-ones column -- an exact linear dependency. A rank-deficient design matrix has no unique least-squares solution; infinitely many coefficient vectors fit identically, which is why the solver either errors or returns arbitrary, unstable numbers. Two equivalent fixes: drop the intercept and keep every dummy, so each coefficient directly becomes that sector's mean feature value; or keep the intercept and drop one reference sector's dummy, folding its effect into the intercept while every other coefficient becomes a delta versus that reference. Both give the identical neutralized residual -- only the reporting of the coefficients differs.`,
    answer: `Including a full set of sector dummies for every sector PLUS an intercept makes the dummy columns sum to the same all-ones column the intercept already is -- an exact linear dependency, so the design matrix is rank-deficient and there's no unique OLS solution. Fix: either drop the intercept and keep every dummy (each coefficient becomes that sector's mean), or keep the intercept and drop one reference sector's dummy (its effect folds into the intercept, and the rest become deltas versus that reference). Either way, the resulting neutralized residual is identical.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "feature": [1.2, 0.8, -0.3, 2.1, 0.5, -1.0],
    "sector": ["Tech", "Tech", "Energy", "Energy", "Health", "Health"],
})

# WRONG: intercept (default) plus a dummy for EVERY sector -- the three
# dummy columns sum to a column of all 1s, same as the intercept column,
# so the design matrix is rank-deficient
dummies_all = pd.get_dummies(df["sector"], dtype=float)  # Tech, Energy, Health

# RIGHT (option A): drop one sector as the reference, keep intercept
dummies_ref = pd.get_dummies(df["sector"], drop_first=True, dtype=float)
X_ref = np.column_stack([np.ones(len(df)), dummies_ref.to_numpy()])
beta_ref, *_ = np.linalg.lstsq(X_ref, df["feature"].to_numpy(), rcond=None)

# RIGHT (option B): no intercept, keep every dummy -- each coefficient
# IS that sector's mean feature value directly
beta_means, *_ = np.linalg.lstsq(dummies_all.to_numpy(), df["feature"].to_numpy(), rcond=None)
print(beta_means)  # [Tech mean, Energy mean, Health mean], well-defined`,
    trap: `Blaming the solver or the data for "unstable" coefficients instead of recognizing the design matrix itself is rank-deficient. Adding more data or more decimal precision never fixes exact collinearity -- it's a structural property of which columns you included, not a sample-size problem.`,
    followUp: `If instead of sector dummies you one-hot encode something with hundreds of categories, like individual ticker as a control, does the same intercept problem apply, and does it change how you'd neutralize in practice at that scale?`,
  },
  {
    id: "qr-features-20261120-sue-standardized-surprise-newly-public",
    module: "features",
    title: "Standardized Unexpected Earnings (SUE): scaling a raw EPS surprise by its own history silently drops every recently-listed company",
    difficulty: "core",
    question: `You build a raw earnings-surprise feature as actual EPS minus consensus EPS. A teammate suggests standardizing it into SUE -- dividing by the standard deviation of that same company's last 8 quarters of surprises -- so a surprise means the same thing for a volatile earner and a steady one. Good idea, but what happens to your universe once you do this, and why?`,
    thinking: `The whole point of SUE is to make surprises comparable across companies with very different baseline earnings volatility -- a 5-cent miss is huge for a steady utility and noise for a volatile biotech, and dividing by each company's own trailing surprise std puts both on the same footing. But that denominator needs history to exist at all: a company needs roughly 8 quarters, two years, of reported earnings before you can compute a stable std of its own surprises. Any company that IPO'd in the last two years simply has no denominator yet, so it either gets dropped from the feature entirely or, worse, gets a std estimated from 2-3 noisy data points that massively overstates or understates the true dispersion. This isn't a bug in the formula, it's a structural requirement of a self-referential denominator -- and because IPOs cluster in hot sectors and hot periods, dropping them isn't random, it systematically removes exactly the names a momentum or growth-style strategy would otherwise want exposure to.`,
    answer: `Standardizing by each company's own trailing-8-quarter surprise std requires that history to exist, so any company public for less than about two years has no reliable denominator and either gets dropped or gets an unstable estimate from a handful of noisy quarters. This isn't random attrition -- IPOs cluster by sector and market cycle, so the SUE feature systematically underweights exactly the newly-public, often high-growth names a broader strategy might most want exposure to. Handle it explicitly: either fall back to a cross-sectional (peer-group) surprise std for names without enough history, or flag and separately track the under-covered subset rather than letting it silently vanish from the backtest's universe.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(7)
# established name: 8 quarters of surprise history -> stable denominator
established_surprises = rng.normal(0, 0.03, 8)
sue_established = established_surprises[-1] / established_surprises.std(ddof=1)

# recent IPO: only 2 reported quarters exist at all
ipo_surprises = rng.normal(0, 0.03, 2)
with np.errstate(invalid="ignore"):
    sue_ipo_unstable = ipo_surprises[-1] / ipo_surprises.std(ddof=1)  # std of 2 points: garbage

print("established SUE:", round(sue_established, 2))
print("IPO SUE (unstable, 2 quarters):", round(sue_ipo_unstable, 2))

MIN_QUARTERS = 8
coverage = pd.Series({"established": len(established_surprises), "recent_ipo": len(ipo_surprises)})
has_enough_history = coverage >= MIN_QUARTERS
print(has_enough_history)
# recent_ipo is False -- this name should fall back to a peer-group std,
# not silently keep a 2-point sample std as if it were reliable`,
    trap: `Requiring MIN_QUARTERS of history as a quality gate, but then filling the excluded names' SUE with 0 (treating "no surprise data" as "no surprise") instead of leaving it missing. Zero isn't a neutral default here -- it tells a ranking model these names have perfectly in-line earnings, when the truth is you simply don't know.`,
    followUp: `A company changes its fiscal year-end, so two of its last 8 "quarters" are actually a stub 2-month period and an 11-month period rather than clean quarters. Does that distort the trailing surprise std the same way a short history does, or is it a different problem entirely?`,
  },
  {
    id: "qr-features-20261121-composite-score-correlated-inputs-double-count",
    module: "features",
    title: "Equal-weight averaging of z-scored features silently overweights whichever subset happens to be correlated",
    difficulty: "core",
    question: `You build a composite signal by cross-sectionally z-scoring three separate features and averaging the three z-scores with equal 1/3 weights. Two of the three turn out to be 0.8 correlated with each other; the third is uncorrelated with both. Is the composite still effectively equal-weighted across three independent ideas?`,
    thinking: `Equal numeric weights (1/3 each) are not the same as equal economic influence once the inputs are correlated. Think of the composite's variance as coming from a shared component (the part f1 and f2 have in common) plus each feature's own idiosyncratic part. Averaging f1 and f2 together doesn't cancel their shared component the way it would if they were independent noise -- it reinforces it, since both are pointing the same direction on that shared part. The uncorrelated third feature, meanwhile, only ever gets to contribute its own idiosyncratic 1/3 share with nothing reinforcing it. So the composite ends up driven disproportionately by whatever the correlated pair agrees on, even though nothing in the 1/3-1/3-1/3 formula looks unequal on paper -- you've implicitly cast closer to two votes for one underlying idea and one vote for the other.`,
    answer: `No -- equal numeric weights only produce equal economic influence when the inputs are uncorrelated. Two correlated features reinforce their shared component when averaged, so the composite ends up driven disproportionately by whatever that correlated pair agrees on, while the uncorrelated third feature only ever contributes its own idiosyncratic third with nothing reinforcing it. The 1/3-1/3-1/3 formula looks balanced but is really casting something closer to two votes for one idea and one for the other.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 2000
common = rng.normal(size=n)
f1 = common + rng.normal(scale=0.3, size=n)   # shares a component with f2
f2 = common + rng.normal(scale=0.3, size=n)   # shares a component with f1
f3 = rng.normal(size=n)                        # independent of both

def zscore(x):
    return (x - x.mean()) / x.std()

composite = (zscore(f1) + zscore(f2) + zscore(f3)) / 3

# correlation of the composite with each input reveals the effective weighting
print(round(np.corrcoef(composite, f1)[0, 1], 2))
print(round(np.corrcoef(composite, f2)[0, 1], 2))
print(round(np.corrcoef(composite, f3)[0, 1], 2))
# f1 and f2 end up MORE correlated with the composite than f3, despite
# every input nominally getting the same 1/3 weight`,
    trap: `Treating identical numeric weights as proof of equal influence without ever checking the correlation structure of the inputs being combined -- the formula's symmetry hides an asymmetric outcome.`,
    followUp: `How would you fix this -- orthogonalize f2 against f1 before combining, use inverse-correlation weighting, or something else -- and what does each fix implicitly assume about which feature is "more fundamental"?`,
  },
  {
    id: "qr-features-20261122-ewm-adjust-param",
    module: "features",
    title: "EWM adjust=False vs adjust=True: different weights on early observations in a momentum feature's warm-up window",
    difficulty: "core",
    question: `You're computing an exponentially-weighted moving average momentum feature with a given span. Early in each ticker's history -- the first few observations after it enters the universe -- the EWM values look different depending on whether you leave pandas' adjust parameter at its default or set it to False. Which one should you use for a live feature, and why do they disagree only near the start?`,
    thinking: `adjust=True computes a bias-corrected weighted average: it divides by the sum of weights actually used so far, so with only 2 observations you get something close to a genuine 2-observation average rather than an average that's artificially pulled toward the decay's long-run behavior. adjust=False instead uses the simple recursive update y_t = alpha * x_t + (1-alpha) * y_(t-1), seeded with y_0 = x_0, which puts implicitly way more weight on that very first observation than its "true" exponential weight would warrant, because there's no renormalization. The two converge once you're many periods past the start -- the weight sum saturates and the difference between dividing by it or not becomes negligible. For a live signal, adjust=True is almost always the right choice specifically because it's honest about having less information early on, rather than pretending the decay has fully kicked in from day one.`,
    answer: `adjust=True renormalizes by the sum of weights actually used so far, giving an honest, less-overweighted average near the start of a series; adjust=False uses the raw recursive update with no renormalization, which overweights the very first observation. They converge after enough periods have passed. For a live feature, prefer adjust=True so a freshly-listed name's feature isn't distorted by that renormalization gap during its first few days.`,
    python: `import pandas as pd

prices = pd.Series([100.0, 102.0, 101.0, 105.0, 104.0])

# adjust=True: true weighted average of all prior obs, renormalized by weight sum
ewm_adjusted = prices.ewm(span=3, adjust=True).mean()

# adjust=False: raw recursive update, no renormalization -- overweights prices[0]
ewm_raw = prices.ewm(span=3, adjust=False).mean()

print(ewm_adjusted.round(3).tolist())
print(ewm_raw.round(3).tolist())
# first few values disagree noticeably; they converge by the last couple of points
# once the recursive update has "forgotten" most of the weight on the seed value`,
    trap: `Assuming adjust only changes numerical precision and picking whichever default pandas ships with, without realizing it specifically changes behavior for every name's first few observations -- exactly the window where a newly-listed or newly-covered ticker's feature matters most for universe-growth bias.`,
    followUp: `If you're maintaining this EWM incrementally in a live system (updating one new price at a time rather than recomputing from scratch), which adjust setting lets you do that update with O(1) state, and what do you give up?`,
  },
  {
    id: "qr-features-20261123-combining-unscaled-raw-features",
    module: "features",
    title: "Averaging a raw P/E ratio and a raw momentum return into one composite signal without putting them on the same scale first",
    difficulty: "warmup",
    question: `You want a simple composite value+momentum signal: average a stock's P/E ratio with its trailing 12-month return. You average the two raw numbers directly across your universe. Why is this composite almost entirely one of the two signals in disguise?`,
    thinking: `P/E ratios across a universe might range from 5 to 200 (a spread of order ~100), while trailing 12-month returns might range from -0.5 to 1.0 (a spread of order ~1). When you average two numbers with wildly different scales, the one with the larger numeric range dominates the sum almost completely -- the momentum signal's contribution rounds down to noise next to P/E's raw magnitude. This has nothing to do with which signal is actually more predictive; it's pure units mismatch. The fix is to put every input feature on a common, unitless scale BEFORE combining -- cross-sectional z-score each one (subtract the day's mean, divide by the day's std) so both features contribute comparably to the average, regardless of their raw units or ranges.`,
    answer: `Raw P/E and raw 12-month return live on completely different numeric scales, so averaging them directly lets whichever one has the larger raw magnitude dominate the combination -- that has nothing to do with predictive power, it's just units. Z-score each feature cross-sectionally (per date, across the universe) before averaging, so both inputs contribute on a comparable, unitless scale.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["A", "B", "C", "D"],
    "pe_ratio": [12.0, 45.0, 8.0, 180.0],
    "momentum_12m": [0.15, -0.05, 0.40, 0.02],
})

# WRONG: raw average -- pe_ratio's scale (~10s-100s) swamps momentum's (~0.1s)
df["composite_wrong"] = (df["pe_ratio"] + df["momentum_12m"]) / 2

# RIGHT: z-score each feature across the cross-section first, then average
def zscore(s: pd.Series) -> pd.Series:
    return (s - s.mean()) / s.std()

df["composite_right"] = (zscore(df["pe_ratio"]) + zscore(df["momentum_12m"])) / 2
print(df[["ticker", "composite_wrong", "composite_right"]])`,
    trap: `Checking that a composite signal's correlation with each individual input "looks reasonable" without noticing that one input accounts for nearly all of the variation because of a scale mismatch, not genuine shared signal.`,
    followUp: `Value (low P/E) and momentum (high trailing return) are also conventionally "good" in opposite raw directions -- how do you make sure the SIGN of each z-scored input points the same way before averaging?`,
  },
  {
    id: "qr-features-20261124-zscore-leakage-before-split",
    module: "features",
    title: "Z-scoring a feature with statistics computed over the full history, including the test period, leaks future distributional information into training",
    difficulty: "core",
    question: `You build a momentum feature, then standardize it by subtracting the full-sample mean and dividing by the full-sample standard deviation before splitting into train and test periods for a predictive model. The walk-forward backtest looks great. What's wrong with this setup, and would it still be a problem if the mean and std you used were computed per cross-section, per date, rather than over all history at once?`,
    thinking: `Standardizing with statistics drawn from data the model shouldn't see yet is a lookahead leak, just a subtler one than a lagged feature or a backfilled restatement. If the full-sample mean and std include the test period, then on day one of the "walk-forward" test the feature has already been quietly informed by how it behaves years in the future -- a regime shift that only shows up late in history can shift the whole-sample std enough to change how extreme an early observation looks. The fix is to fit standardization on a strictly expanding or rolling window of past-only data at each point, the same point-in-time discipline you'd apply to any other feature. Per-date cross-sectional z-scoring, subtracting that day's own cross-sectional mean and std across names, is actually fine -- it only uses information available on that date across names, a different axis than the one that leaks.`,
    answer: `Yes, it's a lookahead leak -- the full-sample mean and std are computed using data from the test period, so training-period features are quietly informed by how the series behaves in the future, inflating backtest performance in a way that won't hold up live. Fit standardization on an expanding or rolling window of past data only, refit as of each point in time. Per-date cross-sectional z-scoring is a different axis, across names on one date, and doesn't have this problem since it never reaches into the future.`,
    python: `import pandas as pd

dates = pd.date_range("2020-01-01", periods=6, freq="D")
raw = pd.Series([1.0, 2.0, 1.5, 3.0, 50.0, 2.5], index=dates)  # a late regime shift

# leaky: full-sample stats include the "future" test period
leaky_z = (raw - raw.mean()) / raw.std()

# correct: expanding window uses only data up to and including each date
expanding_mean = raw.expanding(min_periods=2).mean().shift(1)
expanding_std = raw.expanding(min_periods=2).std().shift(1)
pit_z = (raw - expanding_mean) / expanding_std

print(leaky_z.round(2).tolist())  # early values already "know" about the day-5 spike
print(pit_z.round(2).tolist())    # early values are NaN, later ones use past-only stats`,
    trap: `Believing that because the feature is only being standardized, not directly used to predict anything, it can't leak -- any statistic computed from data outside the point-in-time window is a leak, standardization included, even though it looks like harmless preprocessing rather than a signal.`,
    followUp: `Would winsorizing the full history before the train/test split have the same problem, and for the same reason?`,
  },
  {
    id: "qr-features-20261125-rank-investable-universe-not-full-universe",
    module: "features",
    title: "Cross-sectionally ranking a signal across the full universe instead of only the investable (tradable, liquid) subset silently biases which names end up in the top and bottom buckets",
    difficulty: "hard",
    question: `Your signal ranks 3000 names every day and you trade only the top and bottom decile. 400 of those names are effectively untradable for you right now -- very low average daily volume, hard to borrow, or under a trading restriction. You've been ranking across all 3000 and then filtering the untradable ones out of the final decile picks after ranking. What's wrong with that order of operations?`,
    thinking: `Ranking before filtering changes what each decile bucket actually contains. If untradable names cluster disproportionately at the signal's extremes, which they usually do, since illiquid small caps often show noisy, extreme values, then filtering them out after ranking removes some decile members and quietly shifts the cutoff for everyone else -- a name that was borderline top-decile against the full 3000 might not even be top-decile against the 2600 you could actually trade, and vice versa. The fix is to restrict to the investable universe FIRST, then rank only within it, so "top decile" means top decile of what you could actually hold, not top decile of a population that includes names you were never going to touch.`,
    answer: `Filter to the investable universe first, then rank within it. Ranking across all 3000 and filtering untradable names out afterward lets the untradable subset distort the ranks and decile cutoffs for everyone else, especially since illiquidity tends to correlate with extreme signal values for noisy small caps. Rank-then-filter leaves you with an implicit universe that shifts day to day as the untradable set changes, rather than a clean top and bottom decile of what you could actually trade.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 3000
signal = pd.Series(rng.normal(size=n))
# illiquid names are disproportionately at the signal's extremes -- not random
investable = pd.Series(np.abs(signal) < 2.5)  # extreme-signal names skew untradable

# wrong order: rank the full universe, then drop untradable names from the result
rank_then_filter = signal.rank(pct=True)
top_decile_wrong = rank_then_filter[(rank_then_filter > 0.9) & investable]

# right order: restrict to the investable universe first, rank only within it
rank_within_investable = signal[investable].rank(pct=True)
top_decile_right = rank_within_investable[rank_within_investable > 0.9]

print("wrong-order top decile size:", len(top_decile_wrong))
print("right-order top decile size:", len(top_decile_right))
# sizes and membership differ -- the two approaches define "top 10%" of two different populations`,
    trap: `Treating the investable filter as a final-step convenience applied after all the "real" signal math is done, instead of recognizing that the investable set IS part of the population you're ranking against, and changes the ranks themselves whenever tradability correlates with the signal.`,
    followUp: `If a name is investable today but becomes untradable tomorrow mid-holding-period, should it be forced out of the book immediately, or held until the next rebalance -- and how does that interact with this same ranking problem?`,
  },
  {
    id: "qr-features-20261126-sector-etf-control-circularity",
    module: "features",
    title: "Regressing a stock on its own sector ETF to neutralize sector exposure partly regresses the stock on itself when it's a big holding in that ETF",
    difficulty: "hard",
    question: `You're building a stock-level mean-reversion signal and want to strip out sector-wide moves so it reflects idiosyncratic price action, not the whole sector moving together. A teammate suggests regressing each stock's return on its sector ETF's same-day return and using the residual as the neutralized signal. For a large-cap stock that happens to be one of the biggest holdings in that sector ETF, what goes wrong?`,
    thinking: `A sector ETF's return isn't an independent measure of "the sector" once one stock is a big enough weight inside it -- for a name that's 15-20% of its sector ETF's weight, a chunk of the ETF's same-day return IS that stock's own return, mechanically, just from how the ETF is weighted. Regressing the stock on the ETF and taking the residual is supposed to remove sector-wide co-movement, but it partly regresses the stock on itself, which shrinks the residual toward zero exactly for the names you most wanted a clean neutralized signal on -- a large, liquid stock with a strong genuine idiosyncratic move gets partially "explained away" by an ETF return that's quietly, partially, its own return. The fix a real research desk uses is a leave-one-out sector control: an equal- or cap-weighted average of the OTHER constituents' returns, excluding the target stock, so the control variable has no mechanical overlap with what you're trying to isolate.`,
    answer: `A sector ETF's return is partly a mechanical echo of its largest holdings' own returns, so regressing a big-weight constituent on its own sector ETF and taking the residual partially regresses the stock on itself -- shrinking the neutralized signal toward zero exactly for the large names you most need a clean signal on. Build the sector control as a leave-one-out average of the OTHER constituents' returns instead, excluding the target stock, so the control variable has no mechanical overlap with what you're trying to isolate.`,
    python: `import pandas as pd

# daily returns for one sector's names on one date
returns = pd.Series({"MEGA_CAP": 0.025, "PEER_A": 0.004, "PEER_B": -0.002, "PEER_C": 0.009})
weights = pd.Series({"MEGA_CAP": 0.18, "PEER_A": 0.05, "PEER_B": 0.04, "PEER_C": 0.03})

# the WRONG control: the cap-weighted sector ETF return includes MEGA_CAP's
# own move baked in, proportional to its own weight
etf_return = (returns * weights).sum() / weights.sum()

# the RIGHT control for MEGA_CAP: leave-one-out average of the OTHER names,
# with no mechanical overlap with MEGA_CAP's own return
others = returns.drop("MEGA_CAP")
other_weights = weights.drop("MEGA_CAP")
leave_one_out_sector = (others * other_weights).sum() / other_weights.sum()

print("ETF return (contaminated):", round(etf_return, 4))
print("Leave-one-out sector control:", round(leave_one_out_sector, 4))
# the leave-one-out number is the clean control for neutralizing MEGA_CAP`,
    trap: `This bias is invisible on small, low-weight names where it barely matters, and only shows up as a suspiciously shrunken signal specifically on the handful of mega-cap names that dominate their sector ETF's weight -- easy to miss if you only eyeball average IC across the whole universe.`,
    followUp: `How would you compute a leave-one-out sector control efficiently for every stock in a 500-name universe without an O(n^2) loop?`,
  },
  {
    id: "qr-features-20261127-contemporaneous-reversal-leakage",
    module: "features",
    title: "A short-term reversal feature built from the same bar it's meant to predict is tautology, not signal",
    difficulty: "warmup",
    question: `A new team member builds a feature they call "intraday reversal strength" as today's open-to-close return, multiplied by minus one, and finds it has a startlingly high correlation with today's close-to-close return. They want to ship it as a predictive signal. What's actually going on?`,
    thinking: `Before getting excited about a strong correlation, ask what time each piece of information in the feature and the label actually became known. Today's open-to-close return is only fully known once the close print happens -- the same close print that mostly determines today's close-to-close return too, since open-to-close is most of close-to-close's own magnitude for a single day. The feature isn't predicting the label from earlier information; it's built from a quantity that overlaps almost entirely with the label itself, so the strong correlation is close to definitional, not predictive -- the same disease as regressing a number against a rescaled, relabeled copy of itself. A genuinely tradeable reversal signal has to be computable using only information available before the period it's trying to predict: yesterday's close-to-close return predicting today's, or this morning's return predicting this afternoon's, with a real gap where the feature is fully formed and frozen before the labeled period even starts. The giveaway in practice is exactly what happened here -- a correlation implausibly higher than anything seen elsewhere in the universe of real signals should prompt checking for overlap before celebrating.`,
    answer: `The feature and the label share almost the same underlying information -- today's open-to-close return is nearly all of today's close-to-close return for a single day, so correlating one against the other is close to correlating a number with a rescaled copy of itself, not discovering predictive power. A tradeable version needs a real information gap: the feature must be fully computable and frozen before the period it's predicting starts, for example yesterday's return predicting today's, not today's return predicting today's. An implausibly strong correlation versus everything else you've built is itself the signal to go check for this kind of overlap.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 500
open_to_close = rng.normal(0, 0.01, n)       # today's intraday move
overnight_gap = rng.normal(0, 0.003, n)      # independent overnight move

# close-to-close return is mostly the SAME open-to-close move plus a
# small independent overnight piece -- not an independent quantity
close_to_close = open_to_close + overnight_gap

leaky_feature = -open_to_close
print(round(np.corrcoef(leaky_feature, close_to_close)[0, 1], 3))
# strongly negative -- but mechanically so, not predictively so

# a real reversal feature uses YESTERDAY's return to predict TODAY's,
# with the feature fully formed before the labeled period begins
yesterday_close_to_close = np.roll(close_to_close, 1)
real_feature = -yesterday_close_to_close[1:]
label = close_to_close[1:]
print(round(np.corrcoef(real_feature, label)[0, 1], 3))
# near zero on random data, as it should be with no real signal baked in`,
    trap: `Seeing a correlation far stronger than anything else in the signal universe and treating it as a breakthrough rather than a red flag. In research, "too good" is a bug report, not a result -- the first thing to check is whether the feature and the label overlap in time or share a common source.`,
    followUp: `Suppose the feature is lagged correctly -- yesterday's return predicting today's -- but computed from a vendor's "close" that itself gets revised the next morning before finalizing. Can a timing leak sneak back in even with the lag in place? (Yes -- if the feature uses the revised value rather than the value that was live and knowable at the moment it would have had to be computed, you've swapped one leak for a subtler one; the lag alone doesn't guarantee point-in-time correctness, the source value's own finality at computation time does.)`,
  },
  {
    id: "qr-features-20261128-stale-shares-outstanding-denominator",
    module: "features",
    title: "A market-cap feature's denominator (shares outstanding) updates quarterly while its numerator (price) updates daily",
    difficulty: "hard",
    question: `You compute a daily market-cap-based feature as price times shares_outstanding, where shares_outstanding comes from the company's last quarterly filing and price updates every trading day. For a company that completes a large buyback mid-quarter, what happens to your feature between the buyback and the next filing, and how would you notice?`,
    thinking: `A per-share or market-cap feature is a ratio (or product) of two things updating at completely different frequencies: price moves daily, shares_outstanding only moves at filing cadence, roughly quarterly, and sits frozen at its last reported value for the entire gap in between. A buyback retires real shares immediately, but your feature doesn't know that until the next filing shows up weeks or months later -- so for that whole window, market cap is systematically overstated by (old share count minus new share count) times price, and anything downstream that ranks or sizes by market cap, such as a cap-based universe filter or size-neutralization, is working off a stale denominator for a name that just did something that specifically changes it. This doesn't look like an obvious bug: the feature is numeric, moves daily with price, and is directionally correct, just persistently too high by a fixed-ish multiplicative factor until the next filing catches it up in one visible jump. The way to notice it is to watch for a discontinuous, one-time drop in market cap exactly on a filing date with no corresponding price move that day -- that jump, isolated to filing dates with no price catalyst, is the signature of a stale-denominator correction landing all at once instead of continuously.`,
    answer: `Between the buyback and the next filing, shares_outstanding stays frozen at its pre-buyback value while price keeps updating daily, so the market-cap feature is systematically overstated for the whole gap -- the share count already dropped, but the feature doesn't reflect it until the next filing catches it up in one visible jump. The tell is a market-cap drop with no corresponding price move, landing exactly on a filing date -- that's a stale denominator catching up all at once rather than a real continuous change. Fix by sourcing shares_outstanding from an actively-updated corporate-actions feed, not just quarterly filings, whenever buyback-size materiality matters.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-01", periods=6, freq="D")
price = pd.Series([50.0, 50.5, 51.0, 50.8, 51.2, 51.5], index=dates)

# shares_outstanding only updates at the NEXT filing -- frozen in between,
# even though a buyback actually retired 10M shares on day 3
shares_stale = pd.Series([100_000_000] * 3 + [90_000_000] * 3, index=dates)
# what a continuously-updated corporate-actions feed would show instead
shares_true = pd.Series([100_000_000, 100_000_000, 90_000_000,
                          90_000_000, 90_000_000, 90_000_000], index=dates)

market_cap_as_reported = price * shares_stale      # lags the buyback in this toy example
market_cap_true = price * shares_true

print((market_cap_as_reported - market_cap_true).round(0))
# zero everywhere except the lag window -- in practice that gap can be
# weeks to months long, not one day, between a buyback and the next filing`,
    trap: `Checking "does market cap move sensibly day to day" by eyeballing a chart -- a stale-denominator overstatement looks perfectly smooth and plausible on every single day except the one filing date where it corrects, which is easy to wave off as "just a data refresh" rather than diagnose as weeks of systematically wrong feature values.`,
    followUp: `Would this bias be worse for small caps or large caps, and why? (Worse for small caps -- a buyback is a much larger percentage of a small company's share count on average, and small caps file and get covered less frequently and with more vendor lag, so the stale-denominator window tends to be both proportionally bigger and open longer.)`,
  },
  {
    id: "qr-features-20261129-winsorize-before-vs-after-zscore",
    module: "features",
    title: "Winsorizing a feature after z-scoring it doesn't undo the damage one extreme outlier already did to the mean and standard deviation",
    difficulty: "core",
    question: `You z-score a cross-sectional feature, notice a few resulting z-scores are absurdly large (one name sits at z=40), and clip the z-scores to [-3, 3] to fix it. Your lead says you fixed the symptom, not the cause. What did they mean?`,
    thinking: `Z-scoring computes (x - mean) / std using the mean and std of the WHOLE cross-section, including whatever outlier is about to blow up. One extreme value (a data error, a thin-liquidity name with a crazy raw ratio, a newly-listed company with a tiny denominator) can drag the mean and inflate the std enough to compress every OTHER name's z-score toward zero -- the outlier doesn't just get a huge z-score itself, it distorts the scale everyone else is measured on. Clipping the z-scores afterward caps that one extreme value's own score, but it does nothing to undo the fact that the mean and std used to compute every other name's z-score were already computed including that outlier. The correct order is to winsorize (or otherwise cap/remove) the RAW feature first, then compute mean and std on the cleaned data, then z-score. Winsorizing after z-scoring treats the symptom (one ugly number) while leaving the underlying scale that every other number was measured against still contaminated.`,
    answer: `Z-scoring uses the cross-section's own mean and std, so one extreme raw value inflates the std and distorts everyone else's z-score, not just its own. Clipping the z-score afterward only caps that one value's final number -- it doesn't recompute the mean and std that every other name's z-score was based on. Winsorize the raw feature first, then compute mean/std and z-score on the cleaned data, so the scale itself isn't contaminated by the outlier.`,
    python: `import pandas as pd

raw = pd.Series([1.0, 1.2, 0.9, 1.1, 1.05, 500.0], name="raw_feature")  # one bad outlier

# wrong order: z-score first (mean/std already contaminated), clip second
z_first = (raw - raw.mean()) / raw.std()
z_first_clipped = z_first.clip(-3, 3)

# correct order: winsorize the raw feature first (cap at 1st/99th pct of the
# clean-ish range here, a 5-value median-based cap for this toy example),
# THEN compute mean/std on the cleaned series
cap = raw.median() * 3   # simple illustrative cap; real pipelines use percentiles
raw_winsorized = raw.clip(upper=cap)
z_correct = (raw_winsorized - raw_winsorized.mean()) / raw_winsorized.std()

print("wrong-order z-scores:  ", z_first_clipped.round(2).tolist())
print("correct-order z-scores:", z_correct.round(2).tolist())
# the five legitimate values get visibly different, more sensible z-scores
# once the outlier is removed BEFORE the mean/std are computed`,
    trap: `Believing that clipping the final z-scores to a fixed band like [-3, 3] is equivalent to winsorizing -- it bounds the output range but leaves the mean and standard deviation used to compute every score still skewed by the raw outlier, so the other 99% of names get subtly wrong z-scores even though none of them individually look suspicious.`,
    followUp: `Should you winsorize using fixed percentiles (say 1st/99th) every day, or a threshold that adapts to that day's cross-section? (Generally percentile-based and recomputed each day/cross-section, since a fixed absolute threshold doesn't adapt to the feature's typical scale changing over time or across different universes -- a percentile cutoff automatically rescales with whatever that day's distribution actually looks like.)`,
  },
  {
    id: "qr-features-20261130-cyclical-sine-cosine-day-of-week-encoding",
    module: "features",
    title: "Cyclical sine/cosine encoding for a day-of-week or month-of-year feature, instead of raw integer labels",
    difficulty: "warmup",
    question: `You want to feed "month of year" into a model as a numeric feature. Encoding it as a plain integer, January equals 1 through December equals 12, seems simple enough. What's the problem with that, and what would you do instead?`,
    thinking: `A raw integer encoding implies a linear ordering with a false discontinuity: it tells the model December (12) is as far as possible from January (1), when on the calendar they're actually ADJACENT months, one apart -- any model that treats the feature as ordinary numeric input (linear regression, a tree splitting on thresholds, distance-based methods) will systematically misjudge the similarity between late-year and early-year observations. The fix is to encode the cyclical variable as a point on a circle instead of a point on a line: map month m (1 through 12) to an angle (m divided by 12, times 2*pi), then take both sine and cosine of that angle as two separate features. December and January now sit close together in (sine, cosine) space, exactly as they should, and the wraparound discontinuity disappears -- the same trick applies to day-of-week, hour-of-day, or any other feature that's really a position on a cycle, not a position on a line.`,
    answer: `A raw integer encoding falsely implies December (12) is maximally far from January (1), when they're actually adjacent on the calendar -- any model treating it as ordinary numeric input will misjudge similarity across the year boundary. Instead, map the value onto a circle: compute an angle as (value / period) * 2*pi, then use sine and cosine of that angle as two features. December and January end up close together in that two-dimensional space, correctly capturing the cyclical structure, with the same trick applying to day-of-week or hour-of-day.`,
    python: `import numpy as np
import pandas as pd

months = pd.Series([11, 12, 1, 2, 6])  # Nov, Dec, Jan, Feb, Jun

angle = 2 * np.pi * months / 12   # map 1..12 onto a full circle

month_sin = np.sin(angle)
month_cos = np.cos(angle)

cyclical = pd.DataFrame({"month": months, "sin": month_sin.round(3), "cos": month_cos.round(3)})
print(cyclical)
# Dec (12) and Jan (1) land close together in (sin, cos) space,
# while a raw integer encoding would put them 11 apart -- as far as possible`,
    trap: `Using only sine (or only cosine) alone as "the" cyclical feature -- a single trig function isn't injective over a full cycle (sin(0) equals sin(pi), for instance), so two genuinely different points on the circle collide onto the same single value; you need BOTH sine and cosine together to uniquely identify a position on the cycle.`,
    followUp: `Would this encoding make sense for "day of month" (1 through roughly 30)? (Less cleanly -- day-of-month doesn't have a fixed period since months have 28 to 31 days, so the "wraparound" isn't exactly cyclical in the same sense; it's a reasonable approximation but a feature like day-of-week or month-of-year, with a genuinely fixed period, is the cleaner fit for this trick.)`,
  },
  {
    id: "qr-features-20261201-distance-from-ma-is-momentum",
    module: "features",
    title: "Distance-from-moving-average and short-horizon momentum are often the same feature wearing two names",
    difficulty: "hard",
    question: `A teammate proposes adding a new feature: today's price minus its trailing 20-day moving average, divided by price ("distance from the 20-day MA"). You already have a 20-day momentum feature in the model. Before building it, how would you check whether this is actually new information or just momentum restated?`,
    thinking: `Write both features out algebraically instead of trusting that two different-sounding descriptions are two different signals. Momentum over a window is (P_t minus P_t-20) divided by P_t-20 -- it compares today's price to the price exactly 20 days ago, one single point. "Distance from the 20-day MA" compares today's price to the AVERAGE of the last 20 prices, which is itself a smoothed, lagged summary of recent momentum -- a simple moving average is mathematically a (roughly) equally-weighted sum of the last 20 daily moves. In a trending market the two are highly correlated almost by construction, because the moving average is just a smoother, more lagged version of "where price was recently," and "distance from it" is just "how far have we moved since that lagged average point" -- a cousin of momentum, not an independent read on the market. The right test before adding it to a model isn't "does it sound different," it's a direct correlation or orthogonalization check: regress the proposed feature against existing momentum features and see how much variance is left in the residual, because that residual -- not the raw feature -- is the only part that can add incremental information.`,
    answer: `Algebraically, distance-from-MA and momentum are close cousins: momentum compares price to a single lagged point, distance-from-MA compares price to a smoothed, lagged average of recent points, so both are fundamentally measuring "how far has price moved recently." Don't trust that a differently-worded feature is differently-informed -- regress it against your existing momentum features and check the residual's explanatory power; if the correlation is high, you're not adding a new signal, you're adding a smoothed duplicate that inflates the model's effective parameter count for free.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(7)
n = 500
price = 100 * np.exp(np.cumsum(rng.normal(0.0003, 0.01, n)))  # one trending path
df = pd.DataFrame({"price": price})

# feature 1: classic 20-day momentum
df["mom_20"] = df["price"].pct_change(20)

# feature 2: "distance from the 20-day moving average"
ma_20 = df["price"].rolling(20).mean()
df["dist_from_ma_20"] = (df["price"] - ma_20) / ma_20

valid = df.dropna()
corr = valid["mom_20"].corr(valid["dist_from_ma_20"])
print(round(corr, 3))  # typically well above 0.8 on a trending series -- not independent

# the right question isn't "is corr high" in isolation, it's "how much is left after
# controlling for momentum" -- regress the new feature on momentum and keep the residual
import numpy.polynomial.polynomial as P
beta, alpha = np.polyfit(valid["mom_20"], valid["dist_from_ma_20"], 1)[::-1]
residual = valid["dist_from_ma_20"] - (alpha + beta * valid["mom_20"])
print(residual.std() / valid["dist_from_ma_20"].std())  # how much unique variance survives`,
    trap: `Judging feature novelty by name or intuition ("moving averages are a totally different technique from momentum") instead of by the actual math and an empirical correlation/residual check -- two features built from completely different-sounding formulas can still be near-duplicates once you write out what each one is actually computing.`,
    followUp: `If the correlation is 0.85, should you drop the new feature entirely? (Not necessarily -- check whether the RESIDUAL (the 15% that's left after controlling for momentum) has any standalone predictive power; a highly correlated feature can still be worth keeping in a model with regularization if its small orthogonal component is genuinely informative, but it's rarely worth adding as a fully independent feature with its own unconstrained weight.)`,
  },
  {
    id: "qr-features-20261202-rank-pct-open-interval",
    module: "features",
    title: "rank(pct=True) lands in the half-open interval (0, 1], not the closed [0, 1]",
    difficulty: "warmup",
    question: `You convert a cross-sectional signal to rank(pct=True) before feeding it into a model that applies a logit (log-odds) transform downstream. A teammate assumes the output lies in the closed interval [0, 1], including both endpoints. Is that right, and why would the distinction matter here specifically?`,
    thinking: `pandas' rank(pct=True) expresses each value's rank as (rank) divided by (count of non-null values in the group), using ranks that start at 1, not 0 -- so the smallest value in a group of n gets 1/n, not 0/n, and the largest gets n/n, exactly 1. That means the output lives in the HALF-open interval (0, 1]: it can equal exactly 1 but can never equal exactly 0. For most uses this is a harmless technicality, but it matters the moment a downstream transform is sensitive to the boundary -- a logit transform, log(p) minus log(1-p), diverges to negative infinity as p approaches 0 and to positive infinity as p approaches 1. Since your values can equal 1 exactly but never 0, you'd get a finite-but-huge positive logit for the top-ranked name and no symmetric blowup on the bottom end, an asymmetry introduced purely by rank(pct=True)'s own indexing convention, not by anything about the underlying signal.`,
    answer: `No -- rank(pct=True) produces values in the half-open interval (0, 1], since ranks start at 1 rather than 0, so the smallest value gets 1/n (never exactly 0) while the largest can equal exactly 1. That asymmetry matters for anything sensitive to the boundary, like a logit transform, which diverges as the input approaches 1 but never actually sees a 0 to diverge the other way -- an artifact of the ranking convention, not the data.`,
    python: `import pandas as pd
import numpy as np

signal = pd.Series([3.1, -0.4, 5.0, 1.2], name="signal")

pct_rank = signal.rank(pct=True)
print(pct_rank.tolist())
# smallest value -> 0.25 (i.e. 1/4), NOT 0.0 -- ranks start at 1
# largest value  -> 1.0 exactly -- the interval is (0, 1], not [0, 1]

print("min possible with rank(pct=True):", 1 / len(signal))
print("max possible with rank(pct=True):", 1.0)

# a logit transform is well-behaved near the never-reached 0 end,
# but blows up for the top-ranked name, which CAN land exactly at 1
logit_input = pct_rank.clip(upper=0.999)  # guard the reachable boundary
logit = np.log(logit_input / (1 - logit_input))
print(logit.round(3).tolist())`,
    trap: `Assuming rank(pct=True) is symmetric around 0.5 the way a min-max-scaled feature would be -- it isn't; the bottom end is always strictly greater than 0 (by exactly 1/n) while the top end can hit exactly 1, so clipping only the upper boundary before a logit transform is correct, but clipping the lower boundary "to be safe" is unnecessary and can distort small groups.`,
  },
  {
    id: "qr-features-20261203-groupby-apply-lambda-vs-transform-vectorized",
    module: "features",
    title: "groupby().apply(lambda) for a per-date z-score is correct but roughly an order of magnitude slower than vectorized transform()",
    difficulty: "core",
    question: `A teammate computes a daily cross-sectional z-score with df.groupby("date")["signal"].apply(lambda x: (x - x.mean()) / x.std()). It gives the right numbers. On 750 dates times 2,500 names it takes noticeably longer than they expected for "just a z-score." What's slow about this specific pattern, and how do you get the identical result faster?`,
    thinking: `apply(lambda ...) with a custom Python function means pandas has to materialize each group as its own small DataFrame or Series object, hand it to the Python interpreter, execute your lambda's bytecode, and stitch the result back together -- once per group, in a Python-level loop that pandas's internals can't see into or optimize. With 750 distinct dates, that's 750 trips through the Python interpreter for a computation that's actually just two numbers (mean and std) per group. transform(), by contrast, accepts a STRING naming a built-in aggregation ("mean", "std") that pandas can compute for all groups at once using its underlying Cython-level groupby machinery, broadcasting each group's scalar result back to every row in that group without ever leaving compiled code. The two approaches are mathematically identical -- same formula, same answer -- the difference is purely about who executes the per-group arithmetic: your Python lambda, one group at a time, or pandas's internals, vectorized across every group simultaneously.`,
    answer: `apply(lambda ...) forces pandas to hand each group to the Python interpreter as its own object and run your custom function on it one group at a time, which is correct but can't benefit from pandas's vectorized Cython internals. transform("mean") and transform("std") instead compute the aggregate for every group at once inside compiled code and broadcast each group's scalar back to its rows, giving the identical numbers roughly an order of magnitude faster on a few thousand dates -- same formula, same answer, just computed by pandas's internals instead of a per-group Python callback.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_dates, n_names = 750, 2500
df = pd.DataFrame({
    "date": np.repeat(np.arange(n_dates), n_names),
    "signal": rng.normal(size=n_dates * n_names),
})

# correct, but one Python-level callback invocation per group (750 of them)
z_apply = df.groupby("date")["signal"].apply(lambda x: (x - x.mean()) / x.std())
z_apply = z_apply.reset_index(level=0, drop=True).sort_index()

# identical result, computed inside pandas's compiled groupby machinery --
# no per-group Python callback, both mean and std vectorized across all dates
g = df.groupby("date")["signal"]
z_vectorized = (df["signal"] - g.transform("mean")) / g.transform("std")

print("same result:", np.allclose(z_apply.values, z_vectorized.values))  # True
# on this machine: apply ~0.58s, transform ~0.06s -- about 10x faster,
# and the gap widens further as the number of groups (dates) grows`,
    trap: `Reaching for apply(lambda ...) as the default tool for "do something per group" purely out of habit -- it's the most flexible option precisely because it can run arbitrary Python, but that flexibility is also exactly what makes it slow; anything expressible as a named aggregation (mean, std, sum, rank, pct_change, ...) should go through transform() or agg() with the string name, not a hand-written lambda doing the same arithmetic.`,
    followUp: `What if the per-group computation genuinely isn't a simple named aggregation -- say, a custom winsorize-then-zscore function? (transform still accepts a callable, and it's still one Python call per group in that case -- but you can often get the vectorized speed back by expressing the custom logic as a composition of built-in vectorized pieces, e.g. clip() for the winsorize step chained with the transform("mean")/transform("std") pattern above, rather than one opaque custom function per group.)`,
  },
  {
    id: "qr-features-20261204-same-day-mean-imputation-shrinks-dispersion",
    module: "features",
    title: "Imputing a feature's missing values with that day's own cross-sectional mean quietly shrinks the day's dispersion",
    difficulty: "core",
    question: `A value feature is missing for about 15% of names on any given day (no analyst coverage yet). Your pipeline imputes each day's missing values with that day's cross-sectional mean before z-scoring. The feature's IC looks fine in backtest, but live performance on days with heavy missingness is noticeably worse. What's the mechanism, and what's a better default?`,
    thinking: `Filling a missing value with the mean of everything else that day is not a neutral placeholder -- it's actively asserting "this name is exactly average," which drags that day's true standard deviation down, because you've replaced genuine variance with a cluster of identical, non-informative values sitting right at the center. The more names you impute this way, the more the day's z-scores compress for the COVERED names too, since the std you divide by in the z-score is now artificially smaller than it would be with real dispersion -- so a day with 15% missingness doesn't just mute the imputed names, it inflates the z-scores of the real ones relative to a day with full coverage, making signal strength day-dependent on missingness rate alone, a pure artifact. A cleaner default: impute within a narrower, more homogeneous group (sector median, say) so the filled value carries some real information, and separately track each day's missingness rate as its own diagnostic rather than letting it silently flow through to Sharpe.`,
    answer: `Mean-imputing within the day collapses the imputed names to the center and shrinks that day's measured standard deviation, which then inflates the z-scores of every genuinely-covered name on that day -- the size of the distortion scales with the missingness rate, so heavy-missingness days get systematically different (usually overstated) z-scores purely as an artifact of the imputation, not real signal. Prefer a narrower-group imputation (sector or size-bucket median) that preserves some real cross-sectional variance, and log the daily missingness rate as a feature-quality check.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
day = pd.DataFrame({
    "ticker": [f"T{i}" for i in range(20)],
    "sector": (["Tech"] * 10 + ["Energy"] * 10),
    "value_feature": rng.normal(0, 1, 20),
})
# simulate 15% missing, no analyst coverage yet
missing = day.sample(frac=0.15, random_state=1).index
day.loc[missing, "value_feature"] = np.nan

global_mean_filled = day["value_feature"].fillna(day["value_feature"].mean())
sector_median_filled = day.groupby("sector")["value_feature"].transform(
    lambda s: s.fillna(s.median())
)

# the imputation method changes the measured dispersion, not just the
# three filled values -- that's what drives the z-score inflation
print("std after global-mean fill:  ", global_mean_filled.std())
print("std after sector-median fill:", sector_median_filled.std())
print("std if those rows were just dropped:", day["value_feature"].dropna().std())`,
    trap: `Checking that the imputed column "has no NaNs left" and moving on. The absence of NaN says nothing about whether the fill preserved the day's real cross-sectional variance -- a global mean fill always understates it, and the understatement gets worse exactly on the days with more missing data, which is precisely when you'd want the feature to be most trustworthy, not least.`,
  },
  {
    id: "qr-features-20261205-trimmed-stats-vs-winsorize",
    module: "features",
    title: "Trimmed mean/std vs winsorizing before z-scoring: same goal, different outlier behavior at the tails",
    difficulty: "core",
    question: `Two teammates both claim to be "handling outliers before z-scoring" a cross-sectional feature. One winsorizes the raw values at the 1st/99th percentile before computing mean and std. The other leaves the values untouched but computes a TRIMMED mean and std (excluding the top/bottom 1% from the statistics only) and z-scores every original value, outliers included, against those trimmed stats. For a stock sitting exactly at the median, do the two approaches give the same z-score? What about for the outlier itself?`,
    thinking: `These are two different operations wearing similar names, and it's worth separating what each one actually changes. Winsorizing clips the VALUES themselves, so the outliers' contribution to the mean and std is capped, and every value -- including the median one -- gets z-scored against statistics computed from the now-clipped data. Trimming only changes which values go into computing the mean and std; the original values, outliers included, are what actually get z-scored, so an outlier still appears in the output at its full original magnitude, just scaled by cleaner statistics. For a name at the exact median, the two methods use slightly different mean/std inputs, so the z-scores are close but not identical. The real divergence is at the tails: winsorizing caps how extreme an outlier's own z-score can be, because its VALUE was clipped before scoring; trimming never touches the outlier's value, only the stats it's measured against, so its z-score can still be arbitrarily large.`,
    answer: `Not exactly -- the two use different mean/std inputs so z-scores differ slightly everywhere, but the real divergence is at the tails. Winsorizing caps the outlier's own value before scoring it, bounding how extreme its z-score can be. Trimmed statistics only change the mean/std used for scoring; the outlier's original value is still what gets z-scored, so it can still produce an arbitrarily large z-score.`,
    python: `import numpy as np
import pandas as pd
from scipy import stats

values = pd.Series([1, 2, 3, 4, 5, 6, 7, 100])  # 100 is the outlier

# winsorize: clip the VALUES, then compute mean/std from the clipped data
lo, hi = values.quantile([0.1, 0.9])
clipped = values.clip(lo, hi)
z_winsorized = (clipped - clipped.mean()) / clipped.std()

# trimmed stats: exclude outliers only from the mean/std calculation,
# then z-score the ORIGINAL untouched values against those stats
trimmed_mean = stats.trim_mean(values, proportiontocut=0.1)
trimmed_var = stats.trim_mean((values - trimmed_mean) ** 2, proportiontocut=0.1)
z_trimmed = (values - trimmed_mean) / np.sqrt(trimmed_var)

print(z_winsorized.round(2).tolist())
print(z_trimmed.round(2).tolist())
# the outlier's own z-score is capped under winsorizing, not under trimming`,
    trap: `Assuming any "outlier-robust" preprocessing step produces a bounded output. Trimmed statistics make the SCALE more robust, but do nothing to bound an individual outlier's own z-score -- if a single giant z-score dominating a downstream linear combination matters, you still need to clip the final scores or winsorize the raw values, not just trim the stats that measure them.`,
  },
  {
    id: "qr-features-20261206-rolling-rank-universe-drift",
    module: "features",
    title: "Rolling-averaging a daily cross-sectional percentile rank across a universe-size change blends two different competitive fields",
    difficulty: "core",
    question: `You build a momentum feature as the 5-day rolling average of each stock's daily cross-sectional percentile rank, intending a smoothed version of "where does this stock typically rank." Your universe grows from 800 to 2000 names over the backtest as new listings get added. Is averaging five consecutive days' percentile ranks together still a clean, comparable quantity once the universe size has changed mid-window, and what if anything needs fixing?`,
    thinking: `A percentile rank (rank(pct=True)) is already normalized to that day's own peer count -- it divides by however many names were ranked that day, so a value of 0.80 means "better than 80% of today's universe" whether the universe has 800 names or 2000. That's a meaningfully different, safer starting point than averaging raw ordinal ranks, whose scale itself depends on universe size. But normalized scale isn't the same as equal measurement precision: a percentile computed from 800 names is a coarser grid than one from 2000 names, so two days' 0.80 values carry different amounts of real information even though they print identically. If the universe size jumps sharply inside the averaging window -- a batch of new listings added partway through -- you're averaging across two meaningfully different competitive fields that happen to share the same 0-1 scale, not two days of the same field. The fix isn't to distrust percentile averaging in general, it's to track universe size alongside the rank and flag or widen uncertainty specifically around known universe-size discontinuities, rather than assuming a rolling average is always apples-to-apples just because every input looks like a clean fraction.`,
    answer: `Percentile rank is already normalized to each day's own peer count, so unlike averaging raw ordinal ranks, averaging percentile ranks across days with different universe sizes is directionally fine -- a 0.80 means "top 20% of that day's universe" whether it's 800 or 2000 names. The real risk is granularity and discontinuity: a percentile from a smaller universe is a coarser, noisier measurement, and if the universe size jumps sharply inside your averaging window, you're blending two meaningfully different competitive fields that happen to share the same scale. Track universe size alongside the rank and flag or widen uncertainty right around known universe-size discontinuities, rather than assuming the rolling average is always comparable just because its inputs are percentages.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(3)
dates = pd.date_range("2026-01-01", periods=5, freq="B")

# universe grows from 800 to 2000 names mid-window -- a batch of
# new listings gets added starting day 3
universe_sizes = [800, 800, 2000, 2000, 2000]

records = []
for d, n in zip(dates, universe_sizes):
    scores = rng.normal(size=n)
    pct_rank = pd.Series(scores).rank(pct=True)
    # track one name's percentile each day, plus that day's universe size
    records.append({"date": d, "pct_rank": pct_rank.iloc[0], "universe_n": n})

panel = pd.DataFrame(records)
panel["rolling_rank"] = panel["pct_rank"].rolling(5).mean()
print(panel)
# the rolling average blends ranks measured against 800-name days
# with ranks measured against 2000-name days -- same 0-1 scale,
# different measurement granularity, right where universe_n jumps`,
    trap: `Assuming any feature already scaled to 0-1 (percentiles, z-scores, min-max) is automatically safe to average across time, since "they're all on the same scale." Same scale does not mean same measurement precision -- a percentile from a tiny peer set and one from a huge peer set look identical but carry very different amounts of real information.`,
    followUp: `Would the problem be worse or better if you rolling-averaged RAW ordinal rank (1, 2, 3...) instead of percentile rank across the same universe-size change? (Much worse -- raw rank's scale itself depends on universe size, so rank 400 means "median" in an 800-name universe but "top 20%" in a 2000-name universe; percentile rank at least fixes the scale, even though it can't fix the underlying granularity difference.)`,
  },
  {
    id: "qr-features-20261208-option-feature-moneyness-grid-interpolation",
    module: "features",
    title: "A put-call-ratio or IV-skew feature needs a fixed moneyness grid, because which strikes trade changes every day",
    difficulty: "core",
    question: `You want a daily "put-call volume ratio at 10% out-of-the-money" feature for each underlying. One day the available strikes are 5% apart, another day they're 2.5% apart, and the exact strike nearest 10% OTM shifts as the stock price moves. Why can't you just filter rows where strike equals a fixed dollar level, and what do you do instead?`,
    thinking: `The feature is defined in MONEYNESS space -- strike divided by spot, a relative distance from the current price -- not in fixed dollar terms, so a fixed dollar strike level means something different every single day the stock price moves. The available strikes aren't a feature of your choice either; they're whatever the exchange lists that day, often an irregular grid that shifts as the stock's price range changes. Filtering for strike == spot * 1.10 almost never hits an actual listed strike exactly, so you need to interpolate: compute each day's moneyness for every listed strike, then interpolate onto your TARGET moneyness level of 1.10 from whatever real strikes sit closest on each side. Treat this as the same kind of reindex/interpolate problem as aligning mismatched timestamps across two series -- the axis is moneyness instead of time, but the tool is the same idea.`,
    answer: `Moneyness (strike/spot) is a relative measure, so a fixed dollar strike level means something different every day the stock price moves, and the exchange's actual listed strikes are an irregular grid you don't control -- filtering for an exact dollar match almost never hits a real strike. Instead, compute each day's moneyness for every listed strike, then interpolate (e.g. np.interp) onto your target moneyness (1.10) from the nearest real strikes on either side -- the same reindex-and-interpolate pattern used to align two time series onto a common axis, just with moneyness as the axis instead of time.`,
    python: `import numpy as np

# one day's option chain: strikes change spacing as they move away from spot
spot = 100.0
strikes = np.array([95, 102.5, 107.5, 115])        # irregular, exchange-listed grid
moneyness = strikes / spot                          # 0.95, 1.025, 1.075, 1.15
put_call_ratio_by_strike = np.array([0.8, 1.1, 1.3, 1.6])

target_moneyness = 1.10  # "10% out-of-the-money" calls

# interpolate onto the TARGET moneyness from the real listed strikes around it
# (np.interp requires the x-array sorted ascending, which moneyness already is)
feature_value = np.interp(target_moneyness, moneyness, put_call_ratio_by_strike)
print(round(feature_value, 3))  # a blended value between the 1.075 and 1.15 strikes`,
    trap: `Rounding each day's strikes to the nearest 10% bucket and treating same-bucket strikes across different days as directly comparable. Because the available strikes shift daily, two days "in the same bucket" can be anchored to meaningfully different actual moneyness levels -- interpolation onto a fixed target preserves precision that bucketing throws away.`,
  },
  {
    id: "qr-features-20261209-rolling-apply-vs-vectorized",
    module: "features",
    title: "rolling().apply(custom_func) can be 50-100x slower than built-in rolling methods -- know when you actually need it",
    difficulty: "core",
    question: `You need a 20-day rolling feature. df["x"].rolling(20).mean() runs instantly on your full panel. A second feature, the 20-day rolling interquartile range, is written as df["x"].rolling(20).apply(lambda s: s.quantile(0.75) - s.quantile(0.25)) and takes minutes on the same panel. Why is the second one so much slower, and is there a faster way to get it?`,
    thinking: `pandas' built-in rolling methods -- mean, std, sum, quantile, and friends -- run in compiled code using an incremental update algorithm: as the window slides forward, it adds the new point and removes the old one rather than recomputing from scratch, roughly constant work per step. rolling().apply(custom_func) has no such shortcut: it calls your plain python function fresh on every single window, with real per-call python interpreter overhead and no incremental trick, closer to work proportional to the window size at every step. The interquartile range doesn't actually need a custom function at all -- rolling(20).quantile(0.75) and rolling(20).quantile(0.25) are both already built-in, individually vectorized, and can simply be subtracted afterward. The habit worth building: before reaching for apply(), check whether the computation decomposes into existing rolling primitives; save apply() for logic that genuinely can't be expressed that way.`,
    answer: `Built-in rolling methods run in compiled code with an incremental per-step update; rolling().apply(custom_func) instead calls your plain python function fresh on every window with no such shortcut, which is commonly 50-100x slower on a large panel. An IQR doesn't need apply() at all -- compute rolling(20).quantile(0.75) and rolling(20).quantile(0.25) separately, both vectorized, and subtract. Reserve apply() for computations that genuinely can't decompose into pandas' existing rolling methods.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
x = pd.Series(rng.normal(size=5000))

# SLOW: a plain python function called once per 20-row window,
# with no incremental shortcut available to it
iqr_apply = x.rolling(20).apply(lambda s: s.quantile(0.75) - s.quantile(0.25))

# FAST: both quantiles are built-in, compiled rolling methods -- subtract after
iqr_vectorized = x.rolling(20).quantile(0.75) - x.rolling(20).quantile(0.25)

print(np.allclose(iqr_apply.dropna(), iqr_vectorized.dropna()))
# True -- identical result, very different cost. On a wide panel (thousands
# of names x years of daily bars) the apply() version can take minutes
# where the vectorized version takes seconds`,
    trap: `Assuming raw=True on rolling().apply() (which passes a numpy array instead of a Series into your function) closes most of the speed gap. It helps some by trimming Series overhead per call, but the function is still invoked once per window inside the python interpreter -- it never gets the compiled incremental algorithm built-in methods use.`,
    followUp: `What about a genuinely custom window statistic, like a window's own linear-regression slope, with no pandas built-in equivalent? (Then apply() -- ideally raw=True, or dropping to numpy/numba directly for the heaviest cases -- is the right tool. The point isn't to avoid apply() always, it's to not reach for it on computations that already decompose into existing vectorized primitives.)`,
  },
  {
    id: "qr-features-20261210-winsorize-before-not-after-zscore",
    module: "features",
    title: "Winsorizing after z-scoring lets the very outliers you're trying to suppress distort the mean and std used to compute the z-score in the first place",
    difficulty: "core",
    question: `Your feature pipeline computes a cross-sectional z-score of a raw signal, then winsorizes the z-scored values by clipping anything beyond +/-3 to +/-3. A teammate points out this order is backwards. Why does it matter, and what's the right order?`,
    thinking: `Think about what the z-score's mean and std are computed FROM: the raw signal values, outliers included, since nothing has clipped them yet at that point. A few extreme raw outliers inflate the std used in the z-score formula, which COMPRESSES every other name's z-score toward zero -- the opposite of what winsorizing is meant to achieve, and it happens before you ever get a chance to clip anything. Clipping the z-scores afterward only trims the already-distorted output; it does nothing to undo the damage the outliers already did to the mean and std that produced every OTHER name's score. The fix is to winsorize the raw signal first, clipping to some percentile or MAD-based bound, THEN compute mean, std, and z-score on the already-cleaned values, so the outliers never get a chance to pollute the denominator in the first place.`,
    answer: `Winsorizing after z-scoring is too late -- the mean and std used in the z-score formula are already computed from the raw, un-clipped values, so a few extreme outliers inflate the std and compress every other name's z-score toward zero before any clipping happens; clipping the z-scored output afterward doesn't undo that. Winsorize the raw signal first, clipping to a percentile or MAD-based bound, then compute the mean, std, and z-score on the already-cleaned values.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
signal = pd.Series(rng.normal(0, 1, 199).tolist() + [40.0])  # one wild outlier

# WRONG order: z-score first (std is already inflated by the outlier),
# then clip the z-scored output
z_then_clip = (signal - signal.mean()) / signal.std()
z_then_clip_clipped = z_then_clip.clip(-3, 3)

# RIGHT order: winsorize the raw signal first, then z-score the clean values
raw_clipped = signal.clip(signal.quantile(0.01), signal.quantile(0.99))
clip_then_z = (raw_clipped - raw_clipped.mean()) / raw_clipped.std()

print("std used when z-scoring first: ", round(signal.std(), 3))
print("std used when winsorizing first:", round(raw_clipped.std(), 3))
print("a typical name's z-score, wrong order:", round(z_then_clip_clipped.iloc[0], 3))
print("a typical name's z-score, right order:", round(clip_then_z.iloc[0], 3))
# the right-order z-score is noticeably larger in magnitude -- the wrong
# order quietly compressed everyone else toward zero`,
    trap: `Assuming any order gives "basically the same result" since both winsorizing and z-scoring are meant to tame outliers in the same signal. They interact through a shared input, the std, in a specific direction -- only one order actually protects the std from the outlier it's trying to neutralize.`,
  },
  {
    id: "qr-features-20261211-rolling-zscore-ddof-short-window-nan",
    module: "features",
    title: "A rolling z-score's default sample standard deviation (ddof=1) is a wild, barely-estimated number on a window of just two or three observations -- min_periods controls when the feature starts, not whether that early value is numerically trustworthy",
    difficulty: "core",
    question: `You build a rolling 5-day z-score of a daily signal with rolling(5, min_periods=2).std(). The feature starts producing numbers as soon as 2 observations are available, but the very first couple of values swing wildly compared to later ones even though nothing unusual happened in the underlying data. Why, and what should you actually require before trusting an early rolling z-score value?`,
    thinking: `pandas' default std uses ddof=1, the sample standard deviation, which divides by (n - 1) rather than n -- at n=1 that's division by zero (NaN), and at n=2 you're estimating a standard deviation from literally one degree of freedom, an estimate with enormous sampling variance even if the true underlying volatility is perfectly constant. min_periods=2 only controls the point at which the rolling window starts returning a non-NaN number at all; it says nothing about whether that number is a numerically trustworthy estimate of the window's true dispersion. A z-score built from a wildly noisy, barely-estimated std in the denominator inherits all of that noise and can look like an extreme signal purely from estimation error, not from any real change in the underlying series. The practical fix is to set min_periods well above the bare minimum needed to avoid NaN -- closer to the window size itself, or at minimum a fixed floor like 10+ observations -- before treating an early rolling std as something safe to divide by.`,
    answer: `min_periods only controls when the rolling window stops returning NaN -- it doesn't make an early std estimate trustworthy. With ddof=1 (the default sample std), n=2 gives a standard deviation estimated from essentially no information, so a z-score built on it inherits huge estimation noise in its denominator and can swing wildly from pure sampling variance, not real volatility change. Set min_periods meaningfully higher than the bare NaN-avoiding minimum -- closer to the window size, or a fixed floor like 10+ observations -- before trusting an early rolling z-score.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
# a perfectly constant-volatility signal -- no real regime change anywhere
signal = pd.Series(rng.normal(0, 1, 30))

rolling_mean = signal.rolling(5, min_periods=2).mean()
rolling_std = signal.rolling(5, min_periods=2).std()
zscore = (signal - rolling_mean) / rolling_std

print("std at each of the first 5 days:", rolling_std.head(5).round(3).tolist())
print("z-score at each of the first 5 days:", zscore.head(5).round(3).tolist())
# the first couple of std values are wild, noisy estimates from n=2 or n=3 --
# NOT a sign that volatility actually changed`,
    trap: `Treating min_periods=1 (or 2) as "safely avoiding NaN" and leaving it there. It avoids NaN, but doesn't avoid a denominator so noisy it can manufacture a spurious extreme z-score out of a perfectly ordinary, constant-volatility signal.`,
  },
  {
    id: "qr-features-20261212-target-encoding-leakage-without-oof",
    module: "features",
    title: "Encoding a categorical feature by its own group's average forward return leaks the label into the feature unless computed strictly out-of-sample and excluding the row itself",
    difficulty: "core",
    question: `You want a "sector momentum" feature: each stock's sector's average forward 1-day return, over other stocks in that sector. You write df.groupby(['date', 'sector'])['fwd_ret'].transform('mean'). What's wrong with using transform('mean') directly on the same-day fwd_ret column this way, and how do you fix it?`,
    thinking: `transform('mean') computes the mean of fwd_ret across the WHOLE group -- including the row itself -- for the exact same day whose forward return you're trying to predict. That's not a feature, it's literally averaging in a scaled copy of the label you're about to feed a model as if it were an independent predictor: pure target leakage, and the kind that's easy to miss because the code looks like ordinary, clean, vectorized pandas. What you actually wanted was a feature usable BEFORE the forward return is known: a TRAILING average of peers' forward returns, built only from information available as of the current day, which means shifting by at least one period before aggregating. And even then, each stock's own historical return should typically be excluded from its own sector's peer average -- otherwise the feature is partly "what did I do, restated" rather than purely "what did everyone else do" -- which needs a leave-one-out computation (group sum minus self, divided by group count minus one), not a plain group mean.`,
    answer: `transform('mean') here averages in the very same-day fwd_ret value you're trying to predict for every stock in the group -- that's leakage, not a feature. The fix has two parts: shift the panel by at least one period so the feature only uses information available before the row it's predicting, and exclude each stock's own return from its sector's peer average using a leave-one-out computation (group sum minus self, divided by group count minus one), so the feature reflects what OTHER stocks did, not a restated version of the label.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": [1, 1, 1, 2, 2, 2],
    "sector": ["tech", "tech", "energy", "tech", "tech", "energy"],
    "stock": ["A", "B", "C", "A", "B", "C"],
    "fwd_ret": [0.02, -0.01, 0.03, 0.01, 0.00, -0.02],
})

# LEAKY: averages in the row's own same-day label
leaky = df.groupby(["date", "sector"])["fwd_ret"].transform("mean")

# FIX, step 1: shift so each day only sees the PRIOR day's realized returns
df = df.sort_values(["stock", "date"])
df["past_ret"] = df.groupby("stock")["fwd_ret"].shift(1)

# FIX, step 2: leave-one-out sector mean of past_ret (exclude the stock's own value)
grp = df.groupby(["date", "sector"])["past_ret"]
grp_sum = grp.transform("sum")
grp_count = grp.transform("count")
df["sector_momentum"] = (grp_sum - df["past_ret"]) / (grp_count - 1)

print(df[["date", "sector", "stock", "fwd_ret", "sector_momentum"]])`,
    trap: `transform('mean') on the current day's own label column looks like idiomatic, fast pandas and will silently produce an unrealistically strong backtest, since the feature is partially a copy of the answer.`,
    followUp: `Does rolling().mean() on a resampled per-sector panel avoid this automatically? (Only partly -- you'd still need to shift by at least one period before the rolling window, and you'd still need the leave-one-out exclusion handled separately, since a plain rolling mean over a sector-level series doesn't know to exclude any individual stock's own contribution.)`,
  },
  {
    id: "qr-features-20261213-tiny-group-neutralization-degenerate",
    module: "features",
    title: "Sector-neutralizing by demeaning within group turns into noise, not signal, the moment a sector has only two or three names on a given day",
    difficulty: "core",
    question: `Your universe has a GICS sub-industry with just 3 names on most days (a small, niche segment). You demean a factor within each sub-industry group every day as usual: df['neutral'] = df.groupby(['date','subindustry'])['factor'].transform(lambda x: x - x.mean()). For that 3-name group, is this neutralization doing anything meaningful, and what should you check before trusting it?`,
    thinking: `Demeaning within a group of size k removes exactly k-1 degrees of freedom of information from that group's k values -- for a 3-name group, you're estimating a group mean from only 3 observations and then subtracting it back out, which leaves very little independent information in the result. In the extreme, a 2-name group's demeaned values are forced to be exact mirror images of each other (one is always +d, the other always -d, for whatever d their original gap was), which isn't a real cross-sectional comparison, it's an identity. The output isn't wrong in a bug sense -- the arithmetic is correct -- but it's not doing what "neutralization" is supposed to do, which is separate a stock's factor value from a believable group-level average. Before trusting group-demeaned output, check the distribution of group sizes per day, not just the overall group count: a few huge sectors and a long tail of tiny ones is common, and tiny groups should either get pooled into a coarser grouping (sub-industry up to industry, or industry up to sector) or be excluded from the neutralized version of the signal entirely rather than silently kept with a degenerate adjustment.`,
    answer: `Demeaning a 3-name group estimates the group mean from only 3 points and removes it, which leaves almost no independent cross-sectional information in the result -- a 2-name group is degenerate outright, since the two demeaned values are forced to be exact negatives of each other. It's not a bug, but it defeats the purpose of neutralization. Check the distribution of group sizes per day before trusting group-demeaned output, and roll any group below a minimum size threshold (say 5-10 names) up to a coarser grouping level, or exclude those names from the neutralized signal rather than keep a degenerate adjustment.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-01-02"] * 6,
    "subindustry": ["chip_equip", "chip_equip", "chip_equip", "banks", "banks", "banks"],
    "factor": [1.0, 2.0, 9.0, 0.5, 0.6, 0.4],  # chip_equip: tiny niche group, banks: broad
})

group_sizes = df.groupby(["date", "subindustry"])["factor"].transform("size")
print(group_sizes.tolist())
# [3, 3, 3, 3, 3, 3] -- same count here, but in a real universe banks would be 40+, not 3

MIN_GROUP = 10
# roll any group below the threshold up to a coarser level instead of demeaning as-is
df["group_for_neutral"] = df["subindustry"].where(group_sizes >= MIN_GROUP, "OTHER_SMALL_GROUPS")

df["neutral"] = df.groupby(["date", "group_for_neutral"])["factor"].transform(
    lambda x: x - x.mean()
)
print(df[["subindustry", "group_for_neutral", "factor", "neutral"]])
# chip_equip (size 3, below threshold) gets pooled into OTHER_SMALL_GROUPS before demeaning`,
    trap: `Checking only the TOTAL number of distinct groups in the universe and concluding the grouping is fine, without ever checking the per-day, per-group row count -- a sector can have plenty of names overall while still having very few names on days the universe filter happens to exclude most of them (illiquid names, recent IPOs not yet eligible, names mid-corporate-action).`,
    followUp: `Would widening the group (sub-industry up to sector) always fix this? (It raises the average group size, but it also pools together businesses that may not actually share the same risk drivers, trading off neutralization statistical stability against neutralization economic relevance -- there's no group level that's simultaneously always large and always homogeneous.)`,
  },
  {
    id: "qr-features-20261214-sparse-coverage-daily-zscore-scale",
    module: "features",
    title: "Z-scoring a sparsely-covered alt-data sentiment feature each day gives it a wildly different absolute scale from one day to the next, for reasons that have nothing to do with sentiment changing",
    difficulty: "warmup",
    question: `You've built a daily news-sentiment score for each stock, but on any given day only the handful of names with fresh news actually get a real value -- everything else is NaN. A teammate cross-sectionally z-scores the feature each day (mean 0, std 1 across whatever names have a value that day), same as every other feature in the pipeline. Why does this particular feature behave worse under that treatment than a price-based feature like momentum does?`,
    thinking: `Z-scoring assumes the cross-section you're standardizing against is roughly the same population and roughly the same sample size every day, which is approximately true for a price-based feature like momentum -- essentially every liquid name has a price every day, so the mean and std it's measured against are stable samples of a consistent universe. Sentiment coverage breaks that assumption at the root: some days 400 names have fresh news, other days only 15 do, and the z-score's std is estimated from whatever tiny or huge sample happens to have coverage that day, not from a fixed reference population. A std estimated from 15 noisy sentiment scores is itself a noisy, unstable number, so dividing by it on a low-coverage day can blow up an otherwise-ordinary raw sentiment value into an extreme z-score purely because the denominator was poorly estimated that day -- the same raw sentiment reading could land near 0 on a heavy-news day and near plus or minus 3 on a quiet one, with the stock's actual news having changed nothing. The fix isn't a different normalization formula; it's recognizing that per-day cross-sectional stats computed on a tiny, variable-size sample are themselves the noise source, and either requiring a minimum daily coverage count before trusting the z-score, or standardizing against a rolling historical distribution of this feature's own values instead of that day's thin cross-section.`,
    answer: `Price-based features standardize against a large, stable daily population, so the mean and std are well-estimated every day. A sparsely-covered alt-data feature's daily cross-section can shrink to a handful of names, and a std estimated from a handful of noisy values is itself unstable -- dividing by it on a low-coverage day can turn an ordinary raw score into an extreme z-score purely from a badly-estimated denominator, with nothing about the actual sentiment having changed. Guard with a minimum-coverage threshold before trusting the daily z-score, or standardize against the feature's own rolling historical distribution instead of that day's thin cross-section.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
dates = pd.date_range("2024-01-01", periods=3, freq="D")

# day 1: wide coverage, stable std. day 2: thin coverage, noisy std.
coverage = {dates[0]: 400, dates[1]: 15, dates[2]: 400}
rows = []
for d, n in coverage.items():
    raw_scores = rng.normal(loc=0.1, scale=1.0, size=n)  # same true process every day
    rows.append(pd.DataFrame({"date": d, "raw_sentiment": raw_scores}))
panel = pd.concat(rows, ignore_index=True)

def zscore(group):
    return (group - group.mean()) / group.std(ddof=0)

panel["z"] = panel.groupby("date")["raw_sentiment"].transform(zscore)

# same underlying data-generating process every day, but the thin-coverage
# day's z-scores land on a very different scale purely from sample size
print(panel.groupby("date")["z"].agg(["std", "max"]))`,
    trap: `Diagnosing an extreme z-score on a given day as "the market reacting strongly to real news" when it's actually an artifact of that day's coverage count -- the raw sentiment score itself might be perfectly ordinary, and only the thin daily sample made its z-score look extreme.`,
    followUp: `Would requiring a minimum of, say, 50 names covered before emitting a z-score that day fully fix this? (It removes the worst cases but trades one problem for another -- on days just above the threshold the std is still noisier than on a 400-name day, so the scale instability is reduced, not eliminated, which is why standardizing against the feature's own historical distribution is often the more robust fix than any fixed daily coverage cutoff.)`,
  },
  {
    id: "qr-features-20261215-log-vs-simple-return-zscore-symmetry",
    module: "features",
    title: "Z-scoring a simple-return feature treats equal-and-opposite moves asymmetrically, because simple returns aren't symmetric in the first place",
    difficulty: "warmup",
    question: `You z-score a daily-return feature cross-sectionally and winsorize it at +/-3 standard deviations. A stock that doubles on the day and one that halves on the day should feel like equally extreme, mirror-image moves -- but when you check, their z-scores aren't mirror images. Why, and what's the one-line fix?`,
    thinking: `Simple returns aren't symmetric around zero the way they feel like they should be -- doubling is a +100% simple return, but the exact mirror-image price move, halving, is only a -50% simple return, not -100%. That asymmetry means a distribution of simple returns is inherently right-skewed even when the underlying price process is perfectly symmetric, so z-scoring simple returns bakes in a skew that has nothing to do with the stock and everything to do with which return convention you picked. Log returns, log(P_t / P_t-1), ARE symmetric for equal-and-opposite price moves by construction, because they're additive -- a round trip up then back down nets to exactly zero in log space, and doubling versus halving produces the exact same magnitude with opposite sign. Switching the underlying feature to log returns before z-scoring removes the artifact without changing anything about what you're actually trying to measure.`,
    answer: `Simple returns are skewed by construction: doubling is +100%, but halving (its mirror image in price terms) is only -50%, not -100%. Log returns ARE symmetric for equal-and-opposite price changes, since they're additive. Fix: z-score log(P_t / P_t-1) instead of the simple percent return, so winsorizing treats equally-extreme up and down moves the same way.`,
    python: `import numpy as np

p0 = 100.0
doubled = p0 * 2     # price doubles
halved = p0 * 0.5    # price halves -- the mirror-image move to doubling

simple_double = (doubled - p0) / p0   # +1.00  (+100%)
simple_half = (halved - p0) / p0      # -0.50  (-50%) -- NOT the mirror image of +100%

log_double = np.log(doubled / p0)     # +0.693
log_half = np.log(halved / p0)        # -0.693 -- exact mirror image

print(simple_double, simple_half)  # 1.0 -0.5 -- asymmetric magnitudes
print(log_double, log_half)        # 0.693 -0.693 -- symmetric by construction

# consequence for z-scoring: a cross-section of simple returns is right-skewed
# even if the true underlying moves are symmetric in log space
rng = np.random.default_rng(0)
log_moves = rng.normal(0, 0.05, 10_000)   # symmetric by construction
simple_moves = np.exp(log_moves) - 1       # same moves, converted to simple returns
print(round(float(np.mean(log_moves ** 3)), 4))                           # ~0 -- no skew
print(round(float(np.mean((simple_moves - simple_moves.mean()) ** 3)), 6))  # positive -- skewed`,
    trap: `Assuming winsorizing symmetrically at +/-3 std already "fixes" any skew in the underlying feature -- winsorizing clips tail outliers, it doesn't remove a systematic skew baked into the return convention itself, so the clip points land asymmetrically relative to true move size.`,
    followUp: `Does this matter for a short-horizon (1-day) return feature, where moves are small? (Much less, numerically -- log(1+r) is approximately r for small r, so the two conventions nearly coincide; the asymmetry only becomes practically significant for large moves, like earnings-day gaps or a crypto flash move.)`,
  },
  {
    id: "qr-features-20261216-cross-sectional-rank-vs-zscore-outlier-robust",
    module: "features",
    title: "Cross-sectional percentile rank is a robust alternative to z-scoring a feature, because rank only cares about ORDER, not magnitude, so one extreme value can't drag the whole scale around",
    difficulty: "warmup",
    question: `You z-score a feature cross-sectionally each day before feeding it to a model. On days when one name has a wild outlier value, the z-scores of every OTHER name on that day shift too, even though nothing about them changed. Why does that happen, and what's a simple fix?`,
    thinking: `A z-score's scale, the cross-sectional std on that day, is shared by every name on that day -- one extreme value inflates the std for the whole cross-section, so every other name's z-score shrinks toward zero purely because of someone else's extreme value, not because of any real change in its own relative standing. Percentile rank sidesteps this because it only asks where a value sits in the sorted order, which is completely insensitive to HOW extreme the most extreme value is -- a value that's the biggest of 500 names gets rank 1.0 whether it beats the second-place name by 1% or by 1000%. The cost is that rank throws away magnitude information entirely, which matters if the model actually needs to know not just the order but how large the gaps are.`,
    answer: `z-scoring shares one std across the whole cross-section that day, so one outlier inflates the std and shrinks everyone else's z-score even though nothing about them changed. Percentile rank only depends on sort order, not magnitude, so it's immune to that -- at the cost of discarding how large the gaps between names actually are.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-06-01"] * 5,
    "ticker": ["A", "B", "C", "D", "E"],
    "feature": [1.0, 1.2, 0.9, 1.1, 500.0],  # E is a wild outlier
})

# z-score: E's extreme value inflates the group std, shrinking A-D's z-scores too
df["z"] = df.groupby("date")["feature"].transform(lambda s: (s - s.mean()) / s.std())

# percentile rank: only sort order matters, so A-D are unaffected by E's magnitude
df["rank_pct"] = df.groupby("date")["feature"].rank(pct=True)

print(df)`,
    trap: `Assuming rank and z-score are interchangeable "normalization" choices -- they encode genuinely different information (order vs. magnitude), and swapping one for the other changes what the downstream model can learn.`,
    followUp: `Does rank have its own failure mode? (Yes -- ties. Decide up front whether tied values should share the average rank or break ties by a secondary key like market cap, since the default tie-handling can itself inject noise.)`,
  },
  {
    id: "qr-features-20261217-ewm-decay-before-rank-not-after",
    module: "features",
    title: "Building a time-decayed cross-sectional rank: decay the raw signal, then rank -- not the other way around",
    difficulty: "core",
    question: `You want a cross-sectional rank feature that weighs recent observations of a noisy signal more than old ones -- a "decayed rank." Someone suggests ranking the signal each day as usual, then taking an EWM average of the daily rank values over time. Does that give you a time-decayed rank?`,
    thinking: `pandas doesn't ship an "exponentially weighted rank" directly, so you have to build the decay yourself, and WHERE you insert it changes the answer. Averaging the RANK values over time with ewm is really just smoothing a sequence of already-discrete numbers -- it dampens day-to-day rank churn, but it has nothing to do with weighting recent raw observations more heavily, since rank() has already thrown away the magnitude information the decay needs to act on. Decaying the RAW signal first (ewm on the underlying values), and only then ranking the decayed result cross-sectionally each day, is the version that actually behaves like "recent observations count more": a name whose raw signal recently jumped gets a different decayed value, and therefore a different rank, than one whose jump happened long ago and has since decayed away.`,
    answer: `Decay the raw signal with ewm first, then rank the decayed value cross-sectionally each day -- not the reverse. Averaging rank values over time with ewm just smooths an already-discretized number and ignores how recent the underlying signal move was; decaying first lets a recent change in the raw signal actually show up as a different rank today than an old change that's since faded.`,
    python: `import numpy as np
import pandas as pd

dates = pd.date_range("2026-01-01", periods=6, freq="D")
raw = pd.DataFrame(
    {"AAA": [1, 1, 1, 5, 1, 1], "BBB": [2, 2, 2, 2, 2, 2], "CCC": [3, 3, 3, 3, 3, 3]},
    index=dates,
)

# WRONG direction: rank each day, then smooth the rank values over time --
# this just dampens rank churn, it doesn't weight recent raw moves more
rank_then_decay = raw.rank(axis=1).ewm(halflife=2).mean()

# RIGHT direction: decay the raw signal over time first, then rank cross-sectionally
decay_then_rank = raw.ewm(halflife=2).mean().rank(axis=1)

print(decay_then_rank.loc[dates[3]])  # AAA's recent spike shows up in today's rank
print(decay_then_rank.loc[dates[5]])  # by two days later, the spike has already decayed`,
    trap: `Applying ewm to the rank values instead of the raw signal -- it looks like a reasonable "smoothed rank" but it's smoothing position-in-the-cross-section, not recency of the underlying observation, which isn't the same thing as a decayed rank.`,
    followUp: `Does the decay window interact with the universe's own turnover? (Yes -- a name that enters the universe recently has a short ewm warm-up and an artificially unstable decayed value until enough history accumulates, same caveat as any ewm feature on a growing panel.)`,
  },
  {
    id: "qr-features-20261218-cross-sectional-zscore-zero-std",
    module: "features",
    title: "Cross-sectional z-scoring a thin or degenerate universe divides by a std of zero, producing inf/NaN that silently poisons downstream aggregates",
    difficulty: "warmup",
    question: `You z-score a feature cross-sectionally each day: (x - x.mean()) / x.std(), computed across all names trading that day. On a day where the universe only has two names with the same rounded value, you start seeing inf or NaN downstream, many days later, in a feature that's supposed to always be finite. What's happening, and what's the fix?`,
    thinking: `std() can legitimately come out to exactly zero -- either a genuinely thin universe that day (only one or two names, or all of them tied), or a feature that happens to be constant across the whole cross-section that day (a flag everyone shares, say). Dividing by zero std turns into NaN (0/0) or inf (nonzero/0), and because this is a vectorized operation, it doesn't raise -- it just sits there until some downstream aggregate (a sum, a correlation) touches it and produces garbage with no obvious connection back to the original cause. The fix isn't to suppress the divide, it's to make "no cross-sectional signal today" an explicit, visible state: require a minimum number of names and a minimum std floor before z-scoring a given day at all, and set the whole day to NaN with a count you can monitor in a coverage report, rather than letting the division run unguarded.`,
    answer: `std() can be exactly zero on a thin or degenerate cross-section, and dividing by zero silently produces inf or NaN rather than raising -- it then corrupts whichever downstream aggregate first touches it, often far from the original day. Guard explicitly: require a minimum cross-sectional count and a minimum std threshold before z-scoring a day, and set the whole day's z-scores to NaN (tracked in a coverage metric) when the guard fails, instead of letting an unguarded division run.`,
    python: `import numpy as np
import pandas as pd

dates = pd.date_range("2026-01-01", periods=3, freq="D")
# day 2 only has two names, both tied at the same value -- std is exactly 0
panel = pd.DataFrame(
    {"AAA": [1.0, 5.0, 2.0], "BBB": [2.0, 5.0, 3.0], "CCC": [3.0, np.nan, 4.0]},
    index=dates,
)

MIN_NAMES = 3
MIN_STD = 1e-8

counts = panel.notna().sum(axis=1)
stds = panel.std(axis=1)
valid_day = (counts >= MIN_NAMES) & (stds > MIN_STD)

z = panel.sub(panel.mean(axis=1), axis=0).div(stds, axis=0)
z.loc[~valid_day, :] = np.nan  # make "no signal that day" explicit, not inf/NaN by accident

print(z)
print("days dropped by the guard:", (~valid_day).sum())`,
    trap: `Patching the symptom with np.where(std == 0, 0, ...) to zero out the z-score instead of flagging the day as missing -- a 0 reads downstream as "this name is exactly average that day," when the honest statement is "there was no usable cross-sectional spread to score against."`,
    followUp: `How would you pick MIN_NAMES in practice? (Tie it to whatever downstream step consumes the feature -- e.g. if it feeds a decile rank, you need enough names for deciles to be meaningful at all, not just enough to avoid a literal division error.)`,
  },
  {
    id: "qr-features-20261219-fixed-absolute-winsorize-threshold-regime",
    module: "features",
    title: "Winsorizing a feature at a fixed absolute threshold instead of a percentile breaks the moment the feature's own scale shifts across regimes or universes",
    difficulty: "warmup",
    question: `A teammate winsorizes a momentum feature by clipping any value below -5 or above 5 before feeding it into the model, and it's worked fine in backtests on large-cap US equities for years. You extend the same feature to a small-cap universe, and performance degrades -- the clip is firing on a huge fraction of names every single day. What went wrong, and what's the more robust way to winsorize?`,
    thinking: `Ask what -5 and 5 actually encode: they were tuned, explicitly or by eyeballing a histogram, to the typical SPREAD of this specific feature on large-cap names in some specific period -- they are not a universal property of "momentum," they're a number that happened to sit a few standard deviations out for one universe's typical dispersion. Small caps have structurally higher return volatility, so the same raw feature routinely produces values beyond 5 for completely ordinary names, not just genuine outliers -- the fixed threshold stops doing its job (clipping the rare extreme tail) and starts doing a different, unintended job (clipping a large chunk of the normal distribution). The fix is winsorizing relative to the data's OWN spread each time you compute it -- clip at the 1st/99th cross-sectional percentile of that day's actual values, or some number of MADs from that day's median -- so the clip threshold adapts automatically to whatever universe and regime you're running it in, instead of carrying forward a number tuned for a different one.`,
    answer: `The -5/5 thresholds were implicitly tuned to large-cap return dispersion, not to momentum in general -- small caps have wider typical dispersion, so the same fixed cutoff clips a large share of ordinary names instead of just the rare extreme tail. Winsorize relative to the data's own spread instead: clip each day at that day's cross-sectional 1st/99th percentile (or a multiple of that day's MAD from the median), so the threshold adapts automatically to whatever universe or volatility regime is currently in play rather than carrying forward a number calibrated to a different one.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2026-01-01", periods=3, freq="D")

# small-cap panel: much wider typical dispersion than the large-cap feature
# the -5/5 thresholds were originally tuned on
panel = pd.DataFrame(
    rng.normal(loc=0, scale=4, size=(3, 500)),
    index=dates,
)

fixed_clip = panel.clip(lower=-5, upper=5)
pct_clipped_fixed = (panel.abs() > 5).mean(axis=1)
print("pct of names hit by the fixed +/-5 clip:", pct_clipped_fixed.round(3).tolist())
# a large fraction every day -- the "outlier" clip is now clipping ordinary names

# adaptive: percentile-based winsorization, recomputed fresh each day
lower = panel.quantile(0.01, axis=1)
upper = panel.quantile(0.99, axis=1)
adaptive_clip = panel.clip(lower=lower, upper=upper, axis=0)
pct_clipped_adaptive = ((panel.sub(lower, axis=0) < 0) | (panel.sub(upper, axis=0) > 0)).mean(axis=1)
print("pct of names hit by the 1st/99th pct clip:", pct_clipped_adaptive.round(3).tolist())
# pinned to ~2% by construction, in any universe or regime`,
    trap: `Re-tuning the fixed threshold once by eyeballing the new universe's histogram (say, bumping it to -9/9 for small caps) instead of switching to a percentile- or MAD-based rule. A re-tuned fixed number is still fixed -- it drifts out of calibration again the next time volatility regime-shifts or the universe composition changes, which a percentile-based clip handles automatically without anyone noticing or re-tuning anything.`,
    followUp: `Percentile winsorizing at 1%/99% always clips exactly 2% of names by construction, even on a day where nothing unusual happened. Is that a problem, and how does MAD-based winsorizing differ on that point? (It's a mild one -- percentile clipping always "finds" an outlier tail even when the day's distribution is genuinely well-behaved, slightly distorting an otherwise clean day; a MAD-based threshold, clipping anything beyond k times the median absolute deviation, can clip zero names on a quiet day and many on a turbulent one, which better matches what "outlier" should mean.)`,
  },
  {
    id: "qr-features-20261220-sequential-demean-vs-joint-regression-two-way-neutralization",
    module: "features",
    title: "Demeaning a signal by sector, then separately by cap-bucket on what's left, is NOT the same as jointly regressing out both at once when sector and cap-bucket are correlated with each other -- sequential neutralization can leave real exposure on the table",
    difficulty: "hard",
    question: `You want to neutralize a raw signal against both sector and market-cap bucket before using it, so a tech tilt or a large-cap tilt doesn't masquerade as alpha. A teammate's code does this in two steps: groupby("sector").transform to demean within sector, then groupby("cap_bucket") on the RESULT to demean again within cap bucket. Is that equivalent to regressing the signal on sector and cap-bucket dummies jointly and taking the residual? Why or why not?`,
    thinking: `Ask yourself what makes demeaning-by-group exactly equal to regression-residualizing against a dummy variable: that group membership is the only thing being controlled for, with no overlap in what each step removes. The moment you control for a second categorical dimension by demeaning sequentially, you're implicitly assuming the two groupings are orthogonal -- that cap-bucket composition is identical across every sector. In a real universe tech skews disproportionately large-cap and energy skews smaller, so the two dimensions correlate with each other. Sequential demeaning removes the sector mean first, but what's left still carries a correlated cap-bucket signature baked in from that first step, and demeaning a second time within cap-bucket partially fights its own prior step rather than cleanly separating two independent effects. Joint regression solves for both sets of dummy coefficients simultaneously, which correctly attributes an imbalanced, correlated design whether or not it happens to be balanced.`,
    answer: `No, they diverge whenever the two groupings are correlated -- which sector and cap-bucket usually are, since large sectors skew large-cap. Sequential groupby-demean implicitly assumes each dimension is orthogonal to the other; when that's false, demeaning by sector first bakes a cap-bucket-correlated pattern into the residual, and demeaning that by cap-bucket second doesn't cleanly undo it. Regressing on both sets of dummies jointly solves for both effects simultaneously and gets the right attribution regardless of how imbalanced or correlated the design is -- sequential demeaning is only a safe shortcut once you've checked the groupings are close to independent.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(1)
n = 500
sector = rng.choice(["tech", "energy"], size=n, p=[0.8, 0.2])
# cap bucket correlated WITH sector -- tech skews large-cap, energy skews
# small-cap, exactly the imbalanced design that breaks sequential demeaning
cap_bucket = np.where(
    sector == "tech",
    rng.choice(["large", "small"], size=n, p=[0.9, 0.1]),
    rng.choice(["large", "small"], size=n, p=[0.2, 0.8]),
)
signal = rng.normal(0, 1, n) + (sector == "tech") * 0.5 + (cap_bucket == "large") * 0.8
df = pd.DataFrame({"sector": sector, "cap_bucket": cap_bucket, "signal": signal})

# sequential: demean by sector, THEN demean the residual by cap_bucket
step1 = df["signal"] - df.groupby("sector")["signal"].transform("mean")
sequential = step1.groupby(df["cap_bucket"]).transform(lambda s: s - s.mean())

# joint: regress on both sets of dummies at once, take the residual
dummies = pd.get_dummies(df[["sector", "cap_bucket"]], dtype=float)
design = np.column_stack([dummies.to_numpy(), np.ones(n)])
beta, *_ = np.linalg.lstsq(design, df["signal"].to_numpy(), rcond=None)
joint = df["signal"].to_numpy() - design @ beta

print("max abs diff:", np.max(np.abs(sequential.to_numpy() - joint)))
# 0.6045 -- a large, non-trivial gap; sequential and joint do NOT agree here`,
    trap: `Assuming sequential demeaning is "basically the same, just simpler code" without ever checking whether the two groupings are actually balanced against each other. It often tests fine on a roughly balanced toy example and then quietly gives a biased result in production once the real universe's sector/cap correlation shows up.`,
    followUp: `Does the order of the sequential steps matter -- sector-then-cap-bucket versus cap-bucket-then-sector? (Yes -- when the groupings are correlated the two orderings generally give two different wrong answers, neither matching the joint regression; a procedure whose result depends on an arbitrary ordering choice isn't estimating a well-defined quantity, which is itself evidence the sequential approach isn't a safe approximation.)`,
  },
  {
    id: "qr-features-20261221-pca-compress-correlated-ratios-before-after-winsorize",
    module: "features",
    title: "Compressing 20 correlated valuation ratios into a handful of PCA components -- and why winsorizing happens before the PCA, not after",
    difficulty: "hard",
    question: `You have 20 valuation ratios (P/E, P/B, EV/EBITDA, and 17 close cousins) that are all highly correlated with each other. You want to reduce them to 3-4 components with PCA before feeding them into a cross-sectional model. Where does winsorization belong in that pipeline, and what's the risk of skipping it?`,
    thinking: `Think about what PCA actually optimizes: it finds the directions of maximum VARIANCE in the data, and variance is exactly the statistic a single extreme outlier distorts the most, since it enters as a squared deviation from the mean. If you run PCA on raw, un-winsorized ratios, the first principal component can end up pointed almost entirely at whichever handful of names have insane outlier values -- a near-zero book value blowing P/B up to 400 -- rather than capturing the genuine shared "cheap vs expensive" structure you actually want. Winsorize and standardize each raw ratio FIRST, per date, so every input is on a comparable, outlier-controlled scale, THEN run PCA across that cleaned cross-section. Winsorizing the PCA OUTPUT afterward doesn't fix this -- the component directions themselves are already corrupted by the time you see the output.`,
    answer: `Winsorize (and standardize) each of the 20 raw ratios per date BEFORE running PCA, not after. PCA chases directions of maximum variance, so one un-winsorized name with a near-zero denominator can single-handedly tilt a whole principal component toward itself instead of the genuine shared valuation structure you're trying to extract. Winsorizing the output components afterward can't undo that -- the component loadings were already fit on the contaminated data.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
ratios = pd.DataFrame(
    rng.normal(size=(500, 4)), columns=["pe", "pb", "ev_ebitda", "ps"]
)
ratios.loc[3, "pb"] = 400.0  # one name with a near-zero book value, a real outlier

def winsorize_zscore(s: pd.Series, lower=0.01, upper=0.99) -> pd.Series:
    # clip to percentile bounds FIRST, then z-score the clipped values --
    # this is a per-date cross-sectional operation in real use
    lo, hi = s.quantile(lower), s.quantile(upper)
    clipped = s.clip(lo, hi)
    return (clipped - clipped.mean()) / clipped.std()

cleaned = ratios.apply(winsorize_zscore)

# PCA via SVD on the cleaned, outlier-controlled inputs -- not the raw ones
centered = cleaned - cleaned.mean()
u, s, vt = np.linalg.svd(centered.to_numpy(), full_matrices=False)
components = centered.to_numpy() @ vt[:3].T  # first 3 PCs, 500 x 3

print(np.round(vt[0], 3))  # PC1 loadings -- should spread across all 4 ratios,
# not concentrate on "pb" alone the way it would on the raw, un-winsorized data`,
    trap: `Winsorizing only the final composite score after PCA, assuming that gives equivalent protection -- it doesn't. By the time you have the output components, the loadings that produced them were already fit on the contaminated inputs, so clipping the output just hides the symptom without fixing the actual distortion baked into the component directions.`,
    followUp: `What if one ratio has a structurally different scale and sign convention, like a short-interest ratio that's always positive and right-skewed? Correlation-based PCA already implicitly standardizes relative scale, but skew still distorts the winsorization bounds themselves -- consider a rank or log transform for that one feature before it enters the same winsorize-then-PCA pipeline as the rest.`,
  },
  {
    id: "qr-features-20261222-pca-linear-vs-autoencoder-nonlinear-compression",
    module: "features",
    title: "Compressing 15 correlated valuation ratios with PCA vs a small autoencoder -- when the linear assumption actually costs you signal",
    difficulty: "hard",
    question: `You've already got PCA compressing 15 correlated valuation ratios down to 3 components for your model. A colleague suggests swapping in a small autoencoder instead, claiming it'll capture more signal. When is that actually true, and what's the real cost of making the switch?`,
    thinking: `PCA finds the linear subspace that captures the most variance in your 15 ratios -- it's provably optimal if the ratios' true relationship to each other and to forward returns is linear, but it can't represent a genuinely nonlinear relationship, like two ratios that only jointly matter once their product crosses some threshold, or a relationship that saturates rather than growing in a straight line. An autoencoder's nonlinear activations CAN represent that kind of structure, so it's not a strictly dominated choice on paper. But the real tradeoff isn't capacity, it's overfitting risk and interpretability: PCA's components are fixed linear combinations you can inspect and explain, while an autoencoder's bottleneck is an opaque function learned on a finite, noisy cross-section with far more parameters free to memorize sample-specific noise. Reach for the extra complexity only once you've shown the linear components actually leave residual signal in forward returns.`,
    answer: `PCA is optimal only if the true structure linking your 15 ratios to each other and to returns is linear -- an autoencoder's nonlinear layers CAN capture more if the real relationship isn't, for example two ratios only mattering jointly past some threshold. The real cost is overfitting risk and interpretability: PCA's components are fixed, inspectable linear combinations, while an autoencoder's bottleneck is an opaque function fit with far more parameters on a noisy, finite cross-section. Justify the switch with evidence of residual nonlinear signal, not just more flexibility.`,
    trap: `Assuming "an autoencoder can represent anything linear PCA can, plus more" automatically means it WILL learn something better in practice. More representational capacity on a small, noisy panel just as often means more overfit noise, not more real signal -- extra flexibility without more real signal to find just gives the model more rope to hang itself with.`,
    followUp: `How would you actually test whether the nonlinear capacity is earning its keep? Compare each method's compressed features on OUT-OF-SAMPLE forward-return IC, not in-sample reconstruction error -- an autoencoder will almost always win on reconstruction error by construction, since that's literally what it's trained to minimize, and that tells you nothing about whether the extra structure it found is real signal or noise it memorized.`,
  },
  {
    id: "qr-features-20261223-ratio-of-sums-vs-mean-of-ratios-vwap",
    module: "features",
    title: "Rolling ratio-of-sums vs rolling mean-of-ratios for a VWAP-style feature -- they are not the same number",
    difficulty: "core",
    question: `You want a 20-day volume-weighted average price (VWAP) feature. One teammate computes (rolling 20-day sum of price times volume) divided by (rolling 20-day sum of volume). Another computes the rolling 20-day mean of each day's own (price times volume, divided by that same day's volume). Both claim to be computing VWAP. Why do these give different numbers, and which one is the real VWAP?`,
    thinking: `Walk through what each formula actually does to volume before the cross-day averaging happens. Ratio-of-sums divides a sum of (price times volume) by a sum of volume -- that's the textbook definition of a weighted average, and it naturally gives heavier-volume days more influence on the blended price, exactly what "volume-weighted" is supposed to mean. Mean-of-ratios instead divides INSIDE every single day's term first: (price times volume) divided by that SAME day's volume is just price, full stop, volume has already cancelled out before you ever average across days. So by the time the rolling mean runs, you're really just computing the unweighted rolling mean of price, dressed up to look volume-aware because volume appeared somewhere in the formula. This is the general mean-of-ratios-is-not-ratio-of-means trap: whenever you're tempted to divide first and average second, check whether the thing you divided by actually survives to influence the final cross-observation weighting, or whether it quietly cancelled out before the averaging step ever saw it.`,
    answer: `Ratio-of-sums is the real VWAP -- dividing a volume-weighted sum by total volume correctly gives heavy-volume days more weight in the blended price. Mean-of-ratios silently reduces to the unweighted rolling mean of price, because volume cancels out inside each day's own term before any cross-day averaging happens, so it never actually influences the weighting despite volume appearing in the formula.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "price": [100.0, 102.0, 98.0, 101.0],
    "volume": [1_000_000, 50_000, 900_000, 60_000],  # two heavy days, two light
})

# correct VWAP: ratio of rolling SUMS -- heavy-volume days dominate
# both the numerator and the denominator proportionally to their size
dollar_vol = bars["price"] * bars["volume"]
vwap_correct = dollar_vol.rolling(4).sum() / bars["volume"].rolling(4).sum()
print(vwap_correct.iloc[-1])
# roughly 99.9 -- pulled toward the two heavy-volume days (100, 98)

# wrong: rolling mean of each day's own ratio -- volume cancels inside
# every term BEFORE any cross-day averaging, so this is just mean(price)
daily_ratio = dollar_vol / bars["volume"]  # reduces to price, volume already gone
vwap_wrong = daily_ratio.rolling(4).mean()
print(vwap_wrong.iloc[-1])
# 100.25 -- equal-weights all four days, ignoring that two of them
# carried over 90% of the period's actual volume`,
    trap: `Believing a formula is volume-weighted just because volume appears somewhere inside it. If volume cancels out before the cross-day aggregation step runs, it never actually influenced the weighting, no matter how volume-aware the code looks at a glance.`,
    followUp: `What about computing it with rolling().apply(), passing volume in as explicit weights inside each window? Mathematically equivalent to the ratio-of-sums version, but far slower -- rolling().apply() falls back to a Python-level loop over each window instead of two vectorized rolling sums, so ratio-of-sums is still the version you want even once you understand the weighted-average math correctly.`,
  },
  {
    id: "qr-features-20261224-rank-method-version-drift",
    module: "features",
    title: "rank(pct=True)'s tie-breaking default can silently differ across pandas versions, breaking feature reproducibility",
    difficulty: "warmup",
    question: `You compute a cross-sectional feature with df.groupby("date")["signal"].rank(pct=True), promise your teammate it's deterministic, and then your nightly pipeline -- running on a newer pandas version after a routine upgrade -- produces slightly different feature values for dates with tied signal values, even though the raw input data hasn't changed at all. Why would simply upgrading a library silently change a "deterministic" calculation?`,
    thinking: `rank() isn't one formula, it's a family of tie-breaking policies -- average, min, max, first, dense -- controlled by the method parameter, and like most pandas functions with a behavior-defining keyword, it has a DEFAULT that you're implicitly relying on when you don't pass it explicitly. The default has long been "average" and usually still is, but the real lesson is broader than this one parameter: any time you call a pandas method and skip a keyword that controls tie-breaking, sort stability, or NaN handling, you're trusting that the library's default stays the one you tested against, across every future upgrade, forever. Ties matter here specifically because with continuous-looking factor values, exact ties are rare -- but a factor built from rounded or bucketed inputs (an integer rating, a coarse sentiment score) hits ties constantly, and that's exactly where an unstated default quietly becomes load-bearing.`,
    answer: `rank()'s tie-breaking behavior is controlled by its method parameter (average, min, max, first, dense), and omitting it means relying on whatever the library's current default happens to be -- a real risk across any future upgrade, not just a hypothetical one. The fix is pinning method= explicitly in the call itself, so the feature's behavior is documented in your own code rather than inherited silently from a library default that could change.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-12-24"] * 5,
    "ticker": list("ABCDE"),
    "signal": [3, 1, 1, 2, 3],   # two tied pairs: (A, E) and (B, C)
})

# WRONG WAY: relying on rank()'s current default tie-break with no
# explicit method= -- works today, is one library upgrade away from
# silently producing different numbers on identical input
implicit = df.groupby("date")["signal"].rank(pct=True)

# RIGHT WAY: pin the tie-break policy explicitly in the call, so the
# feature's behavior is documented in YOUR code, not inherited from
# whatever pandas currently defaults to
explicit = df.groupby("date")["signal"].rank(method="average", pct=True)

df["rank_pct"] = explicit
print(df)
# A and E (both 3) tie at the same high percentile; B and C (both 1)
# tie at the same low percentile -- and that tie-break choice is now
# pinned in code, immune to a future pandas default changing underneath it`,
    trap: `Assuming "the default has always worked in testing" means the default is safe to leave unstated in production code. A default that happens to match your expectation today is still an implicit dependency on the library's current behavior, and the failure mode -- silent numeric drift with no error, on an upgrade that touches nothing in your own code -- is exactly the kind of bug that's nearly impossible to trace back to its cause after the fact.`,
    followUp: `Does the same risk apply to groupby() itself, not just rank()? Yes -- sort=True is groupby's default and it's usually fine, but parameters like dropna and group_keys have defaults that materially change output shape, and the same discipline applies: pin anything that controls tie-breaking, sort order, or NaN handling explicitly wherever the exact behavior actually matters for a feature's reproducibility.`,
  },
  {
    id: "qr-features-20261225-12-1-momentum-skip-month",
    module: "features",
    title: "Constructing 12-1 momentum: why the standard momentum feature skips the most recent month instead of using the full trailing 12 months",
    difficulty: "core",
    question: `You're building a momentum feature as a 12-month trailing return for each stock, ranked cross-sectionally. A teammate tells you the textbook version actually skips the most recent month -- it's the return from 12 months ago to 1 month ago, not to today. Why would you deliberately throw away the most recent, presumably most relevant, month of data?`,
    thinking: `The thing you're trying to capture with momentum is medium-term trend continuation, and the most recent month has a different, contaminating statistical property: short-term reversal. Stocks that just had a strong one-month return tend to partially mean-revert over the next month, which is close to the opposite effect from momentum. If you compute a full 12-month trailing return including the most recent month, you're summing a genuine trend-continuation signal together with a reversal signal that points the other way, and the two partially cancel out, muddying what should be a cleaner signal. Skipping the most recent month isolates the part of the return history where momentum dominates and reversal hasn't kicked in yet. There's also a practical data concern: the most recent month's return can still be settling from a data or timing lag (late prints, corporate actions not yet adjusted), so excluding it is doubly protective.`,
    answer: `The most recent month carries short-term reversal, which is close to the opposite effect of momentum, so blending it into a 12-month trailing return partially cancels the signal you're trying to measure. Skipping it -- computing the return from 12 months ago to 1 month ago -- isolates the horizon where trend-continuation actually dominates. It's a documented empirical regularity (the "12-1" convention), not an arbitrary choice, and it also sidesteps any late-settling data in the most recent month.`,
    python: `import pandas as pd
import numpy as np

# monthly close prices, one column per stock, DatetimeIndex at month-end
rng = pd.date_range("2024-01-31", periods=15, freq="ME")
prices = pd.DataFrame(
    {"AAPL": np.linspace(150, 180, 15), "MSFT": np.linspace(300, 290, 15)},
    index=rng,
)

# naive full 12-month trailing return -- includes the most recent month,
# which carries short-term reversal that fights the momentum signal
naive_12m = prices.pct_change(12)

# 12-1 momentum: shift by 1 month BEFORE taking the 12-month return,
# so the window is [t-12, t-1], deliberately excluding month t itself
lagged = prices.shift(1)
momentum_12_1 = lagged.pct_change(11)   # 11 periods on the already-shifted series == months t-12 to t-1

latest_rank = momentum_12_1.iloc[-1].rank(ascending=False)   # cross-sectional rank`,
    trap: `Computing pct_change(12) and calling it "12-month momentum" without checking that it actually spans exactly 13 price points (t-12 through t), then being surprised the signal's forward-return correlation is weaker than the published 12-1 literature -- the missing skip-month step is the whole point of the convention.`,
    followUp: `If your data is daily rather than monthly, how do you translate "skip the most recent month" into a lag expressed in trading days, and does the skip window need to change for a less liquid universe?`,
  },
  {
    id: "qr-features-20261226-groupby-transform-sector-demean",
    module: "features",
    title: "Sector-neutralizing a feature with groupby('sector').transform('mean') -- why transform, not apply, and what happens when a sector has only one or two names",
    difficulty: "core",
    question: `You want to sector-neutralize a valuation feature: for every stock, subtract that stock's sector's cross-sectional mean on that day, so the result reflects relative value WITHIN sector rather than absolute level across sectors, which mostly just reflects which sectors happen to be cheap or expensive that day. How do you compute this efficiently in pandas, and what breaks for a thinly-populated sector?`,
    thinking: `The shape you need is "same shape as the input, one value per row" -- which is exactly what .transform gives you, as opposed to .apply or .agg which collapse each group down to a single summary row. groupby(['date','sector'])['feature'].transform('mean') broadcasts each group's mean back out to every row in that group, aligned on the original index, so you can subtract it from the original column directly with no separate merge step. Reach for apply only when the per-group computation isn't a simple reduction transform already knows -- transform is also meaningfully faster since it skips the overhead of a full split-apply-combine round trip through an arbitrary Python callable. The real landmine is sector size: a sector with exactly one name that day has a sector mean trivially equal to itself, so its demeaned value is always exactly zero, regardless of how extreme its raw feature value actually was -- not missing data, not an error, just a mathematically guaranteed zero that silently erases a real outlier's signal. A sector with two names has almost as degenerate a problem, just less exactly. Before trusting sector-neutral output, check the per-group count alongside the mean, and either exclude or flag tiny sectors rather than letting them pass through as spuriously neutral-looking zeros.`,
    answer: `groupby(['date','sector'])['feature'].transform('mean') returns one value per ORIGINAL row, each group's mean broadcast back to every member, unlike apply or agg which collapse to one row per group -- so you can subtract it from the feature column in place with no merge. transform is also faster since it skips the general apply machinery for a computation it already knows how to vectorize. The trap: a sector with only one name that day has sector mean equal to itself, so its demeaned value is mechanically zero no matter how extreme the raw value was -- check group sizes with transform('size') and flag or drop thinly-populated sectors instead of trusting a silently-perfect zero.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": ["2026-03-02"] * 6,
    "sector": ["Tech", "Tech", "Tech", "Energy", "Energy", "Utilities"],
    "feature": [1.2, 0.8, 1.5, -0.4, 0.1, 3.0],   # Utilities has only ONE name
})

# transform broadcasts each group's mean back to every row in that
# group, same length as df -- no separate merge needed
sector_mean = df.groupby(["date", "sector"])["feature"].transform("mean")
df["demeaned"] = df["feature"] - sector_mean

# always carry group size alongside -- it's the only signal that a
# demeaned value of exactly 0.0 might be structurally meaningless
df["sector_n"] = df.groupby(["date", "sector"])["feature"].transform("size")
print(df)
# the Utilities row demeans to exactly 0.0 -- not "neutral", just n=1

# a defensible policy: null out demeaned values from sectors below a
# minimum population instead of trusting the mechanically perfect zero
df.loc[df["sector_n"] < 3, "demeaned"] = np.nan`,
    trap: `Using .apply(lambda g: g - g.mean()) instead of transform. It gives the same numeric answer but is dramatically slower at universe scale -- a Python-level group loop instead of a vectorized broadcast -- and it's easy to accidentally return a differently-indexed object from the lambda that silently misaligns on concat.`,
    followUp: `How would you generalize this from a sector mean to a sector-and-market-cap-decile double sort, so stocks are only compared against peers that are both the same sector AND a similar size?`,
  },
];
