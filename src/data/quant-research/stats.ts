import type { QRQuestion } from "./index";

// ============================================================
// M6 -- Statistics for alpha research: IC and rank-IC,
// overlapping returns and Newey-West, autocorrelation,
// stationarity, multiple testing, bootstrap, in/out-of-sample,
// regimes, and the standard error of the Sharpe ratio.
// 13 questions: 3 warmup / 7 core / 3 hard.
// ============================================================

export const statsQuestions: QRQuestion[] = [
  {
    id: "qr-stats-20260922-power-analysis-ic",
    module: "stats",
    title: "How much data to detect an IC of 0.02",
    difficulty: "hard",
    question: `Before running a six-month pilot on a new signal, your PM asks: if the signal's TRUE mean IC is 0.02 and daily IC volatility is around 0.10 -- typical numbers -- how many days of data do we actually need to have a reasonable chance of detecting it as statistically significant? Do the calculation, not just the vibe.`,
    thinking: `Frame this as a power calculation, the question you should ask BEFORE collecting data, not after. You need the sample size where the true effect (mean IC of 0.02) sits far enough above the noise floor that a t-test would reject the null of zero IC with high probability, not just where it clears the bar once. The standard error of a mean IC from n days is IC standard deviation over the square root of n; to detect a true effect of size delta with power around 80% at the conventional 5% significance level, the rule of thumb is n is about 16 times (sigma over delta) squared -- the 16 bundles the usual z-scores for a two-sided 5% test at 80% power. Plug in sigma 0.10 and delta 0.02: the ratio squared is 25, times 16 is about 400 trading days -- roughly a year and a half, not six months. Under-power the test and you get an uninformative pilot: a true, real 0.02-IC signal will fail to clear significance in a six-month window more often than it succeeds, and a PM watching that outcome may kill a genuinely good signal for having "failed" a test that was never going to succeed regardless of the truth.`,
    answer: `Using the standard power-analysis rule of thumb, n is about 16 times (IC volatility over true mean IC) squared for 80% power at the 5% level. With IC volatility 0.10 and a true mean IC of 0.02, that ratio squared is 25, times 16 is about 400 trading days -- roughly a year and a half. A six-month pilot is meaningfully underpowered: a genuinely good 0.02-IC signal would fail to reach significance in that window more often than not, so a "failed" six-month pilot on a signal this size is weak evidence the signal is fake, not strong evidence.`,
    python: `import numpy as np
from scipy import stats

def days_needed(true_ic, ic_vol, alpha=0.05, power=0.80):
    z_alpha = stats.norm.ppf(1 - alpha / 2)   # two-sided test critical value
    z_power = stats.norm.ppf(power)           # extra margin for the power target
    n = ((z_alpha + z_power) * ic_vol / true_ic) ** 2
    return int(np.ceil(n))

n = days_needed(true_ic=0.02, ic_vol=0.10)
print(n)                       # ~392 trading days, ~1.5 years

# sensitivity: power collapses fast as the pilot window shrinks below n
for pilot_days in [63, 126, 252, 392, 500]:
    se = 0.10 / np.sqrt(pilot_days)
    t = 0.02 / se
    # approximate power of detecting a true IC of 0.02 at this sample size
    power_est = 1 - stats.norm.cdf(1.96 - t)
    print(pilot_days, round(t, 2), round(power_est, 2))
# a 126-day (six-month) pilot: power well under 50% -- a coin flip on
# whether a REAL signal even shows up as significant in that window`,
    trap: `Running the six-month pilot, seeing a t-stat of 1.3, and concluding "the signal doesn't work" without ever computing the power of the test that was run. An underpowered null result and a genuinely null effect produce statistically indistinguishable output -- the only way to tell them apart is to have done the power calculation BEFORE the pilot and sized the data window accordingly.`,
    followUp: `The PM says a year and a half is too long to wait before making a call. What are the two levers besides "wait longer" that would shrink the required sample size, and what does each one actually cost you?`,
  },
  {
    id: "qr-stats-01-information-coefficient",
    module: "stats",
    title: "The information coefficient",
    difficulty: "warmup",
    question: `What is the information coefficient (IC) of a signal, how do you compute it on a daily panel, and what is a realistic magnitude for a good equity signal?`,
    thinking: `Anchor the definition: the IC is the cross-sectional correlation, computed each date, between your signal's values and the forward returns those values were supposed to predict -- one number per date, "how well did today's ranking foresee tomorrow's winners". Then internalize the scale, because it is the most counterintuitive fact in the field: a GOOD daily equity signal has a mean IC around 0.02 to 0.05. A correlation of 0.03 sounds like nothing -- and per bet, it is. The reason it makes money is breadth: you place that slightly-better-than-coin-flip bet across thousands of stocks, thousands of times, and the law of large numbers grinds the tiny edge into a steady P&L. This is why quant research is a statistics discipline: your entire job is distinguishing a real 0.03 from a fake one, and at that magnitude the difference is invisible to eyeballs -- only careful inference can tell them apart.`,
    answer: `The IC is the per-date cross-sectional correlation between signal values and subsequent forward returns -- a daily score of ranking skill. You compute it per date and study the time series of ICs: its mean is the edge, its volatility the consistency. Realistic magnitudes are humbling: 0.02 to 0.05 mean IC is genuinely good for daily equity signals. Tiny per-bet edges become profits through breadth -- many stocks, many days.`,
    python: `import pandas as pd
import numpy as np

# df: long panel -- date, ticker, sig, fwd_ret (forward return
# already aligned PIT-correctly: strictly after signal time).

# Fully vectorized per-date correlation, no apply needed:
# corr(x, y) within a date = mean of zx * zy within that date.
def cs_zscore(col):
    g = df.groupby('date')[col]
    return (df[col] - g.transform('mean')) / g.transform('std')

zs = cs_zscore('sig')
zr = cs_zscore('fwd_ret')

# One IC per date: average cross-product of the two z-scores.
# (ddof mismatch is negligible for wide universes.)
ic = (zs * zr).groupby(df['date']).mean()

# The three numbers you quote in the interview:
ic_mean = ic.mean()                       # the edge, e.g. 0.03
ic_std = ic.std()                         # its day-to-day noise
icir = ic_mean / ic_std * np.sqrt(252)    # annualized IC ratio
# icir is a Sharpe-like ratio FOR THE SIGNAL: consistency of
# ranking skill before costs and construction choices.

# Also always plot ic.rolling(63).mean() -- a decaying IC is
# the classic signature of a crowded or dying signal.`,
    trap: `Computing one pooled correlation over all rows at once instead of per date. Pooling lets strong dates dominate weak ones and mixes cross-sectional skill with time-series effects -- the per-date IC series is the object of study, because its mean AND stability both matter.`,
    followUp: `Two signals both have mean IC 0.03, but one has IC volatility of 0.05 and the other 0.15. Which do you prefer and what ratio captures that? (The first -- the ICIR, mean over std of IC; consistency compounds.)`,
  },
  {
    id: "qr-stats-02-stationarity",
    module: "stats",
    title: "Stationarity: prices vs returns",
    difficulty: "warmup",
    question: `Why do we model returns rather than prices? Explain stationarity in plain terms and what goes wrong statistically when you correlate two price series.`,
    thinking: `Plain-language definition first: a series is stationary when its statistical character -- typical level, spread, correlation structure -- does not drift over time, so any window of history is a fair sample of the same underlying process. Prices flunk immediately: a stock at 40 dollars in 2015 and 400 in 2025 has no stable mean to revert to; a price series is roughly a random walk, an accumulation of shocks where each level is last level plus news. Returns -- percentage changes -- difference that accumulation away, leaving something with a stable-ish center near zero and comparable scale across time (only roughly: volatility itself clusters). Why care? Every statistic you compute assumes the sample represents one process. Correlate two independent random walks and you routinely get correlations near plus or minus 0.9 -- both drift somewhere over the sample, and any two drifts look "related". That is spurious correlation: t-stats and p-values computed on prices are unhinged from reality.`,
    answer: `Stationary means the process's statistical properties are stable over time, so averaging history is meaningful. Prices are non-stationary -- near random walks with no fixed mean -- so sample statistics on them do not converge to anything interpretable, and two unrelated trending series show huge spurious correlation. Returns are approximately stationary (mean near zero, though volatility clusters), which is why modeling, correlation, and regression happen in return space, not price space.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(7)
n = 2520   # ten years of daily data

# Two INDEPENDENT random walks -- fake 'prices' with zero
# true relationship by construction.
ra = rng.standard_normal(n)
rb = rng.standard_normal(n)
pa = pd.Series(100 + ra.cumsum())
pb = pd.Series(100 + rb.cumsum())

# Correlating PRICES: routinely enormous despite independence,
# because both series wander somewhere over the decade and any
# two wanderings co-trend or anti-trend by luck.
corr_prices = pa.corr(pb)        # often |corr| > 0.5

# Correlating RETURNS: near zero, as it should be.
corr_rets = pa.pct_change().corr(pb.pct_change())

# Do it 500 times to see it is systematic, not one unlucky draw:
walks = rng.standard_normal((500, 2, n)).cumsum(axis=2)
flat = pd.DataFrame({'a': walks[:, 0, :].ravel()})
# (In practice: loop the corr; the histogram of price-price
# correlations is spread across [-1, 1], while return-return
# correlations pile up tightly around 0.)`,
    trap: `Concluding "returns are stationary, so ordinary statistics are safe". Returns are only approximately stationary: volatility clusters and regimes shift, which is precisely why later cards need Newey-West corrections, block bootstraps, and regime analysis. Stationarity is a spectrum you manage, not a box you tick.`,
    followUp: `Your signal itself is built from prices (like a moving-average gap). Does the stationarity concern apply to signals too? (Yes -- a non-stationary signal makes thresholds and z-scores drift in meaning; check the signal's own distribution over time.)`,
  },
  {
    id: "qr-stats-03-sharpe-standard-error",
    module: "stats",
    title: "How many years to trust a Sharpe?",
    difficulty: "warmup",
    question: `A strategy shows a Sharpe ratio of 0.5 over three years of daily data. Roughly how uncertain is that estimate, and how many years would you need before it is statistically distinguishable from zero?`,
    thinking: `Build the intuition from the simplest case: the Sharpe ratio is a mean divided by a standard deviation, and the shaky part is the MEAN return -- means of noisy data converge painfully slowly, at a rate of one over the square root of the sample size. The workhorse approximation: the standard error (the typical estimation wobble) of an annualized Sharpe is roughly one over the square root of the number of YEARS. Three years: SE about 0.58 -- larger than the 0.5 estimate itself! The true Sharpe is plausibly anywhere from about -0.6 to 1.6. For a t-stat of 2 (the conventional bar for "probably not zero") you need SE about 0.25, i.e. roughly 16 years -- for a strategy most funds would kill after two bad quarters. Burn this in: at realistic Sharpe levels, performance track records carry shockingly little statistical information, which is why researchers lean on ICs across thousands of stocks (breadth manufactures sample size) rather than on a single portfolio's P&L history.`,
    answer: `Rule of thumb: the standard error of an annualized Sharpe is about one over the square root of the number of years. Three years gives SE around 0.58 -- bigger than the 0.5 estimate, so it is statistically indistinguishable from zero. To reach a t-stat of 2 you would need roughly 16 years. That is the punchline about track records: at realistic Sharpes they are mostly noise, which is why cross-sectional evidence with real breadth beats P&L eyeballing.`,
    python: `import numpy as np

# Approximate SE of the ANNUALIZED Sharpe over T years:
#   se ~= sqrt((1 + sr*sr/2) / T)
# The sr*sr/2 term adds the uncertainty of estimating the
# volatility in the denominator; for small sr it is minor and
# se ~= 1/sqrt(T) is the number to carry in your head.

def sharpe_se(sr, years):
    return np.sqrt((1.0 + 0.5 * sr * sr) / years)

sr = 0.5
se3 = sharpe_se(sr, 3)         # ~0.61 -- swamps the estimate
t3 = sr / se3                  # ~0.8 -- nowhere near 2

# Years needed for a t-stat of 2, solving t = sr / se(T) = 2:
years_needed = (1.0 + 0.5 * sr * sr) * (2.0 / sr) ** 2   # ~18

# The same logic as a table you can recite:
for s in [0.5, 1.0, 2.0]:
    yrs = (1.0 + 0.5 * s * s) * (2.0 / s) ** 2
    # sr=0.5 -> ~18y; sr=1.0 -> ~6y; sr=2.0 -> ~3y
    # High-Sharpe strategies prove themselves fast; low-Sharpe
    # ones essentially never do within a career.`,
    trap: `Thinking daily data rescues you: "three years is 756 observations!" Annualizing scales the mean and the noise together -- the information content depends on the Sharpe-per-observation, and 756 noisy days collapse back to the same three units of annual evidence. Sampling more finely does not add signal.`,
    followUp: `Your fund fires strategies after a one-year Sharpe below zero. For a TRUE Sharpe-0.5 strategy, roughly what fraction of years will trip that wire? (SE of a one-year Sharpe is about 1, so P(observed less than 0) is about 31% -- you fire a genuinely good strategy one year in three.)`,
  },
  {
    id: "qr-stats-04-rank-ic",
    module: "stats",
    title: "Rank-IC vs Pearson IC",
    difficulty: "core",
    question: `Most desks quote rank-IC (Spearman) rather than plain Pearson IC. What is the difference and why is rank-IC the default?`,
    thinking: `Pearson correlation measures LINEAR co-movement of the raw values; Spearman replaces both variables by their within-date ranks first, so it measures monotonic agreement -- did higher signal go with higher return, regardless of by how much. Ask what the data looks like on a bad day: daily stock returns have brutal outliers -- one biotech moving 60% on trial results. Pearson's products of deviations let that single stock dominate the entire date's correlation, so your IC series inherits the tails of the return distribution rather than measuring your ranking skill. Ranks cap every observation's influence at its ordinal position: the 60% mover counts as "first place", not as sixty times a normal day. There is also a fit-for-purpose argument: a long-short portfolio is BUILT from ranks -- you buy the top decile and sell the bottom -- so ordinal agreement is literally the thing that converts to P&L. The cost, as always with ranks: genuine magnitude information is discarded.`,
    answer: `Pearson correlates raw values and is dominated by return outliers -- one huge mover can own the whole date's IC. Spearman rank-IC correlates within-date ranks, capping each stock's influence and measuring monotonic agreement, which is also what a rank-built long-short portfolio actually monetizes. Hence rank-IC is the robust default; Pearson adds value only when you believe magnitudes carry real, tradeable information beyond order.`,
    python: `import pandas as pd
import numpy as np

# df: long panel -- date, ticker, sig, fwd_ret.

# Spearman = Pearson on ranks. Rank within each date first;
# pct=True normalizes for varying universe size.
df['sig_rk'] = df.groupby('date')['sig'].rank(pct=True)
df['ret_rk'] = df.groupby('date')['fwd_ret'].rank(pct=True)

def cs_z(col):
    g = df.groupby('date')[col]
    return (df[col] - g.transform('mean')) / g.transform('std')

# Per-date correlation of the RANKS -- vectorized as before.
rank_ic = (cs_z('sig_rk') * cs_z('ret_rk')).groupby(
    df['date']).mean()

# Pearson on raw values for comparison:
pear_ic = (cs_z('sig') * cs_z('fwd_ret')).groupby(
    df['date']).mean()

# Diagnostic worth quoting: dates where the two disagree most
# are dates with extreme return outliers -- inspect them.
gap = (rank_ic - pear_ic).abs().sort_values()
# If mean(rank_ic) >> mean(pear_ic), your Pearson edge was
# being destroyed by tails; if the reverse, your signal's
# alpha lives in the extremes -- worth knowing either way.`,
    trap: `Ranking the signal but not the returns "because returns are the ground truth". Spearman requires ranking BOTH sides; correlating ranked signal against raw returns is a hybrid that is still outlier-dominated on the return side.`,
    followUp: `Rank-IC is 0.04 but the long-short decile spread P&L is flat. Ordinal skill exists -- where is the money going? (The monotonicity may be concentrated mid-ranking with flat extremes, or costs and constraints eat the spread; check the decile-by-decile return profile.)`,
  },
  {
    id: "qr-stats-05-overlapping-newey-west",
    module: "stats",
    title: "Overlapping returns and Newey-West",
    difficulty: "core",
    question: `You evaluate a signal against 21-day forward returns, sampled DAILY, and get a t-stat of 6. Why is that t-stat inflated, and what is the Newey-West correction doing about it?`,
    thinking: `Look at two adjacent observations: Monday's 21-day forward return and Tuesday's share 20 of their 21 days. They are almost the same number -- you did not collect two pieces of evidence, you collected about one-twentieth of a new one. Ordinary t-stats assume independent observations: standard error scales as one over the square root of n, so pretending you have 2520 independent monthly-horizon returns when you effectively have about 120 shrinks the reported error bar by roughly the square root of 21 -- your t-stat of 6 deflates toward 1.3. Under the hood, overlap induces strong positive autocorrelation (correlation between a series and its own recent past) in the regression residuals. Newey-West repairs the standard error by adding covariance terms between residuals up to a chosen lag -- widening the error bar to account for how much neighboring observations echo each other. Set the lag at least equal to the overlap length. The coefficient estimate itself is untouched; only your CONFIDENCE in it was fake.`,
    answer: `Daily-sampled 21-day returns overlap: consecutive observations share 20 of 21 days, so the effective number of independent data points is about n over 21, and the naive standard error is understated by roughly the square root of 21. Newey-West computes a standard error that accounts for autocorrelated residuals up to a chosen lag -- set at least to the overlap -- restoring an honest error bar. Point estimates are unchanged; only the fake precision is removed.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.api as sm

# y: daily series of a signal-sorted portfolio's 21-day
# FORWARD return (one row per day -> heavy overlap).
# Question: is the mean of y significantly positive?

X = np.ones(len(y))     # regression on a constant = the mean

# Naive OLS: assumes every day is independent evidence.
naive = sm.OLS(y, X).fit()
t_naive = naive.tvalues[0]          # e.g. ~6 -- too good

# Newey-West (HAC = heteroskedasticity- and autocorrelation-
# consistent): widen the SE using residual autocovariances up
# to maxlags. Rule: maxlags >= overlap (21 here; padding up
# to ~30 adds robustness to residual autocorr beyond overlap).
nw = sm.OLS(y, X).fit(cov_type='HAC',
                      cov_kwds={'maxlags': 21})
t_nw = nw.tvalues[0]                # e.g. ~1.3 -- the truth

# Back-of-envelope check the interviewer loves: with overlap k,
# t_naive / sqrt(k) approximates the honest t.
approx = t_naive / np.sqrt(21.0)

# Overlap-free alternative: evaluate on NON-overlapping windows
# (every 21st day). Honest, simple, but throws away 20/21 of
# the rows -- Newey-West keeps them and fixes the inference.
y_nonoverlap = y.iloc[::21]`,
    trap: `"Fixing" it by shrinking maxlags until significance returns -- lag shopping is p-hacking with extra steps. The lag is set by the structure of the data (the overlap length), not by the answer you want.`,
    followUp: `Beyond overlapping windows, what else in a daily alpha's P&L series creates autocorrelated errors even at a 1-day horizon? (Volatility clustering, slow signals held for days, and asynchronous closes across markets -- HAC errors are rarely optional.)`,
  },
  {
    id: "qr-stats-06-autocorrelation",
    module: "stats",
    title: "Autocorrelation and effective sample size",
    difficulty: "core",
    question: `Your daily IC series has autocorrelation of 0.5 at lag 1. What does that mean concretely, and how does it change the significance of the mean IC?`,
    thinking: `Translate the number: today's IC being above its average makes tomorrow's IC likely above average too -- the series echoes itself, with each day roughly half-inheriting the previous day's deviation. Why would ranking skill echo? Because slow signals hold similar positions for days and regimes persist: a week where value works is followed by another. Now the statistical consequence: n autocorrelated observations contain less information than n independent ones. The classic adjustment for lag-1 autocorrelation rho: effective sample size is n times (1 - rho) over (1 + rho). At rho 0.5 that factor is one-third -- your 2520 days carry the evidentiary weight of about 840 independent days, so the naive standard error of the mean IC is understated by about the square root of 3, and t-stats shrink by ~42%. Same disease as overlapping returns, different vector -- which is why the cure is shared: Newey-West errors, or aggregate to a coarser frequency where the echo fades.`,
    answer: `Lag-1 autocorrelation of 0.5 means each day's IC deviation roughly half-persists into the next day -- observations echo rather than being fresh evidence. Effective sample size shrinks by the factor (1 - rho) over (1 + rho): one-third at rho 0.5, so the true standard error of the mean IC is about square root of 3 larger than naive, cutting the t-stat by roughly 42%. Use Newey-West errors or coarser aggregation before claiming significance.`,
    python: `import pandas as pd
import numpy as np

# ic: daily IC series (one value per date).

n = len(ic)
rho = ic.autocorr(lag=1)            # lag-1 autocorrelation

# Effective number of independent observations under an AR(1)
# (each value = rho * previous + fresh noise) approximation:
n_eff = n * (1 - rho) / (1 + rho)
# rho=0.5 -> n_eff = n/3. Every 3 days ~ 1 unit of evidence.

# Naive vs adjusted t-stat on the mean IC:
t_naive = ic.mean() / (ic.std() / np.sqrt(n))
t_adj = ic.mean() / (ic.std() / np.sqrt(n_eff))
# t_adj = t_naive * sqrt(n_eff / n) -- here ~0.58 * t_naive.

# Always LOOK at the autocorrelation structure, not just lag 1:
acf = pd.Series({k: ic.autocorr(lag=k) for k in range(1, 21)})
# Slow geometric decay -> AR(1)-ish, formula above is fine.
# Spikes at lag 5 or 21 -> weekly/monthly structure: think
# calendar effects or rebalance cycles, and use Newey-West
# with enough lags instead of the simple formula.`,
    trap: `Treating autocorrelation as merely a nuisance to correct. In the IC of a signal it is also information: high persistence means the signal is slow, implying lower turnover and costs -- but also fewer independent bets per year, so the same mean IC compounds into less Sharpe. The statistical echo and the economic speed are the same fact.`,
    followUp: `Where else does the signal's own autocorrelation (its day-to-day position stability) show up in strategy economics? (Turnover: autocorrelation near 1 means positions barely change -- cheap to trade; near 0 means full daily churn -- costs explode.)`,
  },
  {
    id: "qr-stats-07-multiple-testing",
    module: "stats",
    title: "Why 5 of 100 signals look great",
    difficulty: "core",
    question: `A summer intern tests 100 candidate signals and excitedly reports that 5 are significant at the 5% level. What do you tell them -- and what result WOULD have been interesting?`,
    thinking: `Walk through what "significant at 5%" promises: IF a signal has no real edge, there is still a 5% chance its t-stat clears the bar by luck -- that is the definition of the threshold, a false-alarm rate per test. Now run 100 tests of (suppose) pure-noise signals: the EXPECTED number of false alarms is 100 times 0.05 = 5. The intern's headline is a textbook realization of the null hypothesis -- the outcome you would predict if every one of the 100 signals were worthless. This is the multiple-testing problem, and it is the central occupational disease of quant research, because the industry's daily activity IS testing hundreds of ideas. What would impress? Far more hits than the false-alarm budget (say 20 of 100), effect sizes well beyond the threshold, hits clustered in a family with a shared economic story, or -- the gold standard -- the 5 survivors continuing to work on data untouched during the search.`,
    answer: `Five percent significance means a 5% false-alarm rate per test, so 100 tests of pure noise EXPECT five "discoveries" -- the intern has reproduced the null hypothesis, not found alpha. Interesting would be materially more hits than the false-alarm budget, much larger t-stats than the bar, an economically coherent cluster of hits, or survival on held-out data. Every selection step must be counted: the relevant question is always "how many things were tried".`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# 100 PURE NOISE 'signals': daily P&L with zero true mean,
# 5 years of daily data each. No skill anywhere by design.
n_sig, n_days = 100, 1260
pnl = rng.standard_normal((n_sig, n_days))

# t-stat of each signal's mean daily P&L:
t = pnl.mean(axis=1) / (pnl.std(axis=1) / np.sqrt(n_days))

n_hits = int((np.abs(t) > 1.96).sum())   # ~5, run after run
best = float(np.abs(t).max())            # ~2.8 typically

# The 'best backtest' is an order statistic, not an estimate:
# the expected MAXIMUM of N independent t-stats grows like
# sqrt(2 * ln(N)) even with zero skill anywhere.
exp_max = np.sqrt(2 * np.log(n_sig))     # ~3.0 for N=100

# Repeat the whole experiment many times to feel it:
reps = rng.standard_normal((200, n_sig, n_days))
tt = reps.mean(axis=2) / (reps.std(axis=2) / np.sqrt(n_days))
hits_per_rep = (np.abs(tt) > 1.96).sum(axis=1)
# hits_per_rep averages ~5 -- the intern's result, on repeat,
# from noise. Print the distribution and pin it to the wall.`,
    trap: `Only counting the tests that were RUN. The intern also eyeballed plots, tweaked definitions, and quietly dropped variants that looked bad -- informal selection is testing too. The true trial count is everything tried by everyone on the dataset, which is why fresh out-of-sample data is the only fully honest referee.`,
    followUp: `The 5 survivors are all variants of the same earnings-revision idea. Better or worse news than 5 unrelated hits? (Somewhat better -- correlated tests are closer to ONE test of one idea, and a shared economic story raises the prior; but they also share one failure mode.)`,
  },
  {
    id: "qr-stats-08-bonferroni-deflated-sharpe",
    module: "stats",
    title: "Correcting for the search",
    difficulty: "core",
    question: `Concretely, how do you adjust significance when you have tested N signals? Walk me through Bonferroni and the idea behind the deflated Sharpe ratio.`,
    thinking: `Start from what you want to control. Bonferroni controls the chance of even ONE false alarm across the whole family of N tests: divide the significance level by N. For 100 tests at a family-wide 5%, each test must clear 0.0005 -- a t-stat near 3.5 instead of 2. It is simple and safe but blunt: with many correlated tests it over-corrects, since 100 variants of one idea are not 100 independent chances to be fooled. The deflated Sharpe ratio attacks the same problem in the metric quants actually use: if you ran N independent noise backtests, the BEST Sharpe you would find grows in a predictable way -- on the order of the square root of 2 ln N over the sample length. So the honest benchmark for your champion strategy is not zero: it is the expected maximum of the noise you sifted through. The deflated Sharpe asks whether the champion beats THAT bar, additionally penalizing short samples and the fat-tailed, skewed returns that make Sharpe estimates noisier. Between the two sits Benjamini-Hochberg, which tolerates a controlled fraction of false discoveries -- often the right dial for research pipelines.`,
    answer: `Bonferroni: divide your significance level by the number of tests -- 100 tests at family-wide 5% means each needs p below 0.0005, t-stat near 3.5. Conservative, especially for correlated tests. The deflated Sharpe ratio reframes it for backtests: the best of N noise strategies has a predictably positive expected Sharpe, growing like the square root of 2 ln N over sample size, so your champion is judged against the expected best-of-noise, with further penalties for short history, skew, and fat tails. Benjamini-Hochberg is the middle path controlling the false-discovery rate.`,
    python: `import numpy as np
from scipy import stats

n_tests = 100
alpha_family = 0.05

# --- Bonferroni: per-test bar for a 5% family-wide error ---
alpha_each = alpha_family / n_tests          # 0.0005
t_bar = stats.norm.ppf(1 - alpha_each / 2)   # ~3.48 (two-sided)
# vs the naive single-test bar of 1.96. Roughly: each extra
# 10x of trials adds ~0.7-0.8 to the required t-stat.

# --- Deflated-Sharpe intuition: expected best-of-N noise ---
years = 5.0
# Expected max of N standard normal draws ~ sqrt(2 ln N);
# a noise strategy's Sharpe estimate over T years has SE
# ~ 1/sqrt(T), so the best of N noise backtests shows about:
exp_best_noise_sr = np.sqrt(2 * np.log(n_tests)) / np.sqrt(years)
# N=100, 5y -> ~1.36. A 'discovered' Sharpe of 1.2 after 100
# trials on 5 years is BELOW the bar luck alone sets.

# Same bar at other search intensities -- recite these:
for n in [10, 100, 1000]:
    bar = np.sqrt(2 * np.log(n)) / np.sqrt(years)
    # 10 -> ~0.96, 100 -> ~1.36, 1000 -> ~1.66 on 5y of data.
    # Industrial-scale search NEEDS long samples or live paper
    # trading to clear its own luck floor.`,
    trap: `Applying Bonferroni with N = the tests in the final notebook. N is the full search width: every parameter grid point, every discarded variant, every colleague's attempt on the same data. Understating N is how "3-sigma" discoveries die out-of-sample.`,
    followUp: `Your 100 signals have pairwise correlation around 0.8. Bonferroni demands t above 3.5 -- too harsh? What is the principled fix? (Yes; the effective number of independent tests is far below 100 -- estimate it from the correlation structure's eigenvalues, or control FDR with Benjamini-Hochberg instead.)`,
  },
  {
    id: "qr-stats-09-bootstrap",
    module: "stats",
    title: "Bootstrap confidence intervals",
    difficulty: "core",
    question: `Your strategy's Sharpe is 1.1 over eight years. Build a confidence interval for it without assuming returns are normal -- how does the bootstrap work and where does the naive version break for financial data?`,
    thinking: `The problem the bootstrap solves: the sampling distribution of the Sharpe -- how much the estimate would wobble across alternate histories -- has no trustworthy closed form when returns are skewed and fat-tailed, which they are. The bootstrap manufactures alternate histories from the one you have: resample n days WITH replacement from your return series, compute the Sharpe of that pseudo-history, repeat thousands of times, and read the confidence interval straight off the percentiles of the resulting distribution. The assumption you must interrogate: resampling days independently SHUFFLES time away, destroying autocorrelation and volatility clustering. If returns echo (and their squares always do), independent resampling understates how much a real alternate history could wander -- intervals come out too narrow, in the overconfident direction. The repair is the block bootstrap: resample contiguous blocks of 20-60 days, preserving short-range time structure inside blocks while still remixing the history.`,
    answer: `Resample the daily returns with replacement to build thousands of pseudo-histories, compute each one's Sharpe, and take percentiles -- e.g. 2.5th and 97.5th -- as the interval; no normality assumed anywhere. The catch: independent resampling destroys autocorrelation and volatility clustering, making intervals too NARROW for financial series. Use a block bootstrap -- resample contiguous chunks of roughly a month -- to keep local time structure. Expect an honest interval on 8 years of Sharpe 1.1 to be humblingly wide, roughly 0.4 to 1.8.`,
    python: `import numpy as np

# ret: 1-D numpy array of daily strategy returns, ~8 years.
rng = np.random.default_rng(0)
n = len(ret)
n_boot = 5000
ann = np.sqrt(252.0)

def sharpe(mat):
    # rows = bootstrap samples, columns = days
    return mat.mean(axis=1) / mat.std(axis=1) * ann

# --- Naive iid bootstrap: fully vectorized, no loop ---
# Each row of idx picks n random days WITH replacement.
idx = rng.integers(0, n, size=(n_boot, n))
sr_iid = sharpe(ret[idx])

# --- Block bootstrap: preserve short-range time structure ---
block = 21                      # ~1 month per block
n_blocks = int(np.ceil(n / block))
starts = rng.integers(0, n - block, size=(n_boot, n_blocks))
# Expand each start into a run of consecutive day indices:
offs = np.arange(block)
bidx = (starts[:, :, None] + offs[None, None, :])
bidx = bidx.reshape(n_boot, -1)[:, :n]
sr_blk = sharpe(ret[bidx])

ci_iid = np.percentile(sr_iid, [2.5, 97.5])
ci_blk = np.percentile(sr_blk, [2.5, 97.5])
# ci_blk is systematically WIDER -- the iid version was
# overconfident because it shuffled away vol clustering.
# If 0 sits inside ci_blk, eight years still has not proven
# this strategy -- consistent with the Sharpe-SE card.`,
    trap: `Bootstrapping the EQUITY CURVE or cumulative returns instead of the per-period returns -- cumulative series are dominated by their trend and resampling them is meaningless. Resample the increments, recompute the statistic from scratch each time.`,
    followUp: `Bootstrap the mean IC of a signal instead: what is the natural resampling unit, and why not resample individual (stock, day) cells? (Resample whole DATES -- cross-sectional dependence within a date is preserved; resampling cells pretends 3000 stocks on one day are independent draws.)`,
  },
  {
    id: "qr-stats-10-in-sample-out-of-sample",
    module: "stats",
    title: "In-sample vs out-of-sample",
    difficulty: "core",
    question: `Define in-sample and out-of-sample, explain why out-of-sample performance almost always disappoints, and describe how a disciplined research process protects its out-of-sample data.`,
    thinking: `Definitions first: in-sample (IS) is the data you touched while developing -- fitting, tuning, selecting, even just looking; out-of-sample (OOS) is data that had no influence on any choice you made. Why does OOS almost always come in worse? Selection bias, mechanically: whatever you shipped was chosen partly BECAUSE it scored well in-sample, and that score mixes true skill with luck that happened to fit that particular sample. Condition on "was selected as the best" and the luck component's expected value is positive -- in fresh data the luck resets to zero and only the skill persists. This is regression to the mean, the same reason a chart-topping fund disappoints next year. So expect a haircut -- practitioners plan for a third to a half of IS Sharpe evaporating. Discipline is about preserving OOS purity: decide the split before research starts, budget LOOKS at the holdout (each peek quietly converts OOS into IS), pre-register what will be evaluated, and keep a final untouched period for the go-live decision alone.`,
    answer: `In-sample is any data that influenced development -- fitting, tuning, or selection; out-of-sample is data with zero influence on any choice. OOS disappoints because selection inflates: the chosen strategy won partly by luck specific to the development sample, and luck does not travel. Plan for a 30-50% Sharpe haircut. Protect the holdout like production credentials: fix the split up front, strictly ration evaluations against it, pre-specify the metrics, and keep a never-touched final period for the launch decision.`,
    trap: `Believing a chronological train-test split is automatically out-of-sample. The moment you evaluate on the test period, adjust anything, and evaluate again, the test set has leaked into your decisions -- it is now in-sample with extra steps. OOS-ness is a property of the PROCESS, not of the date range.`,
    followUp: `Walk-forward evaluation refits the model each year on trailing data and trades the next year. Which problem does it solve, and which does it NOT solve? (It keeps each year's parameters honest; it does not fix SELECTION across ideas -- if you walk-forward 50 ideas and ship the best, the best-of-50 luck bias is fully intact.)`,
  },
  {
    id: "qr-stats-11-regime-dependence",
    module: "stats",
    title: "Regime dependence",
    difficulty: "hard",
    question: `A signal backtests with a Sharpe of 1.0 over 12 years, but a breakdown shows nearly all the P&L came from 2020-2022. How do you think about whether this signal is real, and would you allocate to it?`,
    thinking: `First reframe what the 12-year Sharpe is hiding: if the P&L is concentrated in 3 of 12 years, your evidence is closer to a 3-year sample than a 12-year one -- and you know from the Sharpe-SE card what 3 years proves (nearly nothing). Then ask WHY those years: was 2020-2022 a distinctive environment -- extreme volatility, retail flow, meme dynamics, near-zero rates? If the signal's economics only bind in that environment, you do not own a 1.0-Sharpe strategy; you own a conditional bet that pays when a specific regime recurs, and the honest questions become: what is the base rate of that regime, can you IDENTIFY it in real time (a regime you can only name in hindsight is not tradeable information), and what does the signal bleed in the other nine years? Also demand the mechanism: a story for why volatility or flow conditions activate this edge, stated BEFORE looking harder -- otherwise the regime analysis itself becomes another round of multiple testing, slicing until something explains.`,
    answer: `Concentration collapses the effective evidence from 12 years toward 3 -- statistically that proves very little. Diagnose the regime: what made 2020-2022 special, is there a mechanism linking that environment to the signal's economics, what is the bleed outside it, and can the regime be identified in real time rather than hindsight? I might allocate a small weight as an explicit conditional exposure with a regime monitor attached -- but never at a naive 1.0-Sharpe sizing, and only with a pre-stated mechanism, not a post-hoc story.`,
    python: `import pandas as pd
import numpy as np

# pnl: daily strategy P&L series over 12 years.
ann = np.sqrt(252.0)

# 1) Concentration diagnostics -- always run these first.
yearly = pnl.groupby(pnl.index.year).sum()
share = yearly / yearly.sum()
top3_share = share.sort_values().tail(3).sum()   # e.g. 0.95

# Sharpe with the golden years REMOVED -- the sceptic's number:
mask = ~pnl.index.year.isin([2020, 2021, 2022])
sr_ex = pnl[mask].mean() / pnl[mask].std() * ann  # e.g. 0.1

# 2) Regime conditioning -- test a MECHANISM, stated up front.
# Example hypothesis: the edge needs high market volatility.
# vix: daily VIX series aligned to pnl's dates.
hi_vol = vix > vix.rolling(756, min_periods=252).median()
sr_hi = pnl[hi_vol].mean() / pnl[hi_vol].std() * ann
sr_lo = pnl[~hi_vol].mean() / pnl[~hi_vol].std() * ann
# If sr_hi >> sr_lo AND the regime flag is computable in real
# time (rolling median above -- no full-sample stats!), you
# have a conditional strategy: trade it scaled by the flag.

# 3) Honesty check: how many regime definitions did you try
# before this one 'worked'? Each attempt is a test -- the
# multiple-testing meter keeps running here too.`,
    trap: `Dropping the good years and declaring the signal fake -- that is conditioning in the other direction. Some real strategies ARE crisis alpha, and deleting exactly the periods they are designed for is as biased as counting only them. The question is never "is it good without its best years" but "do I understand, and can I detect, when it pays".`,
    followUp: `Design the live monitor: what would make you cut this strategy after allocation? (Pre-commit: the regime flag being on while the strategy bleeds beyond its historical in-regime drawdown -- regime present but edge absent is the falsification, and it must be defined before the first dollar.)`,
  },
  {
    id: "qr-stats-12-is-ic-002-good",
    module: "stats",
    title: "Is an IC of 0.02 any good?",
    difficulty: "hard",
    question: `A signal shows a mean daily rank-IC of 0.02 over five years on a 2000-stock universe. Talk me through whether that is statistically real and whether it is economically worth trading.`,
    thinking: `Split the question in two, always. Statistical reality: you have roughly 1260 daily ICs; the t-stat is mean over standard error of the IC series -- with a typical IC volatility around 0.10, that is 0.02 divided by 0.10 over root 1260, about 7. Comfortably real, IF the IC series is not too autocorrelated (halve your enthusiasm and recheck with Newey-West if it is) and IF this signal was not the best of dozens tried (the multiple-testing meter again). Economic worth is a different bar: the fundamental law of active management approximates the information ratio as IC times the square root of breadth -- the number of INDEPENDENT bets per year. Naively 2000 stocks times 252 days is a huge breadth, but bets are correlated across stocks (sector factors) and across days (slow signals), so effective breadth is far smaller. Then costs: gross alpha per unit of turnover is thin at IC 0.02, so tradeability hinges on turnover, capacity, and what execution eats. Statistically real and economically marginal is a common -- and respectable -- verdict.`,
    answer: `Statistically: t-stat of the IC series is around 0.02 over (0.10 divided by root 1260), roughly 7 -- real, subject to autocorrelation and selection discounts. Economically: the fundamental law says IR is about IC times root of effective breadth, and effective breadth is far below stocks-times-days because bets correlate across names and time. After costs, an IC of 0.02 is typically worth trading only in a low-cost, high-breadth, multi-signal book -- valuable as one ingredient, rarely as a standalone strategy.`,
    python: `import pandas as pd
import numpy as np

# ic: daily rank-IC series, ~5 years (about 1260 values).
n = len(ic)

# --- Statistical reality ---
t_naive = ic.mean() / (ic.std() / np.sqrt(n))
rho = ic.autocorr(lag=1)
n_eff = n * (1 - rho) / (1 + rho)      # echo-adjusted evidence
t_adj = ic.mean() / (ic.std() / np.sqrt(n_eff))
# Quote t_adj, not t_naive -- and mentally subtract more if
# this signal was selected from a wider search.

# --- Economic worth: fundamental law, done honestly ---
icir_daily = ic.mean() / ic.std()
ir_annual = icir_daily * np.sqrt(252)  # pre-cost, pre-decay
# Equivalent statement: IR ~= IC * sqrt(breadth), where
# breadth = INDEPENDENT bets/year. 2000 stocks x 252 days is
# the fantasy ceiling; correlated names and sticky positions
# shrink it brutally. The ic series already embeds the
# cross-name correlation -- that is why icir uses ic.std().

# --- The cost gate, order-of-magnitude ---
# Gross spread P&L scales with IC; costs scale with turnover.
# Sketch: annual gross bps ~ k * IC ; annual cost bps ~
# turnover * cost_per_trade. At IC 0.02, doubling turnover
# for a slightly fresher signal usually LOSES money -- slow
# implementations of weak signals dominate fast ones.
daily_turnover = 0.15                  # fraction of book traded
cost_bps = 3.0                         # per unit traded
ann_cost_bps = daily_turnover * cost_bps * 252   # ~113 bps`,
    trap: `Quoting IR = IC times the square root of 2000 times 252 and announcing a double-digit information ratio. That formula needs INDEPENDENT bets; with sector structure across names and multi-day holding across time, effective breadth can be two orders of magnitude smaller than the row count.`,
    followUp: `Your book already runs six signals and this new one has 0.6 correlation to the composite. Does its standalone IC of 0.02 still matter? (Barely -- what matters is the INCREMENTAL IC of its component orthogonal to the existing book; regress it on the composite and evaluate the residual.)`,
  },
  {
    id: "qr-stats-13-signal-decay-or-bad-luck",
    module: "stats",
    title: "Dead signal or bad year?",
    difficulty: "hard",
    question: `A production signal that earned a Sharpe of 1.0 for six years has now returned roughly zero for 18 months. The PM asks: is it dead or just unlucky? How do you reason about this, and what do you recommend?`,
    thinking: `First accept the uncomfortable math: an 18-month Sharpe of a TRUE Sharpe-1.0 strategy has a standard error around 0.8 (one over root 1.5), so observing roughly zero is well within one-and-a-bit sigmas -- pure luck explains it easily, and no purely statistical test on 18 months of P&L will settle the question. That is the trap of the question: the P&L series alone cannot answer it on any useful timescale, so a good researcher reaches for FASTER, higher-breadth evidence. The IC series has thousands of cross-sectional observations per month -- test whether mean IC has dropped, not whether portfolio P&L has. Then interrogate mechanism and crowding: has the anomaly been published, have implementation costs risen, do crowding proxies (factor valuation spreads, short interest on the factor's legs, correlation of your book to known factor returns) show the trade is crowded? Decay in those diagnostics plus flat IC is evidence of death; flat P&L with intact IC points to costs, sizing, or construction. Recommend proportional action under uncertainty: scale down along a pre-agreed schedule rather than binary kill -- and note the meta-lesson: this decision rule should have been written BEFORE the drawdown, because deciding during one invites narrative-driven flip-flopping.`,
    answer: `Eighteen months of P&L cannot statistically separate dead from unlucky -- the standard error of an 18-month Sharpe is about 0.8, so zero is consistent with a true 1.0. Escalate to higher-breadth evidence: has the cross-sectional IC deteriorated, have costs or crowding proxies moved, is the economic rationale impaired -- published, arbitraged, structurally changed? If those diagnostics are intact, hold or trim modestly; if IC and mechanism have decayed together, wind down. Either way, act via a pre-committed de-risking schedule, not a discretionary kill in the middle of a drawdown.`,
    trap: `Running a significance test on the 18-month P&L and reporting "cannot reject that the strategy still works". Absence of evidence at this sample size is guaranteed regardless of the truth -- the test has essentially no power. The skilled move is switching to evidence with more observations per unit time, not torturing the P&L series.`,
    followUp: `Design the pre-commitment for the NEXT signal you launch: what goes in the decay protocol document? (Expected Sharpe and its SE by horizon, the IC threshold and lookback that triggers de-risking, crowding metrics to monitor, and a maximum drawdown that forces review -- all signed off before go-live.)`,
  },
  {
    id: "qr-stats-20260808-probabilistic-sharpe-ratio",
    module: "stats",
    title: "The probabilistic Sharpe ratio",
    difficulty: "hard",
    question: `A colleague reports an observed Sharpe of 1.4 over three years, and in the same breath a Probabilistic Sharpe Ratio (PSR) of 0.55 against a benchmark Sharpe of 1.0. Explain what PSR is doing that a plain t-test on the Sharpe does not, and why the 0.55 should worry you more than the headline 1.4 reassures you.`,
    thinking: `The plain-vanilla standard error of a Sharpe estimate, one over root n, assumes returns are normal -- zero skew, kurtosis of three. Real strategy returns usually are not: negative skew from short-vol or mean-reversion books, fat tails from crash risk, positive skew from trend-following. Those higher moments change the VARIANCE OF THE SHARPE ESTIMATOR ITSELF, not just the return distribution, and the naive formula ignores that entirely. PSR replaces it with an adjusted standard error that incorporates sample skewness and excess kurtosis, then asks a sharper question than "is the Sharpe positive": what is the probability the TRUE Sharpe exceeds some benchmark, given this adjusted uncertainty. A PSR of 0.55 against a modest benchmark of 1.0 means the corrected evidence barely clears a coin flip -- despite the flattering point estimate of 1.4, the return distribution's skew and kurtosis are wide enough that the confidence interval mostly overlaps mediocrity. The gap between the two numbers IS the finding: it says the point estimate is riding on unstable higher moments, not that the estimate itself is wrong.`,
    answer: `The naive Sharpe standard error assumes normal returns; PSR corrects it using the sample's skewness and kurtosis, since non-normal returns change the variance of the Sharpe ESTIMATOR itself. PSR then reports the probability the true Sharpe exceeds a chosen benchmark under that corrected uncertainty. A PSR of 0.55 versus benchmark 1.0 means the corrected evidence barely beats a coin flip, despite the headline 1.4 -- a strong signal that the return distribution's skew or fat tails (often negative skew from short-optionality strategies) make the point estimate far less trustworthy than it looks.`,
    trap: `Trusting the naive 1-over-root-n Sharpe standard error when the return distribution is visibly skewed. It understates uncertainty most exactly when it matters most -- for negatively skewed strategies like options-selling or merger arbitrage, where a few good years can mask a much wider true confidence interval.`,
    followUp: `This strategy is short-vol flavored -- negative skew, fat left tail. Does the PSR correction widen or narrow the confidence interval relative to what the naive normal assumption would suggest, and why does that matter for position sizing?`,
  },
  {
    id: "qr-stats-20260809-comparing-two-sharpes",
    module: "stats",
    title: "Is Strategy A's Sharpe really better than Strategy B's?",
    difficulty: "core",
    question: `Strategy A shows a 3-year annualized Sharpe of 1.4; Strategy B shows 0.9 over the same 3 years, and the two return streams have a 0.6 correlation with each other. A PM wants to allocate only to A. Is the gap statistically meaningful, and how do you test it properly?`,
    thinking: `Resist testing each Sharpe against zero separately and eyeballing "1.4 clearly beats 0.9" -- that ignores that the two estimates are correlated (built from overlapping market exposure) and ignores their individual sampling noise, both of which are large at 3 years. The right tool is a paired test for the DIFFERENCE of two Sharpes that accounts for their correlation -- the Jobson-Korkie test, with Memmel's correction to the standard-error formula, builds a standard error for (SR_A minus SR_B) that shrinks as the two strategies' correlation grows, because if they are highly correlated their common noise partially cancels in the difference. With correlation 0.6 and only 3 years of daily data, the standard error on a 0.5 Sharpe gap is often close to the gap itself, so the test frequently fails to reject "no real skill difference" even though 1.4 sounds obviously better than 0.9.`,
    answer: `Do not compare Sharpes against zero separately -- test the DIFFERENCE directly with a paired test like Jobson-Korkie (Memmel's corrected version), which builds a standard error for SR_A minus SR_B that accounts for the correlation between the two return streams. At 0.6 correlation and only 3 years of data, the standard error on a 0.5 Sharpe gap is often comparable to the gap itself, so "1.4 beats 0.9" frequently is not statistically distinguishable from noise. Report the test statistic, not the raw difference.`,
    python: `import numpy as np

def jobson_korkie_memmel(ret_a, ret_b):
    # ret_a, ret_b: aligned daily return series for the two strategies
    n = len(ret_a)
    mu_a, mu_b = ret_a.mean(), ret_b.mean()
    sig_a, sig_b = ret_a.std(), ret_b.std()
    rho = np.corrcoef(ret_a, ret_b)[0, 1]      # correlation between the two streams

    sr_a, sr_b = mu_a / sig_a, mu_b / sig_b     # DAILY sharpes (annualize after the test)

    # Memmel (2003) corrected variance of (sr_a - sr_b) under the null sr_a == sr_b
    var_diff = (1.0 / n) * (
        2 - 2 * rho
        + 0.5 * sr_a**2 + 0.5 * sr_b**2
        - rho**2 * (sr_a**2 + sr_b**2) / 2
        - rho * sr_a * sr_b
    )
    z = (sr_a - sr_b) / np.sqrt(var_diff)
    return z, sr_a * np.sqrt(252), sr_b * np.sqrt(252)

# ret_a, ret_b: 3 years of daily returns for the two strategies (~756 obs each)
# z, ann_a, ann_b = jobson_korkie_memmel(ret_a, ret_b)
# |z| < ~2 despite ann_a=1.4 vs ann_b=0.9 is common at this sample size --
# the headline gap looks large; the test says it is not distinguishable from luck`,
    trap: `Concluding the comparison is settled because each Sharpe individually clears its own significance-against-zero test. Two strategies can both be individually "significant" while their DIFFERENCE is not -- significance of A and significance of B do not imply significance of A minus B, especially when they share correlated market exposure.`,
    followUp: `The PM says correlation between A and B is irrelevant because the fund will run them both anyway, not choose one. Does the correlation still matter for the ALLOCATION decision even if not for the "which is better" question -- and in which direction?`,
  },
  {
    id: "qr-stats-20260810-multiple-testing-correction",
    module: "stats",
    title: "Bonferroni vs Benjamini-Hochberg for a signal search",
    difficulty: "hard",
    question: `You backtested 200 candidate signals overnight and 11 of them show a t-stat above 2 (the usual "significant" bar). Before telling anyone you found 11 real signals, how do you correct for the fact that you ran 200 tests, and how do Bonferroni and Benjamini-Hochberg differ in what they protect against?`,
    thinking: `Start from the base rate under pure noise: at a t-stat-2, roughly-5%-false-positive-rate threshold, testing 200 pure-noise signals should produce about 10 false hits by chance alone -- so 11 hits out of 200 is close to exactly what you would expect if NONE of them were real, which is the whole point of running this correction before getting excited. Bonferroni controls the family-wise error rate, the probability of ANY false positive across all 200 tests, by dividing the significance threshold by the number of tests -- simple and conservative, but punishing as the test count grows, and it treats one false positive among 200 real signals as catastrophic, an odd thing to want when you plan to further validate survivors anyway. Benjamini-Hochberg instead controls the false discovery rate, the expected PROPORTION of your surviving hits that are false, via a rank-dependent step-up threshold -- far less conservative, and the more common professional choice for an initial screen precisely because you expect additional validation, out-of-sample testing or a mechanism check, on whatever survives.`,
    answer: `At a t-stat-2 threshold and 200 pure-noise tests, roughly 10 false positives are expected by chance alone -- 11 hits is nearly indistinguishable from zero real signals, which is why the correction has to run before anyone gets excited. Bonferroni divides the significance threshold by the test count to control the probability of ANY false positive across the family -- simple but very conservative at 200 tests. Benjamini-Hochberg instead controls the expected FRACTION of survivors that are false, via a rank-dependent step-up threshold, which is less punishing and the standard choice for an initial screen you intend to further validate rather than trust outright.`,
    python: `import numpy as np
from scipy import stats

# t_stats: array of 200 t-statistics, one per candidate signal
rng = np.random.default_rng(0)
t_stats = rng.standard_normal(200)          # simulate: ALL 200 are pure noise
p_values = 2 * (1 - stats.norm.cdf(np.abs(t_stats)))   # two-sided p-values

naive_hits = (p_values < 0.05).sum()
print("naive hits at p<0.05:", naive_hits)   # ~10, purely by chance

# Bonferroni: divide the threshold by the number of tests -- controls
# P(any false positive) across the whole family, very conservative
bonf_thresh = 0.05 / len(p_values)
bonf_hits = (p_values < bonf_thresh).sum()
print("Bonferroni hits:", bonf_hits)         # typically 0 on pure noise

# Benjamini-Hochberg: sort p-values, find the largest rank k where
# p(k) <= (k / n) * alpha, reject all hypotheses up to that rank
sorted_p = np.sort(p_values)
n = len(sorted_p)
bh_line = (np.arange(1, n + 1) / n) * 0.05
below = sorted_p <= bh_line
bh_cutoff = sorted_p[below].max() if below.any() else 0.0
bh_hits = (p_values <= bh_cutoff).sum()
print("BH hits:", bh_hits)                   # controls the FALSE DISCOVERY rate`,
    trap: `Reporting the 11 raw hits as "11 signals found" without ever stating how many candidates were screened. The count of hits is meaningless without the denominator -- the same 11 hits out of 20 tests would be a strong result, and out of 2000 tests would be pure noise, and omitting the denominator, accidentally or not, is how p-hacked results get published.`,
    followUp: `BH flags 3 signals as surviving at a 5% false discovery rate. Does that mean you should trust those 3 as real, or is there a further validation step multiple-testing correction cannot substitute for?`,
  },
  {
    id: "qr-stats-20260811-cointegration",
    module: "stats",
    title: "Cointegration: why correlated is not enough for pairs trading",
    difficulty: "hard",
    question: `Two stocks in the same industry show 0.85 correlation of daily returns. A junior researcher wants to build a mean-reverting pairs trade on their price spread using that correlation as justification. Why is high return correlation not sufficient, what does cointegration actually require, and how do you test for it?`,
    thinking: `Separate what each statistic is about. Return correlation measures whether the two series MOVE together on the same day -- both react to shared industry and market news, so their daily changes rise and fall in sync. A pairs trade instead bets that the SPREAD between price LEVELS reverts to a stable mean over time, which is a completely different property: two stocks can share almost every daily shock (high return correlation) while their price levels drift apart forever with no restoring force, because a shared daily shock says nothing about whether there is a long-run equilibrium tying the two levels together. Recall from the data-stationarity card that individual price series are typically non-stationary random walks; cointegration is the special property that some linear combination of two non-stationary series -- the spread, with the right hedge ratio -- IS stationary, meaning it has a stable mean it keeps reverting to. The standard test, Engle-Granger, works in two steps: regress one price on the other by OLS to estimate the hedge ratio, then run an Augmented Dickey-Fuller test on the regression's residual (the implied spread) for a unit root; rejecting the unit root is evidence the spread is stationary and therefore the pair is cointegrated. A subtlety worth flagging: Engle-Granger's OLS step is not symmetric -- regressing A on B versus B on A can give a different hedge ratio and a different test outcome -- which is exactly why Johansen's test is preferred for anything beyond a simple two-asset case.`,
    answer: `Correlation says the two series move together day to day; cointegration says their price LEVELS are tied by a long-run equilibrium, so some linear combination of them -- the spread, with the right hedge ratio -- is itself stationary and mean-reverting, which is the actual property a pairs trade needs. Two stocks can share high return correlation from common daily shocks while drifting apart in level forever, with no cointegration at all. Test with Engle-Granger: regress one price on the other for the hedge ratio, then run an Augmented Dickey-Fuller test on the residual spread for a unit root -- rejecting it is evidence of cointegration. The OLS step is not symmetric between the two assets, which is why Johansen's test is the more robust choice beyond a simple pair.`,
    python: `import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import coint, adfuller

# px_a, px_b: two price Series, same dates, same industry
rng = np.random.default_rng(0)
n = 1000
common_shock = rng.normal(0, 1, n).cumsum()          # shared daily shocks
drift_a = np.linspace(0, 5, n)                        # A drifts away from B
px_a = pd.Series(100 + common_shock + drift_a + rng.normal(0, 0.5, n))
px_b = pd.Series(100 + common_shock + rng.normal(0, 0.5, n))

ret_corr = px_a.pct_change().corr(px_b.pct_change())  # high: shared daily shocks
print("return correlation:", round(ret_corr, 2))       # looks promising on its own

# Engle-Granger: OLS hedge ratio, then ADF on the residual spread
hedge_ratio = np.polyfit(px_b, px_a, 1)[0]
spread = px_a - hedge_ratio * px_b
adf_stat, adf_p, *_ = adfuller(spread)
print("ADF p-value on spread:", round(adf_p, 3))       # NOT rejected here:
# the drift term means the spread itself is a random walk -- correlated
# shocks, but no equilibrium tying the two LEVELS together -- not cointegrated

# statsmodels' packaged version of the same two-step test:
eg_stat, eg_p, _ = coint(px_a, px_b)
print("coint() p-value:", round(eg_p, 3))`,
    trap: `Running the ADF test on the raw price difference A minus B instead of the OLS-implied residual A minus hedge_ratio times B. That silently assumes a hedge ratio of exactly one, which is rarely the right economic relationship between two stocks trading at different price levels or with different share counts outstanding -- it can miss a real cointegrating relationship or manufacture a fake one.`,
    followUp: `The cointegration test passes cleanly on 10 years of data, but the pairs trade has been losing money for the past 18 months. What do you check first? (Whether the cointegrating relationship itself has broken down recently -- test on a trailing rolling window rather than the full sample, since a structural change, like one company diverging fundamentally from its peer, can end a real historical cointegration relationship going forward even though the full-sample test still passes on stale evidence.)`,
  },
  {
    id: "qr-stats-20260812-block-bootstrap",
    module: "stats",
    title: "Block bootstrap for autocorrelated strategy returns",
    difficulty: "hard",
    question: `You want a bootstrap confidence interval for your strategy's annualized Sharpe ratio. Your daily returns have first-order autocorrelation of about 0.15 from overlapping signal decay. A teammate resamples individual days with replacement, the standard iid bootstrap. What's wrong with that, and what should you do instead?`,
    thinking: `The iid bootstrap resamples single observations independently, which implicitly assumes the observations ARE independent -- exactly what a 0.15 autocorrelation contradicts. Shuffling single days with replacement destroys the real day-to-day dependence in the series, so the resulting bootstrap distribution of Sharpe is narrower than the truth: the CI understates real uncertainty and gives false confidence. The fix is a block bootstrap: resample contiguous BLOCKS of consecutive days with replacement instead of single days, which preserves the within-block dependence and only breaks the weaker dependence across block boundaries. Block length is a genuine tuning choice -- too short and you're back to iid behavior; too long and you have too few effective blocks, which inflates variance the other way.`,
    answer: `iid resampling of individual days assumes independence, exactly what a 0.15 autocorrelation contradicts -- it shuffles away the real day-to-day dependence, so the bootstrap Sharpe distribution comes out too narrow and the CI understates the true uncertainty. Use a block bootstrap instead: resample contiguous blocks of consecutive days with replacement, which preserves the within-block dependence structure and only breaks the weaker dependence across block boundaries. Block length is a real choice -- too short collapses back toward iid, too long leaves too few effective blocks -- a common starting point is a handful of trading days per block for daily equity strategies.`,
    python: `import numpy as np

def sharpe(rets: np.ndarray) -> float:
    return rets.mean() / rets.std(ddof=1) * np.sqrt(252)

def block_bootstrap_sharpe_ci(rets: np.ndarray, block_len: int = 10,
                               n_boot: int = 2000, seed: int = 0) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    n = len(rets)
    n_blocks = int(np.ceil(n / block_len))
    boot_sharpes = np.empty(n_boot)

    for b in range(n_boot):
        # pick random block START indices, with replacement -- each block is
        # a CONTIGUOUS slice, so within-block autocorrelation survives intact
        starts = rng.integers(0, n - block_len + 1, size=n_blocks)
        sample = np.concatenate([rets[s:s + block_len] for s in starts])[:n]
        boot_sharpes[b] = sharpe(sample)

    return float(np.percentile(boot_sharpes, 2.5)), float(np.percentile(boot_sharpes, 97.5))

# compare against the iid version -- rng.choice(rets, size=n, replace=True) --
# and watch the confidence interval widen once blocks preserve dependence`,
    trap: `Reporting the iid bootstrap CI anyway because "the point estimate is the same either way." The point estimate often IS similar -- it's the WIDTH of the interval that's wrong, and a falsely narrow CI is exactly what makes a mediocre strategy look statistically significant when it isn't.`,
    followUp: `How would you pick the block length in a more principled way than guessing "10 days," using the return series' own autocorrelation function?`,
  },
  {
    id: "qr-stats-20260813-kendall-vs-spearman-ties",
    module: "stats",
    title: "Kendall's tau vs Spearman for signals with ties",
    difficulty: "core",
    question: `You're computing a rank correlation between a discrete credit-rating-style signal (only 7 distinct values across 500 names, so heavy ties) and forward returns. You default to Spearman's rank-IC, the usual choice. A teammate suggests Kendall's tau instead for this specific signal. What's the difference, and why does tie-heaviness matter for the choice?`,
    thinking: `Spearman's rank correlation is just Pearson correlation computed on RANKS instead of raw values -- and computing a rank requires a rule for ties, almost always average rank, where every tied observation gets the mean of the rank positions it collectively occupies. With only 7 distinct values across 500 names, huge blocks of names share identical average ranks, and Spearman is quietly evaluating a linear correlation between two variables that are mostly flat, tied plateaus rather than genuinely continuous rankings. Kendall's tau works completely differently: it counts, over every PAIR of observations, whether the two variables agree or disagree in relative order -- concordant versus discordant -- and by construction it has an explicit adjustment for tied pairs (tau-b) that neither inflates nor deflates the statistic from ties the way Spearman's average-rank trick implicitly can. The practical difference in a quant context: Kendall's tau is more directly interpretable as "probability of correctly ordering a random pair," which is closer to what a bucketed signal is actually promising you, and it tends to be more robust, though also noisier to estimate and much more expensive computationally at O(n^2) pairs versus Spearman's O(n log n) sort-based cost -- a real consideration once n is tens of thousands of names.`,
    answer: `Spearman correlates average ranks, and average-rank ties compress a heavily-discretized signal like a 7-bucket rating into a handful of tied plateaus, which can distort the correlation in ways that are hard to reason about. Kendall's tau instead counts concordant versus discordant PAIRS directly, with an explicit tie correction (tau-b), so it degrades more gracefully and predictably with heavy ties and maps more directly onto "probability of ranking a random pair correctly" -- a more natural read for a bucketed signal. Tradeoff: Kendall's tau is O(n^2) pairwise versus Spearman's O(n log n), which matters once your universe is large.`,
    python: `import numpy as np
import pandas as pd
from scipy import stats

rng = np.random.default_rng(0)
n = 500
rating = rng.integers(1, 8, n)              # only 7 distinct values -- heavy ties
noise = rng.normal(0, 1, n)
fwd_ret = 0.01 * rating + noise             # genuine but modest relationship

spearman_rho, _ = stats.spearmanr(rating, fwd_ret)
kendall_tau, _ = stats.kendalltau(rating, fwd_ret)   # tau-b: tie-corrected by default

print("spearman:", round(spearman_rho, 3))
print("kendall tau-b:", round(kendall_tau, 3))
# with 7-bucket ties this heavy, the two statistics are NOT directly
# comparable in magnitude to each other -- don't mix them across a report

# cost check: Kendall is O(n^2) pairwise comparisons vs Spearman's O(n log n)
# %timeit stats.kendalltau(rating, fwd_ret)    # noticeably slower at scale
# %timeit stats.spearmanr(rating, fwd_ret)`,
    trap: `Comparing a Spearman rho from one signal against a Kendall tau from another and treating them as the same scale of "how strong is the IC." They are different statistics built on different mechanics -- a 0.10 Kendall tau and a 0.10 Spearman rho do not represent the same strength of relationship, so mixing them across a signal-comparison report silently misranks the signals.`,
    followUp: `Your universe grows from 500 names to 8,000, and Kendall's tau now takes noticeably longer to compute in your daily IC pipeline. Is there a faster tau estimator that trades a small amount of accuracy for better than O(n^2) scaling?`,
  },
  {
    id: "qr-stats-20260814-heteroskedastic-robust-se",
    module: "stats",
    title: "Robust standard errors for cross-sectional regressions",
    difficulty: "hard",
    question: `You regress next-month return on a valuation signal, cross-sectionally, one regression per month. Large-cap names have much tighter residual variance than small-caps in every cross-section. Does that bias your coefficient estimate? Does it bias your standard errors, and what do you do about it?`,
    thinking: `Heteroskedasticity -- residual variance that differs systematically across observations, here by cap bucket -- doesn't bias the OLS coefficient itself; OLS stays unbiased as long as the mean relationship is right, it's just no longer the most efficient estimator (it doesn't downweight noisier small-cap observations). The real damage is to the STANDARD ERROR: the classical OLS formula assumes constant residual variance to derive itself, and once that's violated it gives you the wrong se -- direction depends on how variance correlates with your regressor -- which corrupts every t-stat and significance call built on top of it. Fix: heteroskedasticity-robust (White/Huber, commonly HC1) standard errors, which estimate the coefficient's variance directly from squared residuals instead of assuming they're all equal, with no need to know the exact functional form of the heteroskedasticity.`,
    answer: `No bias to the coefficient itself -- OLS stays unbiased under heteroskedasticity, just less efficient. The standard errors ARE biased though, since the classical formula assumes constant residual variance; once large-caps and small-caps have different residual variance, that formula is wrong and can overstate or understate significance. Fix by using heteroskedasticity-robust standard errors (White/HC1), which estimate variance from the squared residuals directly rather than assuming homoskedasticity.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(7)
n = 500
decile = rng.integers(1, 11, n)           # cross-sectional bucket, e.g. size decile
x = rng.normal(size=n)
noise_scale = (decile ** 2) / 8.0          # residual variance grows with decile: heteroskedastic
y = 0.5 * x + rng.normal(scale=noise_scale)

X = sm.add_constant(x)
classical = sm.OLS(y, X).fit()
robust = sm.OLS(y, X).fit(cov_type="HC1")  # White/HC1 heteroskedasticity-robust SEs

print("classical SE on x:", round(classical.bse[1], 4))
print("HC1 robust SE on x:", round(robust.bse[1], 4))
# same coefficient, different SE -- only the robust one is valid for a t-test here`,
    trap: `Concluding the factor "isn't significant" (or is) off classical OLS t-stats in a cross-section you already know is heteroskedastic, which is nearly always true across market caps. Always refit with cov_type="HC1" (or cluster-robust SEs for panel data) before trusting the p-value.`,
    followUp: `Newey-West handles time-series autocorrelation and HC1 handles cross-sectional heteroskedasticity -- what do you use if you have both at once, e.g. a monthly panel regression across many stocks over many periods?`,
  },
  {
    id: "qr-stats-20260815-ljung-box",
    module: "stats",
    title: "Ljung-Box test: leftover autocorrelation in strategy returns",
    difficulty: "core",
    question: `Your daily strategy return series looks roughly i.i.d. by eye, but before you compute a plain (non-Newey-West) standard error on its mean anywhere, you want a formal check for autocorrelation. How does the Ljung-Box test work, and what does a small p-value actually tell you?`,
    thinking: `Ljung-Box is a portmanteau test: it combines the sample autocorrelations at lags 1 through h into a single weighted sum of squares, which is approximately chi-squared distributed under the null hypothesis of "no autocorrelation at any of these lags." A small p-value rejects that null -- it says at least one of those lags shows autocorrelation too large to be sample noise, not that every lag does. Connect this back to why it matters: autocorrelated returns mean each new observation carries less new information than an i.i.d. one would, so the effective sample size is smaller than the raw count, and a plain standard error computed as if observations were independent understates the true uncertainty -- exactly the motivation for Newey-West elsewhere in this module. Practically, run it on raw returns (some autocorrelation is often mechanical -- stale or asynchronous end-of-day pricing, bid-ask bounce) and separately on any regression's residuals, since a significant result on residuals specifically invalidates that regression's ordinary standard errors.`,
    answer: `Ljung-Box sums the squared sample autocorrelations across the first h lags into one statistic that's approximately chi-squared under the null of no autocorrelation through lag h. A small p-value rejects that null, meaning real autocorrelation exists somewhere in those lags. For a return series, that's the trigger to use Newey-West standard errors instead of plain ones -- autocorrelated returns carry fewer effective independent observations than the raw sample size implies.`,
    python: `import pandas as pd
from statsmodels.stats.diagnostic import acorr_ljungbox

rets = pd.Series(...)  # daily strategy returns

# test the first 10 lags at once; each row is one cumulative-lag test
result = acorr_ljungbox(rets, lags=[10], return_df=True)
p_value = result["lb_pvalue"].iloc[0]

if p_value < 0.05:
    # reject "no autocorrelation through lag 10" -- use Newey-West SEs downstream
    print("significant autocorrelation detected, use HAC standard errors")
else:
    # failing to reject is NOT proof of independence -- see the trap below
    print("no significant autocorrelation detected at this lag count")`,
    trap: `Running the test on a short window (say, 60 days) and treating a non-significant result as proof the returns are independent. The test has low power with few observations, so "fail to reject" there is weak evidence at best -- absence of a significant result is not evidence of absence.`,
    followUp: `Ljung-Box says lag 10 is significant. How do you find which lag is actually driving it, and how would you tell mechanical autocorrelation (stale end-of-day pricing) apart from genuine, tradeable signal decay?`,
  },
  {
    id: "qr-stats-20260816-fama-macbeth",
    module: "stats",
    title: "Fama-MacBeth: cross-sectional regressions done right",
    difficulty: "hard",
    question: `You want to estimate the risk premium -- the average return per unit of exposure -- for three characteristics (value, momentum, size) using a panel of stock returns and characteristics. Walk through the Fama-MacBeth two-pass procedure, and explain why its standard errors differ from just pooling everything into one big panel regression.`,
    thinking: `The naive move -- stack every (stock, date) row into one giant panel and run a single pooled OLS of returns on characteristics -- treats every row as an independent observation, which is false in a specific way: on any given date, residuals across STOCKS are correlated (a common shock, like a market-wide move, hits every name's residual that day), so pooled OLS standard errors are badly understated -- the same disease as overlapping returns or autocorrelation, but along the cross-sectional axis instead of time. Fama-MacBeth handles this with two passes. First, run a SEPARATE cross-sectional regression of returns on characteristics for every single date, producing one coefficient -- the estimated risk premium that date -- per characteristic per date: a whole time series of estimates, exactly the same idea as the daily-IC-series card. Second, the final risk premium for each characteristic is just the TIME-SERIES MEAN of that coefficient series, with a standard error computed as its time-series std over root T -- which correctly reflects only genuine time-series variation, because the cross-sectional correlation problem was already absorbed inside each individual date's regression and never spreads across dates.`,
    answer: `Run one cross-sectional regression of returns on characteristics PER DATE, producing a time series of coefficient (risk premium) estimates -- then take the time-series mean of that series as the final estimate, with a standard error computed as its std over root T. This sidesteps the cross-sectional correlation of residuals within a date, which a single pooled panel regression ignores and which badly overstates precision if left uncorrected -- the same disease as ignoring autocorrelation in a time series, just along the other axis.`,
    python: `import numpy as np
import statsmodels.api as sm

# panel: date, ticker, fwd_ret, value, momentum, size

def cross_sectional_regression(g):
    X = sm.add_constant(g[["value", "momentum", "size"]])
    model = sm.OLS(g["fwd_ret"], X).fit()
    return model.params  # one row of coefficients for this date

# pass 1: a SEPARATE regression per date -- the coefficient time series
gammas = panel.groupby("date", group_keys=False).apply(cross_sectional_regression)

# pass 2: risk premium = time-series mean of each characteristic's
# coefficient; SE = time-series std / sqrt(T), NOT a pooled-panel SE
T = len(gammas)
premia = gammas.mean()
se = gammas.std() / np.sqrt(T)
t_stats = premia / se

# same Newey-West concern as the IC series applies to this final step:
# if gammas is autocorrelated over time, wrap it in HAC too --
# nw_fit = sm.OLS(gammas["value"], np.ones(T)).fit(
#     cov_type="HAC", cov_kwds={"maxlags": 5})`,
    trap: `Treating Fama-MacBeth standard errors as automatically fixing everything. They correctly handle cross-sectional correlation within a date, but the second-pass time-series mean is still vulnerable to autocorrelation ACROSS dates -- a persistent characteristic -- exactly like the IC series. If the coefficient series is autocorrelated over time, wrap the final step in Newey-West too; FM is not a bullet that needs no further correction.`,
    followUp: `Momentum's Fama-MacBeth t-stat is 3.5 on monthly data over 20 years. A colleague reruns it on weekly data and gets a t-stat of 7. Which do you trust more, and why doesn't sampling more frequently just give you more evidence for free? (Trust the monthly number more, skeptically -- weekly characteristic exposures are highly persistent within a month, so the extra frequency mostly manufactures pseudo-observations rather than fresh information, the same overlap-inflation logic as the earlier Newey-West card.)`,
  },
  {
    id: "qr-stats-20260817-white-reality-check",
    module: "stats",
    title: "White's Reality Check: testing many strategies without overfitting the winner",
    difficulty: "hard",
    question: `You backtested 200 variants of a strategy (different lookback windows, thresholds, universes) and the best one has a Sharpe of 2.1 with a p-value of 0.01 against the null of zero mean return. Your manager asks: is that p-value even meaningful given you tried 200 things? What's the right way to test the BEST strategy's significance accounting for the whole search?`,
    thinking: `A single strategy's p-value of 0.01 assumes it was the only thing you tested -- but you tested 200, and the maximum of 200 noisy Sharpe ratios is going to look impressive even under the null that all 200 have zero true edge, purely from selection. Bonferroni correction (multiply the p-value by 200) is one blunt fix but it's conservative and, more importantly, ignores that the 200 variants are correlated with each other (they're all minor tweaks of the same base strategy on overlapping data), so their effective number of independent tests is much smaller than 200. White's Reality Check (and its refinement, the Superior Predictive Ability test) instead bootstraps the JOINT distribution of all 200 strategies' returns together, preserving their correlation structure, to build a null distribution for the MAXIMUM Sharpe across the whole set -- then checks where your actual best Sharpe falls in that bootstrapped distribution of maxima. That answers the real question: how often would blind luck alone, searching over 200 correlated variants on this same data, produce a max Sharpe this good?`,
    answer: `The naive p-value ignores that you picked the winner out of 200 tries, so it overstates significance. White's Reality Check bootstraps the joint returns of all 200 variants together (preserving their correlation, unlike Bonferroni) to build a null distribution for the BEST Sharpe across the whole search, then checks where your actual winner falls in that distribution -- giving a p-value that's honest about the size and structure of the search.`,
    python: `import numpy as np

def reality_check_pvalue(returns_matrix: np.ndarray, n_boot: int = 1000,
                          rng: np.random.Generator | None = None) -> float:
    # returns_matrix: (n_days, n_strategies) -- daily returns of every
    # variant tried, so the bootstrap preserves cross-strategy correlation
    rng = rng or np.random.default_rng(0)
    n_days, n_strats = returns_matrix.shape

    observed_mean = returns_matrix.mean(axis=0)
    best_observed = observed_mean.max()

    # demean each strategy so the bootstrap simulates the NULL of zero
    # true edge everywhere, while keeping cross-strategy correlation intact
    demeaned = returns_matrix - observed_mean

    boot_max = np.empty(n_boot)
    for b in range(n_boot):
        idx = rng.integers(0, n_days, size=n_days)   # iid resample of days
        boot_max[b] = demeaned[idx].mean(axis=0).max()

    # how often does pure luck (search over n_strats correlated variants,
    # all truly zero-edge) produce a max this good or better?
    return float((boot_max >= best_observed).mean())`,
    trap: `Using Bonferroni (p times n_strategies) as if it were equivalent. Bonferroni assumes independence across the 200 tests, which wildly overcorrects when variants are highly correlated -- it can make a genuinely good strategy look insignificant, the opposite failure from not correcting at all.`,
    followUp: `Given the iid daily resampling in the code above, what's missing if strategy returns are autocorrelated? (Use a block bootstrap -- resampling contiguous blocks of days instead of single days -- to preserve within-strategy serial correlation, the same fix as for a single-strategy Newey-West-style bootstrap.)`,
  },
  {
    id: "qr-stats-20260818-power-min-sample",
    module: "stats",
    title: "How much history do you need to detect an IC of 0.03?",
    difficulty: "hard",
    question: `A colleague claims their new signal has a true IC of about 0.03 against 1-day forward returns. Assuming that's really the population value, roughly how many independent daily observations would you need to reject the null of zero IC at the 5% level with reasonable power? Walk through the calculation.`,
    thinking: `This is a power calculation, and the key move is mapping IC onto a familiar test statistic instead of treating it as some bespoke quantity. Under the usual approximation, the t-statistic for a correlation r over n independent observations is roughly t = r * sqrt(n), for small r. To reject at the 5% level two-sided you need the t-stat above about 1.96, and for reasonable power (say 80%) rather than just barely-significant, standard power tables push the required t up to roughly 2.8 (the significance threshold plus about 0.84 more for 80% power under a normal approximation). Solving n = (t / r)^2 with r = 0.03 and t about 2.8 gives n about 8,700 -- almost 35 years of daily independent observations, which single-name daily cross-sections almost never truly deliver because returns are strongly cross-sectionally AND serially correlated, shrinking the effective independent sample far below the raw day count. This is exactly why IC alone is a weak signal-selection criterion at these small magnitudes without a long enough or wide enough (many independent names) sample.`,
    answer: `Using t about equal to IC * sqrt(n), solving for n at a 5%-significance, 80%-power target (t about 2.8) with IC = 0.03 gives n about 8,700 independent observations -- roughly 35 years of daily data if each day were truly independent, which single-asset daily returns are not, since serial and cross-sectional correlation shrink the effective sample well below the raw day count. This is why a small, "real" IC needs either a very long track record, a very wide cross-section each day, or both, before you can trust it's not noise.`,
    python: `import numpy as np
from scipy import stats as sps

def required_n(ic: float, alpha: float = 0.05, power: float = 0.80) -> float:
    z_alpha = sps.norm.ppf(1 - alpha / 2)   # two-sided significance threshold
    z_power = sps.norm.ppf(power)           # extra margin for the power target
    t_required = z_alpha + z_power
    return (t_required / ic) ** 2

n_needed = required_n(ic=0.03)
years_needed = n_needed / 252   # assuming ONE independent obs per trading day

print(f"observations needed: {n_needed:.0f}")
print(f"years needed at 1 indep obs/day: {years_needed:.1f}")

# how the required n scales with a slightly higher true IC
for ic in [0.01, 0.02, 0.03, 0.05, 0.08]:
    print(f"IC={ic}: n needed ~ {required_n(ic):.0f}")`,
    trap: `Treating each trading day as one independent observation. With overlapping return windows or serially correlated signals, the EFFECTIVE sample size is much smaller than the day count -- the same problem as overlapping returns and Newey-West corrections elsewhere in this deck -- so a naive day-count power calculation is systematically too optimistic.`,
    followUp: `How does using a cross-section of 500 names per day instead of one asset change this? (If cross-sectional observations were independent you'd get 500x the daily sample size and need far less history -- but they're not independent either, since names share sector and market factor exposure, so the true effective sample lies somewhere between "one obs per day" and "one obs per name per day," and estimating that shrinkage factor honestly is its own hard problem.)`,
  },
  {
    id: "qr-stats-20260819-arch-lm-test",
    module: "stats",
    title: "Testing for ARCH effects before trusting a constant-volatility model",
    difficulty: "hard",
    question: `Your risk model assumes daily portfolio return volatility is constant and estimates it as a simple trailing sample standard deviation. Before defending that assumption to a risk committee, how would you actually TEST whether volatility clustering (ARCH effects) is present, rather than just eyeballing a chart?`,
    thinking: `Eyeballing a volatility chart for "clumpy-looking" turbulence is exactly the kind of judgment call a risk committee pushes back on -- you want a formal test. The classic one is Engle's ARCH-LM test: regress the SQUARED (demeaned) returns on their own lagged values, r_t^2 on r_{t-1}^2, ..., r_{t-q}^2, and test whether the regression's R-squared is significantly different from zero -- under the null of no ARCH effects (constant conditional variance), n times R-squared is asymptotically chi-squared with q degrees of freedom. The intuition: if today's squared return has no predictive power for tomorrow's squared return, variance really is roughly constant; if it does -- almost universally true for real asset returns -- a constant-volatility model is measurably wrong, not just aesthetically unconvincing. Practically, this also tells you not just yes/no but which lag count q matters, informing how far back a GARCH or EWMA volatility model should actually look, and it gives a citable, reproducible number instead of a chart.`,
    answer: `Use Engle's ARCH-LM test: regress squared, demeaned returns on their own lagged values out to some number of lags q, and test the regression's explanatory power -- under no ARCH effects, n times R-squared is asymptotically chi-squared with q degrees of freedom, so a significant statistic rejects the constant-variance null. This gives a reproducible, citable answer instead of a chart-based judgment call, and the significant lag count also indicates how far back a GARCH or EWMA volatility model should look.`,
    python: `import numpy as np
import pandas as pd
from scipy import stats

def arch_lm_test(returns: pd.Series, lags: int = 5):
    r = returns - returns.mean()          # demean first -- test is on the VARIANCE
    r2 = r ** 2

    # build lagged squared-return regressors
    cols = {"lag_" + str(i): r2.shift(i) for i in range(1, lags + 1)}
    X = pd.DataFrame(cols).dropna()
    y = r2.loc[X.index]

    # OLS via the normal equations -- add an intercept column
    Xm = np.column_stack([np.ones(len(X)), X.values])
    beta, *_ = np.linalg.lstsq(Xm, y.values, rcond=None)
    fitted = Xm @ beta
    ss_res = ((y.values - fitted) ** 2).sum()
    ss_tot = ((y.values - y.values.mean()) ** 2).sum()
    r_squared = 1 - ss_res / ss_tot

    n = len(y)
    lm_stat = n * r_squared                       # asymptotically chi2(lags) under H0
    p_value = 1 - stats.chi2.cdf(lm_stat, df=lags)
    return lm_stat, p_value

# a p-value near 0 rejects "constant volatility" -- ARCH effects are present`,
    trap: `Running the test on raw returns without demeaning first, or on returns with strong autocorrelation in the MEAN, then attributing everything flagged to volatility clustering. A nonzero, autocorrelated mean can itself distort the squared-return regression; demean (or use residuals from a mean model) before testing so the LM statistic isolates variance dynamics specifically.`,
    followUp: `The test comes back overwhelmingly significant at every lag you try, out to 60 days. Does that mean you need a volatility model with 60 lags of memory? (No -- ARCH-LM significance just tells you clustering exists somewhere in that lag range, not the right functional form or memory length; a parsimonious GARCH(1,1) captures long, decaying memory with just two parameters precisely because volatility shocks decay smoothly rather than needing an explicit lag for every day that shows up significant in the LM test.)`,
  },
  {
    id: "qr-stats-20260820-power-analysis-ic",
    module: "stats",
    title: "How much data do you need to detect an IC of 0.02?",
    difficulty: "core",
    question: `Before running a multi-year backtest to test a new signal, your PM asks: if this signal's TRUE mean IC is 0.02 (a realistic, modest edge) and daily IC volatility is around 0.10 as usual, how many days of data do you need for an 80% chance of detecting it as statistically significant at all -- rather than complaining afterward the backtest wasn't long enough?`,
    thinking: `This is a power calculation, the flip side of the standard-error questions elsewhere in this module -- instead of asking how uncertain your estimate is, ask how likely you are to observe a significant result at all, given the true effect size, before you have spent months collecting data. The standard formula for detecting a mean of known noise level at significance level alpha (two-sided 5%) and power 1 minus beta (80%, the conventional target): required sample size scales with (z_alpha plus z_beta) squared, times (IC volatility over true mean IC) squared -- so required n is proportional to the SQUARE of the noise-to-signal ratio. Since IC volatility here is roughly 5 times the mean IC (0.10 over 0.02), that ratio gets squared to 25 inside the formula, meaning a decision most people make on gut feel is actually dominated entirely by that one ratio. Plug in numbers and the answer lands in the many-hundreds-to-low-thousands of days even for a genuinely real signal at typical IC magnitudes -- the uncomfortable practical lesson that testing a modest-edge signal properly is structurally a multi-year commitment, not a quick pilot, consistent with the earlier "is IC 0.02 any good" arithmetic but run prospectively instead of after the fact.`,
    answer: `Use the standard power formula for detecting a mean of known noise level: required n is roughly (z_alpha plus z_beta) squared, times (sigma over mu) squared, where sigma is daily IC volatility and mu is the true mean IC you want to detect. At two-sided 5% significance and 80% power, z_alpha plus z_beta is about 2.8, so n is about 2.8 squared times (0.10 over 0.02) squared -- on the order of 2000 days, roughly 8 years of daily data -- just for an 80% chance a genuinely real IC-0.02 signal clears significance at all. This is why testing modest-edge signals properly is a multi-year commitment, and why an underpowered short backtest returning "not significant" is nearly uninformative about whether the signal is real.`,
    python: `import numpy as np
from scipy import stats

def required_days(true_ic, ic_vol, alpha=0.05, power=0.80):
    z_alpha = stats.norm.ppf(1 - alpha / 2)   # two-sided critical value
    z_beta = stats.norm.ppf(power)            # power target
    n = ((z_alpha + z_beta) * ic_vol / true_ic) ** 2
    return n

for true_ic in [0.01, 0.02, 0.03, 0.05]:
    n = required_days(true_ic, ic_vol=0.10)
    print(true_ic, round(n), "days ~", round(n / 252, 1), "years")
# smaller true IC needs dramatically MORE data -- required n scales with
# the square of (noise / signal), so halving the true edge roughly
# QUADRUPLES the years needed to reliably detect it

# sanity-check against a direct simulation: does an 80%-powered sample
# size actually hit ~80% detection empirically?
rng = np.random.default_rng(0)
n_needed = round(required_days(0.02, 0.10))
hits = 0
trials = 2000
for _ in range(trials):
    ic_sample = rng.normal(0.02, 0.10, size=n_needed)
    t = ic_sample.mean() / (ic_sample.std() / np.sqrt(n_needed))
    hits += abs(t) > stats.norm.ppf(0.975)
print(hits / trials)   # should land close to 0.80`,
    trap: `Designing the backtest length around "however much history the vendor happens to provide" rather than around the power calculation, then treating a null result on that arbitrary window as evidence the signal is fake. An underpowered test that fails to reject has barely updated your belief either way -- power analysis run BEFORE the trial tells you whether a null result would even be informative.`,
    followUp: `Your PM says 8 years is too long to wait and wants to run the test across 5 correlated but distinct sub-universes (US, Europe, Japan, and so on) simultaneously to get more data faster. Does that actually solve the power problem, or just move it? (Partially -- if the sub-universes' ICs were genuinely independent it would multiply effective sample size and shorten the needed calendar time, but if the signal's edge and its noise are correlated across regions, as most global factors are, the EFFECTIVE independent sample size is far less than 5x, and you are still needing calendar time, not just more tickers, per the breadth discussion in the fundamental-law-of-active-management card.)`,
  },
  {
    id: "qr-stats-20260821-two-way-clustering",
    module: "stats",
    title: "Two-way clustered standard errors for panel regressions",
    difficulty: "hard",
    question: `You regress daily stock returns on a signal in a pooled panel -- every stock, every date, stacked into one big regression -- and get a t-stat of 8 using ordinary OLS standard errors. A colleague says you need to cluster by BOTH date and firm, not just one or the other. Why would clustering on only one dimension still leave the t-stat inflated, and what does two-way clustering actually do differently?`,
    thinking: `Think about the two distinct ways observations in a stacked panel are NOT independent, because OLS assumes every row is an independent draw and a stock-date panel violates that in two directions at once. Within a single date, returns across stocks are correlated -- market-wide moves hit every name that day, so thousands of rows sharing one date are far fewer than that many independent pieces of evidence, the same disease the per-date IC card addresses by aggregating to one number per date first. Within a single stock over time, returns are autocorrelated across nearby dates -- the same slow-signal echo effect from the autocorrelation card. Clustering by date alone fixes the cross-sectional problem but still assumes each stock's own time series is independent draws, which it is not. Clustering by firm alone does the reverse -- fixes the time-series problem, leaves the cross-sectional correlation on the table. Two-way clustering combines variance estimates clustered by date, by firm, and by their intersection, added back to avoid double-counting, producing a standard error robust to both forms of non-independence simultaneously -- and because a pooled panel regression usually has both problems at once, one-way clustering on the more obvious dimension routinely still overstates significance by a large factor.`,
    answer: `Ordinary OLS standard errors, and even one-way-clustered ones, understate the true standard error of a pooled panel regression because stock-date rows are correlated in two separate directions at once -- across stocks within a date (market-wide co-movement) and across dates within a stock (autocorrelation) -- and clustering on only one dimension corrects only one of the two. Two-way clustering (Cameron-Gelbach-Miller) computes variance estimates clustered by date, by firm, and by their intersection, combining them so the standard error is robust to both forms of dependence simultaneously. On a large panel, moving from OLS to properly two-way-clustered errors routinely cuts a t-stat of 8 down to something much closer to 2-3, the same kind of fake-precision story as the overlapping-returns Newey-West card, just in two dimensions instead of one.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

rng = np.random.default_rng(0)
n_dates, n_tickers = 500, 200
dates = np.repeat(np.arange(n_dates), n_tickers)
tickers = np.tile(np.arange(n_tickers), n_dates)

# construct returns with BOTH a shared date-level shock and a firm-level
# persistent shock, so both clustering dimensions genuinely matter
date_shock = rng.normal(0, 0.01, n_dates)[dates]
firm_shock = rng.normal(0, 0.005, n_tickers)[tickers]
sig = rng.normal(0, 1, n_dates * n_tickers)
fwd_ret = 0.001 * sig + date_shock + firm_shock + rng.normal(0, 0.005, n_dates * n_tickers)

panel = pd.DataFrame({"date": dates, "ticker": tickers, "sig": sig, "fwd_ret": fwd_ret})

model = smf.ols("fwd_ret ~ sig", data=panel).fit()
print("naive OLS t-stat:", round(model.tvalues["sig"], 2))             # inflated

by_date = model.get_robustcov_results(cov_type="cluster", groups=panel["date"])
print("clustered by date only t-stat:", round(by_date.tvalues[1], 2))  # better, still one-sided

two_way = smf.ols("fwd_ret ~ sig", data=panel).fit(
    cov_type="cluster", cov_kwds={"groups": [panel["date"], panel["ticker"]]}
)
print("two-way clustered t-stat:", round(two_way.tvalues["sig"], 2))   # the honest number`,
    trap: `Clustering by firm only because "that's what corporate finance panels always use", without checking whether the specific regression also has strong date-level co-movement. Firm-only clustering is the right default for many corporate-finance panels where the treatment varies mainly across firms and time; a return-prediction panel where every stock reacts to the same daily market shock has the OTHER dimension's correlation dominate instead, and firm-only clustering leaves that fully uncorrected.`,
    followUp: `Your panel spans 3000 stocks but only within 11 sectors, and firm-level shocks are actually mostly SECTOR-level shocks in disguise. Does clustering by ticker still capture that correctly, or should the clustering dimension itself change? (Clustering by ticker treats each firm's shock as independent of every other firm's, so it will still understate the true correlation if the real dependence is at the coarser sector level -- the fix is to cluster by sector instead of by individual ticker, since clustered standard errors are only valid when the assumed cluster boundaries actually contain the true correlated blocks, not finer or coarser than that.)`,
  },
  {
    id: "qr-stats-20260822-autocorr-adjusted-sharpe",
    module: "stats",
    title: "Serial correlation inflates the naive Sharpe ratio",
    difficulty: "hard",
    question: `Two strategies both show a daily Sharpe of 0.12, about 1.9 annualized via the standard sqrt(252) scaling. Strategy A's daily returns are close to independent day to day; Strategy B's returns have first-order autocorrelation of about 0.3, typical of a slow-turnover strategy holding positions for several days at a time. Should you trust the same annualized Sharpe for both?`,
    thinking: `The sqrt(252) annualization rule assumes daily returns are i.i.d., and that assumption is baked directly into the variance-scaling step: annualized variance equals 252 times daily variance only when the covariance between different days is zero. With positive autocorrelation at lag 1 and beyond, those cross-day covariance terms are real and positive, so the true annualized variance is larger than the naive 252x scaling gives -- and since Sharpe divides by the square root of variance, a naive Sharpe built on a too-small variance is systematically too high. The standard correction (from Lo, 2002) scales the naive annualized Sharpe down by a factor built from the autocorrelations at each lag; for rho around 0.2-0.4 at typical holding-period frequencies the haircut can be 15-25% or more. Practically, positive serial correlation this large is disproportionately common in exactly the strategies people are tempted to brag about, since it often comes from slow-turnover or illiquid positions that don't fully reprice every day, smoothing the return series and flattering the naive number.`,
    answer: `No. sqrt(252) annualization assumes i.i.d. daily returns, which makes cross-day covariance vanish from the variance formula; Strategy B's positive autocorrelation means those covariance terms are real, so its true annualized variance is understated and its naive Sharpe is overstated. With rho around 0.3, an autocorrelation-adjusted Sharpe can come in 15-25% lower -- Strategy B's headline 1.9 is not comparable to Strategy A's until both go through the same adjustment.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 2000

# strategy A: close to i.i.d. daily returns
ret_a = pd.Series(rng.normal(0.0006, 0.01, n))

# strategy B: same mean/vol but with AR(1) serial correlation ~0.3,
# e.g. from a slow-turnover strategy whose marks don't fully update daily
ret_b = pd.Series(index=range(n), dtype=float)
ret_b.iloc[0] = ret_a.iloc[0]
rho = 0.3
for i in range(1, n):
    ret_b.iloc[i] = rho * ret_b.iloc[i - 1] + np.sqrt(1 - rho**2) * ret_a.iloc[i]

def naive_annualized_sharpe(r: pd.Series) -> float:
    return r.mean() / r.std() * np.sqrt(252)

def lo_adjusted_sharpe(r: pd.Series, max_lag: int = 5) -> float:
    naive = naive_annualized_sharpe(r)
    # Lo's correction: shrink by a factor built from lag autocorrelations,
    # each weighted by how much of the year that lag still represents
    acf = [r.autocorr(lag=k) for k in range(1, max_lag + 1)]
    correction = 1 + 2 * sum((1 - k / 252) * rho_k for k, rho_k in enumerate(acf, start=1))
    return naive / np.sqrt(correction)

print("A naive:", round(naive_annualized_sharpe(ret_a), 2),
      "A adjusted:", round(lo_adjusted_sharpe(ret_a), 2))
print("B naive:", round(naive_annualized_sharpe(ret_b), 2),
      "B adjusted:", round(lo_adjusted_sharpe(ret_b), 2))
# B's adjustment shrinks its Sharpe far more than A's -- same naive number,
# different true risk-adjusted performance`,
    trap: `Treating a smooth, low-volatility-looking daily return series as evidence of a genuinely good strategy without checking its autocorrelation. Serial correlation is often a symptom of stale or lagged marking -- illiquid positions not fully repricing every day -- rather than real low risk, and it inflates the exact Sharpe number used to rank and compare strategies.`,
  },
  {
    id: "qr-stats-20260823-vif-multicollinearity",
    module: "stats",
    title: "Multicollinearity in a multi-factor regression: VIF and unstable coefficients",
    difficulty: "core",
    question: `You run a weekly cross-sectional regression of stock returns on five factors, including value and quality, which have a correlation of about 0.85 with each other. The value and quality coefficients flip sign from week to week and carry huge standard errors, even though the regression's overall R-squared is stable. What's happening, and how would you diagnose and address it?`,
    thinking: `Two highly correlated regressors give the optimizer many nearly-equally-good ways to split credit between them -- a bit more weight on value and a bit less on quality fits the data almost as well as the reverse split, so the individual coefficient estimates become highly sensitive to sample noise even though the COMBINED fit barely changes, which is exactly why R-squared stays stable while the individual coefficients don't. This is multicollinearity, and it inflates the VARIANCE of individual coefficient estimates without necessarily hurting the overall or joint predictive fit. Diagnose it with the variance inflation factor: regress each factor on all the OTHER factors, take that regression's R-squared, and VIF equals 1 over (1 minus that R-squared) -- a VIF above roughly 5 to 10 flags a factor whose own coefficient estimate is unreliable in isolation. Fixes: combine the correlated factors into one composite instead of keeping both, orthogonalize one against the other before regressing, or accept the instability and read the regression's JOINT contribution of the correlated block rather than trusting either individual coefficient -- but don't drop an economically meaningful factor purely because it's collinear if the combined prediction is what actually matters for the strategy.`,
    answer: `Multicollinearity: value and quality being correlated at 0.85 means many different splits of coefficient weight between them fit almost equally well, so each individual coefficient estimate is highly sensitive to sample noise even though the combined fit (R-squared) barely moves. Diagnose with variance inflation factor -- regress each factor on the others and take 1 over (1 minus that R-squared); above roughly 5-10 flags instability. Fix by combining the correlated factors into one composite, orthogonalizing one against the other, or trusting only their joint contribution rather than either individual coefficient -- don't drop a meaningful factor just for being collinear if joint prediction is what matters.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 500
value = rng.normal(0, 1, n)
quality = 0.85 * value + np.sqrt(1 - 0.85**2) * rng.normal(0, 1, n)   # corr ~0.85 with value
momentum = rng.normal(0, 1, n)   # uncorrelated control factor
X = pd.DataFrame({"value": value, "quality": quality, "momentum": momentum})
true_beta = np.array([0.02, 0.02, 0.01])
y = X.values @ true_beta + rng.normal(0, 0.05, n)

def vif(X: pd.DataFrame) -> pd.Series:
    out = {}
    for col in X.columns:
        y_col = X[col].values
        others = np.column_stack([np.ones(len(X)), X.drop(columns=col).values])
        coef, *_ = np.linalg.lstsq(others, y_col, rcond=None)   # regress col on the rest
        ss_res = ((y_col - others @ coef) ** 2).sum()
        ss_tot = ((y_col - y_col.mean()) ** 2).sum()
        r2 = 1 - ss_res / ss_tot
        out[col] = 1 / (1 - r2)
    return pd.Series(out)

print(vif(X).round(1))   # value and quality both sit well above momentum's ~1.0

# fit two bootstrap resamples to see the coefficient instability directly
from numpy.linalg import lstsq
for seed in (1, 2):
    idx = np.random.default_rng(seed).choice(n, n, replace=True)
    beta_hat, *_ = lstsq(X.values[idx], y[idx], rcond=None)
    print("resample", seed, "value/quality coefs:", np.round(beta_hat[:2], 3))`,
    trap: `Concluding a factor "doesn't matter" because its individual coefficient is small, unstable, or wrong-signed in a collinear regression, and dropping it from the model. The instability is a property of the shared, overlapping information between two correlated factors, not evidence either one lacks real predictive content on its own -- the fix is addressing the collinearity, not deleting a factor that the joint fit still relies on.`,
  },
  {
    id: "qr-stats-20260824-deflated-sharpe-ratio",
    module: "stats",
    title: "Deflated Sharpe Ratio: correcting for both trials and non-normal returns",
    difficulty: "hard",
    question: `You've backtested 200 variants of a signal, and the best one shows an in-sample Sharpe of 1.8. The Probabilistic Sharpe Ratio test for that one signal, done in isolation, doesn't know you tried 199 others first. What does the Deflated Sharpe Ratio add on top of PSR, and how would you actually compute it?`,
    thinking: `Start with what PSR already gives you: it tests an observed Sharpe against a benchmark (usually zero) while correcting for sample length and for the return distribution's skew and kurtosis, since Sharpe's own sampling distribution isn't normal once returns aren't. That's real, but it treats your one signal as if it were the only thing you ever tried. DSR keeps the PSR machinery but replaces the benchmark with an estimate of the Sharpe you'd expect to see BY CHANCE ALONE as the maximum of N noise trials, using extreme value theory -- the expected maximum of N draws grows roughly like the square root of 2 times the log of N, in Sharpe units, further adjusted by the variance of the Sharpe estimator itself. Then you ask whether your observed best clears that elevated, N-dependent bar instead of clearing zero. The part that actually requires judgment: N should be the EFFECTIVE number of independent trials, not the raw count, because 200 small tweaks of one core idea are far more correlated with each other than 200 genuinely different signals, and you estimate that effective count from the trials' pairwise return correlations, not by just counting how many backtests you ran.`,
    answer: `DSR keeps PSR's correction for sample length and for skew and kurtosis widening or narrowing Sharpe's sampling distribution, but replaces the null benchmark of zero with the expected maximum Sharpe you'd see purely by chance across N independent trials, estimated via extreme value theory (it scales roughly with the square root of the log of N). You then test your observed best Sharpe against that elevated bar. The detail that matters in practice: N must be the EFFECTIVE number of independent trials, estimated from the trials' pairwise correlations, not the raw count of backtests run -- 200 near-duplicate tweaks of one idea have a much smaller effective N than 200 genuinely distinct signals.`,
    python: `import numpy as np
from scipy.stats import norm

def expected_max_sharpe_under_null(n_effective: float, n_obs: int) -> float:
    # extreme-value approximation: expected max of N standard-normal draws,
    # converted into Sharpe units by the per-observation Sharpe std error (~1/sqrt(n_obs))
    euler_mascheroni = 0.5772
    expected_max_z = (
        (1 - euler_mascheroni) * norm.ppf(1 - 1 / n_effective)
        + euler_mascheroni * norm.ppf(1 - 1 / (n_effective * np.e))
    )
    return expected_max_z / np.sqrt(n_obs)

def effective_n_trials(trial_returns: np.ndarray) -> float:
    # trial_returns: (n_trials, n_obs) matrix of each variant's daily returns.
    # highly correlated trials count as far less than n_trials independent shots.
    corr = np.corrcoef(trial_returns)
    avg_corr = (corr.sum() - len(corr)) / (len(corr) ** 2 - len(corr))
    return len(corr) / (1 + (len(corr) - 1) * avg_corr)   # effective independent count`,
    trap: `Setting N to only the final handful of candidates that made it into the report, forgetting every exploratory variant that was tried and discarded along the way. That silently understates N, understates the elevated benchmark, and makes the Deflated Sharpe Ratio look far more convincing than the actual search process justifies -- the real trap is under-counting trials, not over-counting them.`,
    followUp: `A colleague argues that since your 200 variants are correlated, you should just report the single best Sharpe and note "results are similar across variants" instead of running DSR at all. Why does that framing not actually solve the multiple-testing problem?`,
  },
  {
    id: "qr-stats-20260825-chow-test-ic-break",
    module: "stats",
    title: "Testing for a structural break in a signal's IC over time",
    difficulty: "hard",
    question: `A signal's rolling IC looks strong for the first three years of your sample and noticeably weaker for the last two. Eyeballing a rolling-IC chart is suggestive but not a test. How would you formally test whether the signal's relationship to forward returns actually changed at some point, versus this just being noise around one stable relationship?`,
    thinking: `Frame this as a regression-stability question rather than a pure time-series one: fit forward return on the signal and ask whether the FIT is different before and after a candidate break date, not just whether the two windows' realized ICs happen to differ. A Chow test does exactly that -- fit the regression once on the full sample, once separately on each of the two sub-samples split at the candidate date, and compare the sum of squared residuals: if splitting the regression barely improves the fit versus fitting one relationship across everything, an F-statistic built from the residual sums stays small and you can't reject "one stable relationship the whole time." If splitting improves the fit a lot, the F-statistic gets large and rejects the null of stability. The Chow test needs the break date specified in advance, which is a real weakness -- if you instead scanned many candidate dates and picked the one that looks most broken, you're back in multiple-testing territory and need to correct the test's critical value, or use a proper structural-break search like CUSUM or Bai-Perron that's built to search over candidate breakpoints honestly.`,
    answer: `Use a Chow test: fit one regression of forward return on signal across the full sample, fit two separate regressions on each side of a candidate break date, and compare residual sum of squares via an F-statistic -- a large F rejects the null that one stable relationship explains both periods. The key caveat is that the break date must be chosen in advance of looking at the data, ideally from an economic or structural reason (a regime change, a data-vendor switch, a known market event); scanning many candidate dates and picking the worst-looking one reintroduces a multiple-testing problem and needs either a corrected critical value or a dedicated breakpoint-search method like CUSUM or Bai-Perron instead of a single ad hoc Chow test.`,
    python: `import numpy as np
from scipy import stats

def chow_test(signal: np.ndarray, fwd_ret: np.ndarray, break_idx: int) -> float:
    def ssr(x, y):
        # residual sum of squares from OLS of y on x (with intercept)
        X = np.column_stack([np.ones(len(x)), x])
        beta, _, _, _ = np.linalg.lstsq(X, y, rcond=None)
        resid = y - X @ beta
        return float(resid @ resid)

    ssr_pooled = ssr(signal, fwd_ret)
    ssr_1 = ssr(signal[:break_idx], fwd_ret[:break_idx])
    ssr_2 = ssr(signal[break_idx:], fwd_ret[break_idx:])
    k = 2   # params per regression: intercept + slope
    n = len(signal)

    numerator = (ssr_pooled - (ssr_1 + ssr_2)) / k
    denominator = (ssr_1 + ssr_2) / (n - 2 * k)
    f_stat = numerator / denominator
    p_value = 1 - stats.f.cdf(f_stat, k, n - 2 * k)
    return f_stat, p_value

rng = np.random.default_rng(0)
n = 1000
sig = rng.normal(0, 1, n)
# true relationship weakens after the midpoint -- a genuine structural break
true_beta = np.where(np.arange(n) < 500, 0.05, 0.01)
fwd = true_beta * sig + rng.normal(0, 1, n)

f_stat, p_value = chow_test(sig, fwd, break_idx=500)
print(round(f_stat, 2), round(p_value, 4))   # large F, small p -- break confirmed`,
    trap: `Running the Chow test at the date that "looks" like the break from eyeballing the rolling-IC chart, then treating the resulting p-value as if the break date were specified independently of the data. Choosing the break point from the same data you're testing on invalidates the test's stated significance level exactly the way picking the best of many backtested variants does.`,
  },
  {
    id: "qr-stats-20260826-fisher-z-ic-vs-benchmark",
    module: "stats",
    title: "Fisher z-transformation: testing whether an IC is significantly different from a benchmark, not just from zero",
    difficulty: "core",
    question: `Your new signal has an average IC of 0.04 over 500 days. Your existing production signal has an IC of 0.03 over the same period. You want to know if the new signal's IC is statistically distinguishable from the OLD signal's IC -- not just whether either is different from zero. How do you test that?`,
    thinking: `A correlation coefficient's sampling distribution is skewed and bounded in [-1, 1], so you can't just difference two ICs and run a normal test on the raw numbers. The Fisher z-transformation z = arctanh(IC) maps a bounded correlation onto something approximately normal with known variance ~1/(n-3), which turns "are these two correlations different" into an ordinary two-sample normal-difference problem in z-space. The detail worth catching here: both IC series are measured over the identical 500 days, so they're paired, not independent, samples -- the textbook independent-sample variance formula ignores the covariance between the two z-transformed series, and since two signals driven by the same market days are usually positively correlated, ignoring that covariance OVERSTATES the standard error of the difference, making the test too conservative rather than too lenient.`,
    answer: `Fisher z-transform each IC (z = arctanh(IC)) so both land on an approximately normal scale with variance ~1/(n-3), then test the difference of the two z's against zero using a normal test. Because both signals' daily ICs are measured over the identical 500 days, they're a paired, not independent, sample -- the correct variance of the difference subtracts a covariance term, and since same-period signals are usually positively correlated, using the naive independent-sample formula (which drops that term) overstates the standard error and makes the test too conservative, not too lenient.`,
    python: `import numpy as np
from scipy import stats

def fisher_z_diff_test(ic_1: float, n_1: int, ic_2: float, n_2: int) -> tuple[float, float]:
    # arctanh maps a bounded, skewed correlation onto an approx-normal scale
    z1, z2 = np.arctanh(ic_1), np.arctanh(ic_2)
    # textbook two-INDEPENDENT-sample variance -- valid when the two IC
    # series come from unrelated periods/universes, not the same dates
    se = np.sqrt(1 / (n_1 - 3) + 1 / (n_2 - 3))
    z_stat = (z1 - z2) / se
    p_value = 2 * (1 - stats.norm.cdf(abs(z_stat)))
    return z_stat, p_value

z_stat, p_value = fisher_z_diff_test(ic_1=0.04, n_1=500, ic_2=0.03, n_2=500)
print(round(z_stat, 3), round(p_value, 4))
# with n=500 this difference (0.04 vs 0.03) is nowhere near significant --
# and that's BEFORE even applying the paired correction, which would only
# shrink the standard error further if the two signals are correlated`,
    trap: `Plugging the two ICs straight into the textbook independent-sample Fisher z-test when they were measured over the exact same 500 trading days -- that's a paired comparison, not an independent one, since both signals share the same market-wide noise. The independent-sample formula ignores the covariance between the two z-transformed series, which for positively correlated same-period signals overstates the true standard error and makes a real difference look less significant than it is.`,
    followUp: `Suppose the two signals are actually strongly negatively correlated day-to-day (one is a contrarian version of the other). Does that push the paired correction's standard error up or down relative to the naive independent formula, and why?`,
  },
  {
    id: "qr-stats-20260827-granger-causality-skepticism",
    module: "stats",
    title: "Granger causality for a lead-lag signal claim -- why quants are wary",
    difficulty: "hard",
    question: `A researcher claims stock A's returns "Granger-cause" stock B's returns based on a Granger causality test with a significant p-value, and wants to build a signal trading B off A's lagged returns. Should that p-value convince you the lead-lag relationship is real and tradeable? What would you check first?`,
    thinking: `Recall what the test actually establishes versus what its name suggests. Granger causality tests only whether past values of A improve a linear forecast of B beyond what B's own past values already provide -- a statement about predictive contribution within a specific linear model, not a statement about causation in any physical or economic sense, despite the name. A significant result is also exactly what you'd expect under several boring, non-tradeable explanations: A and B could both be driven by a shared common factor (sector beta, a macro variable) with A's data simply updating or reporting first for a purely mechanical reason (different close times, different vendor lag) rather than A's price genuinely containing information about B's future price. Multiple testing is the other trap -- if this was one of many lead-lag pairs screened overnight, some fraction of the "significant" results are pure noise by construction, same as any signal search. Before trusting it as tradeable, check whether the relationship survives out-of-sample, whether it holds after controlling for a shared factor both names load on, whether the reported timestamps genuinely reflect information timing rather than a vendor artifact, and whether the effect size clears realistic transaction costs -- statistical significance alone answers none of those.`,
    answer: `A significant Granger test only shows that A's lagged values improve a linear forecast of B beyond B's own history within that specific model -- it says nothing about true causation and is equally consistent with a shared common factor, a data-timing artifact (A's feed simply updates first), or one false positive among many pairs screened overnight. Before trusting it as tradeable, check out-of-sample stability, whether the effect survives controlling for shared factor exposure, whether the lead-lag timing reflects genuine information asymmetry rather than vendor reporting lag, and whether the effect size clears realistic transaction costs.`,
    trap: `Treating "Granger-causes" as evidence of an exploitable informational edge just because the word "causes" is in the test's name. The test is a narrow statement about incremental linear forecast power in-sample; it doesn't rule out a shared driver, doesn't test economic significance, and doesn't survive scrutiny for multiple-pair screening the way a single reported p-value implies.`,
    followUp: `You control for a plausible shared factor (both A and B load heavily on the same sector index) and the Granger relationship weakens substantially but doesn't fully disappear. Does that residual relationship make you more or less confident it's real and tradeable, and why?`,
  },
  {
    id: "qr-stats-20260828-permutation-test-ic",
    module: "stats",
    title: "Permutation test for a signal's IC significance, as an alternative to Newey-West",
    difficulty: "hard",
    question: `You've computed a signal's average IC (information coefficient -- the rank correlation between the signal's cross-section and next-period returns) over 5 years of monthly rebalances, and it's 0.03, positive. Instead of relying on a Newey-West-adjusted t-stat, your interviewer asks you to test significance with a permutation test. Walk through it.`,
    thinking: `Under the null hypothesis that the signal has no real relationship to forward returns, the specific pairing between a given month's signal cross-section and that same month's forward-return cross-section is arbitrary -- so you can build the null distribution directly by randomly shuffling which month's RETURN vector gets paired with which month's SIGNAL cross-section, recomputing the average IC each time, and repeating thousands of times to get an empirical null distribution. Your p-value is the fraction of shuffled ICs at least as large as the real 0.03. The critical detail is shuffling at the MONTH level, not the individual asset-date level -- shuffling individual rows would destroy the within-month cross-sectional structure the IC actually measures and manufacture an artificially tight, wrong null that makes almost anything look significant. The payoff over Newey-West is not needing any parametric assumption about the return distribution or trusting that the autocorrelation-correction formula is well-specified for your data; the cost is needing enough independent months for the null to be stable, and needing block permutations instead of fully independent ones if the months themselves are serially correlated.`,
    answer: `Under the null of no relationship, the pairing between a given month's signal cross-section and that month's forward returns is arbitrary, so shuffle which month's return vector goes with which month's signal cross-section -- never individual asset-date pairs, which would destroy the within-month cross-sectional structure the IC measures -- recompute the average IC each time to build an empirical null distribution, and take the p-value as the fraction of shuffled ICs at least as large as the observed 0.03. It sidesteps any parametric assumption Newey-West needs, at the cost of needing enough independent months for a stable null, and block permutations instead of independent ones if the months themselves are serially correlated.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_months, n_names = 60, 200

# signal cross-section and forward returns, indexed by (month, name)
signal = pd.DataFrame(rng.normal(size=(n_months, n_names)))
returns = 0.02 * signal + pd.DataFrame(rng.normal(size=(n_months, n_names)))  # real but noisy edge

def mean_ic(sig: pd.DataFrame, ret: pd.DataFrame) -> float:
    # rank correlation per month, averaged across months
    return sig.corrwith(ret, axis=1, method="spearman").mean()

observed_ic = mean_ic(signal, returns)

n_perms = 2000
null_ics = np.empty(n_perms)
for i in range(n_perms):
    # shuffle WHOLE MONTHS of returns relative to signal -- preserves each
    # month's own cross-sectional structure, breaks only the true pairing
    shuffled_returns = returns.sample(frac=1.0, random_state=i).reset_index(drop=True)
    null_ics[i] = mean_ic(signal, shuffled_returns)

p_value = (null_ics >= observed_ic).mean()
print(f"observed IC: {observed_ic:.4f}, permutation p-value: {p_value:.4f}")`,
    trap: `Shuffling at the individual (asset, date) row level instead of by whole date-blocks. That destroys the genuine cross-sectional structure -- the relative ranking of names within a single month -- and manufactures an artificially tight, wrong null distribution that makes almost any observed IC look significant.`,
    followUp: `Your monthly ICs show visible positive autocorrelation -- this month's IC predicts some of next month's. Does a simple independent-month permutation test still give you a valid p-value, and if not, what do you change about the shuffling procedure?`,
  },
  {
    id: "qr-stats-20260829-sign-test",
    module: "stats",
    title: "Non-normal daily returns and the sign test as an alternative to a t-test on Sharpe",
    difficulty: "core",
    question: `A strategy's daily returns are heavily right-skewed -- lots of small losses, occasional large gains, like a long-volatility overlay. A standard t-test on whether mean daily return is greater than zero assumes roughly normal (or at least symmetric) returns. What breaks, and what's a distribution-free alternative for just testing "is the median return positive"?`,
    thinking: `A t-test's null distribution comes from assuming the sample mean is approximately normal, which the central limit theorem does give you eventually even for skewed data -- but "eventually" can be a lot of observations away when the skew is severe, and with a finite, noisy sample the t-statistic's actual finite-sample distribution can differ meaningfully from the theoretical one, making the p-value untrustworthy in either direction. A sign test sidesteps distributional assumptions entirely: under the null that the median return is zero, each day is an independent coin flip between positive and negative, so the count of positive days follows a known Binomial(n, 0.5) exactly, with no normality assumption anywhere -- the tradeoff is it only tests the MEDIAN, throwing away all information about the SIZE of each day's return, so it's weaker than a t-test whenever the t-test's assumptions actually hold.`,
    answer: `Severe skew means the sample mean's actual finite-sample distribution can diverge meaningfully from the t-test's assumed near-normal shape, making the p-value unreliable. The sign test is a distribution-free alternative: under the null of a zero median, whether each day is positive or negative is an independent 50/50 coin flip, so the count of positive days is exactly Binomial(n, 0.5) with no normality assumption -- at the cost of only testing the median and ignoring the SIZE of each return, so it has less power whenever the t-test's assumptions do hold.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
n = 250

# heavily right-skewed: frequent small losses, rare large gains
losses = -rng.exponential(scale=0.003, size=int(n * 0.65))
gains = rng.exponential(scale=0.015, size=n - len(losses))
daily_returns = np.concatenate([losses, gains])
rng.shuffle(daily_returns)

t_stat, t_pvalue = stats.ttest_1samp(daily_returns, popmean=0.0, alternative="greater")

# sign test: exact binomial test on the count of positive days under p=0.5
n_positive = (daily_returns > 0).sum()
sign_result = stats.binomtest(n_positive, n=n, p=0.5, alternative="greater")

print("t-test p-value:", round(t_pvalue, 4))
print("sign test p-value:", round(sign_result.pvalue, 4))
print("positive days:", n_positive, "of", n)`,
    trap: `Treating the sign test as strictly "safer" and always preferring it. Because it discards return magnitude entirely, a strategy that's profitable on only 40% of days but makes it up with occasionally huge winners -- exactly the long-volatility shape in this question -- can fail a sign test on the median while still having a strongly positive, statistically real mean.`,
    followUp: `The sign test comes back with a p-value of 0.31 -- not significant -- while the t-test shows p=0.02. Given the return shape described here, which result would you trust more, and why might they legitimately disagree rather than one of them just being wrong?`,
  },
  {
    id: "qr-stats-20260830-fama-macbeth",
    module: "stats",
    title: "Fama-MacBeth: why average per-date regressions instead of pooling",
    difficulty: "core",
    question: `You want to estimate how much a stock's forward return is explained by its book-to-market ratio and its size, across a panel of 2,000 stocks and 10 years of monthly data. A colleague proposes pooling all (stock, month) observations into one big OLS regression. You suggest Fama-MacBeth instead. What's the difference, and why does it matter for the standard errors?`,
    thinking: `Pooled OLS treats every (stock, month) pair as one independent observation feeding a single regression, which silently assumes the residuals are uncorrelated across stocks WITHIN a month -- but they aren't: a market-wide shock on a given month moves every stock's residual in the same direction, so pooled OLS's standard errors are computed as if you had far more independent information than you actually do, and they come out too small, inflating apparent significance. Fama-MacBeth instead runs a SEPARATE cross-sectional regression each month (return on book-to-market and size, across that month's 2,000 stocks), producing one coefficient per month per variable, and the final coefficient is simply the TIME-SERIES AVERAGE of those monthly coefficients, with the standard error coming from the time-series variability of the monthly estimates themselves -- treating each month as one independent draw, a far more honest unit of independence than treating each stock-month as independent. The tradeoff: it still assumes the monthly coefficient ESTIMATES are independent across time, which breaks under autocorrelation exactly the way the IC series does elsewhere in this module, so a Newey-West adjustment on top is standard practice.`,
    answer: `Pooled OLS treats each (stock, month) as an independent observation, but a market-wide shock correlates every stock's residual within a month, so pooled standard errors come out too small and overstate significance. Fama-MacBeth instead runs one cross-sectional regression per month, then averages the resulting monthly coefficients over time, using the TIME-SERIES variance of those monthly estimates for the standard error -- treating each month, not each stock-month, as the unit of independence, which handles within-month cross-sectional correlation correctly. It still assumes the monthly coefficients themselves are independent across time, so a Newey-West correction on top is standard when they aren't.`,
    python: `import pandas as pd
import numpy as np

# panel: long format, one row per (date, ticker), columns btm, size, fwd_ret
rng = np.random.default_rng(0)
dates = pd.date_range("2016-01-31", periods=36, freq="ME")
rows = []
for d in dates:
    n = 200
    btm = rng.normal(size=n)
    size = rng.normal(size=n)
    monthly_shock = rng.normal(scale=0.02)          # correlated WITHIN the month
    fwd_ret = 0.01 * btm - 0.005 * size + monthly_shock + rng.normal(scale=0.03, size=n)
    rows.append(pd.DataFrame({"date": d, "btm": btm, "size": size, "fwd_ret": fwd_ret}))
panel = pd.concat(rows, ignore_index=True)

# Fama-MacBeth: one cross-sectional OLS per month, collect the coefficients
def month_ols(g: pd.DataFrame) -> pd.Series:
    X = np.column_stack([np.ones(len(g)), g["btm"], g["size"]])
    y = g["fwd_ret"].to_numpy()
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    return pd.Series(beta, index=["alpha", "btm_beta", "size_beta"])

monthly_betas = panel.groupby("date").apply(month_ols)

fm_mean = monthly_betas.mean()
fm_se = monthly_betas.std(ddof=1) / np.sqrt(len(monthly_betas))   # time-series SE
fm_t = fm_mean / fm_se
print(fm_mean.round(4))
print(fm_t.round(2))   # t-stats using the honest monthly unit of independence`,
    trap: `Reporting Fama-MacBeth standard errors without checking the time series of monthly coefficients for its own autocorrelation. If the btm_beta series is itself autocorrelated month to month (a slow-moving factor premium), the basic Fama-MacBeth SE formula understates uncertainty the same way an unadjusted IC series does, and needs the same Newey-West fix.`,
    followUp: `You have only 36 months of data but 2,000 stocks per month. Which dimension is actually scarce for Fama-MacBeth's standard error, and would adding more stocks per month or more months do more to tighten the confidence interval? (Months are scarce -- the SE comes from the time-series variance of 36 monthly estimates, so more stocks per month sharpens each individual month's estimate only slightly, while more months directly shrinks the standard error via a larger effective sample in the dimension that actually matters.)`,
  },
  {
    id: "qr-stats-20260831-spa-test",
    module: "stats",
    title: "Hansen's SPA test: fixing White's Reality Check's conservative bias",
    difficulty: "hard",
    question: `You ran White's Reality Check on 200 candidate strategies against a benchmark and it says none are significant, even though your best strategy's raw Sharpe looks genuinely good. A colleague says the Reality Check is known to be conservative and suggests Hansen's SPA test instead. What's actually different, and why would it change the conclusion?`,
    thinking: `White's Reality Check bootstraps the null distribution of the max statistic across all 200 strategies under the null that the best one has zero true edge, but it recenters every strategy to exactly zero -- including ones with obviously poor sample performance that were never realistically going to be the best. Those bad strategies still contribute noise to the bootstrapped distribution of the max, inflating the critical value and making the test harder to reject than it needs to be. Hansen's SPA test recenters more carefully: strategies whose sample performance is far enough below zero keep more of their own (negative) drag instead of being pulled all the way to zero, since they're implausible candidates for "the best" under any reasonable null. That tightens the null distribution and gives uniformly more power without inflating the false-positive rate -- same idea, better-constructed null.`,
    answer: `White's Reality Check bootstraps the null distribution of the max statistic treating every candidate, including obviously bad ones, as an equally plausible "best" performer, which inflates the critical value and makes the test conservative. Hansen's SPA test recenters the null so poorly-performing strategies contribute less to that max distribution, since they were never realistically going to be the best -- same multiple-testing correction idea, tighter null, uniformly more power to detect a genuinely good strategy among many mediocre ones.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_days, n_strategies = 500, 200

# simulate returns: 197 strategies with zero true edge, 3 with a small real edge
true_mean = np.concatenate([np.zeros(197), np.full(3, 0.0003)])
returns = true_mean + rng.normal(0, 0.01, size=(n_days, n_strategies))
avg_perf = returns.mean(axis=0)
best_stat = avg_perf.max() * np.sqrt(n_days)

def bootstrap_max(recenter: bool, n_boot: int = 500) -> np.ndarray:
    # Reality Check recenters every strategy to exactly zero under the null;
    # SPA-style recentering leaves clearly-bad strategies (well below zero)
    # closer to their own sample mean, so they stop inflating the max
    centered = returns - avg_perf if recenter else returns - np.minimum(avg_perf, 0.0)
    boot_stats = np.empty(n_boot)
    for b in range(n_boot):
        idx = rng.integers(0, n_days, n_days)          # i.i.d. bootstrap resample
        boot_stats[b] = centered[idx].mean(axis=0).max() * np.sqrt(n_days)
    return boot_stats

rc_null = bootstrap_max(recenter=True)
spa_null = bootstrap_max(recenter=False)

print("observed:", round(best_stat, 3))
print("Reality Check p:", round((rc_null >= best_stat).mean(), 3))
print("SPA-style p:", round((spa_null >= best_stat).mean(), 3))   # typically smaller`,
    trap: `Treating "SPA says significant, Reality Check didn't" as evidence you found a data-mining bug in the earlier test. More often it's simply SPA's higher power on the exact same data, not a sign anything was computed differently or wrong.`,
    followUp: `If only 3 of the 200 strategies have positive average sample performance while the other 197 are clearly negative, does that make the plain Reality Check especially conservative on this specific dataset? (Yes -- the more clearly-bad strategies there are dragging the naive zero-recentered null upward, the bigger the gap between Reality Check and SPA becomes.)`,
  },
  {
    id: "qr-stats-20260901-hurst-exponent",
    module: "stats",
    title: "Hurst exponent: testing whether a return series is trending, mean-reverting, or a random walk",
    difficulty: "core",
    question: `A colleague claims a price series "clearly mean-reverts" just from eyeballing a chart. How would you test that quantitatively, and what does the Hurst exponent actually measure?`,
    thinking: `The Hurst exponent H characterizes how a series' range of movement scales with the length of time you look at it. For a pure random walk, the range of possible movement grows with the square root of time -- that's H = 0.5, the null hypothesis of "no memory." A trending (persistent) series has moves that reinforce themselves, so the range grows FASTER than square-root-of-time, giving H > 0.5. A mean-reverting (anti-persistent) series has moves that tend to get undone, so the range grows SLOWER than square-root-of-time, giving H < 0.5. It's estimated via rescaled range (R/S) analysis: split the series into windows of various lengths, compute the range of cumulative deviations from the mean divided by the standard deviation within each window, average across windows of the same length, then regress log(R/S) against log(window length) -- the slope of that regression is the Hurst estimate. The catch a quant has to hold onto: H is estimated with real sampling noise, especially on short histories, so "H = 0.47" is not obviously different from 0.5 without a confidence interval or a formal test (like a variance ratio test) alongside it -- eyeballing a chart and eyeballing an H estimate are both susceptible to the same overconfidence.`,
    answer: `The Hurst exponent measures how a series' range of movement scales with the time horizon: H = 0.5 is a pure random walk (range scales with sqrt of time), H > 0.5 is persistent/trending (range grows faster, moves reinforce themselves), and H < 0.5 is anti-persistent/mean-reverting (range grows slower, moves tend to reverse). It's estimated via rescaled-range analysis -- regressing log(R/S) against log(window length) across multiple window sizes and reading off the slope. The key discipline: report it with a confidence interval or pair it with a formal test, since a small deviation from 0.5 on a short history is easily sampling noise, not a real regime.`,
    python: `import numpy as np
import pandas as pd

def hurst_exponent(series: pd.Series, min_window: int = 8, max_window: int = 100) -> float:
    windows = np.unique(np.geomspace(min_window, max_window, num=15).astype(int))
    rs_values = []
    x = series.to_numpy()

    for w in windows:
        n_chunks = len(x) // w
        if n_chunks < 1:
            continue
        rs_chunk = []
        for i in range(n_chunks):
            chunk = x[i * w:(i + 1) * w]
            deviations = np.cumsum(chunk - chunk.mean())   # cumulative deviation from mean
            r = deviations.max() - deviations.min()         # range of the cumulative deviation
            s = chunk.std(ddof=1)
            if s > 0:
                rs_chunk.append(r / s)
        if rs_chunk:
            rs_values.append((w, np.mean(rs_chunk)))

    log_w = np.log([w for w, _ in rs_values])
    log_rs = np.log([rs for _, rs in rs_values])
    hurst, _ = np.polyfit(log_w, log_rs, 1)   # slope of log(R/S) vs log(window)
    return float(hurst)

rng = np.random.default_rng(0)
random_walk = pd.Series(rng.normal(0, 1, 2000).cumsum())
mean_reverting = pd.Series(np.sin(np.linspace(0, 60 * np.pi, 2000)) + rng.normal(0, 0.3, 2000))

print("random walk H:", round(hurst_exponent(random_walk), 3))          # near 0.5
print("mean-reverting H:", round(hurst_exponent(mean_reverting), 3))    # below 0.5`,
    trap: `Computing a single H value on a few hundred data points and treating it as a confident regime classification. R/S estimates are noisy at short sample lengths, and H = 0.55 on 300 observations is nowhere near strong enough evidence to reject the H = 0.5 random-walk null without a proper confidence interval or bootstrap.`,
    followUp: `How would you build a confidence interval around your H estimate rather than reporting a single point value? (Bootstrap: resample blocks of the series with replacement, many times, recompute H each time, and take the empirical spread of those estimates as the confidence interval -- the same block-bootstrap logic used elsewhere for autocorrelated strategy returns.)`,
  },
  {
    id: "qr-stats-20260902-effective-independent-tests",
    module: "stats",
    title: "Bonferroni's blind spot: correcting for correlated, not independent, trials",
    difficulty: "hard",
    question: `You backtested 200 candidate signals built from overlapping raw features (many are just different lookback windows of the same underlying momentum idea) and found 6 with IC t-stats above 3. A naive Bonferroni correction with 200 tests would wipe out most of them. Is that the right correction to apply?`,
    thinking: `Bonferroni divides your significance threshold by the raw number of tests, which assumes each test is an independent roll of the dice -- true for genuinely unrelated hypotheses, false for a family of signals built from overlapping lookback windows of the same underlying idea, which share most of their information. Applying the naive count (200) treats near-duplicate signals as if each were a fresh independent bet, which is far too conservative and risks burying real discoveries under an inflated false-negative rate. The fix is to estimate the EFFECTIVE number of independent tests from the correlation structure of the candidates' return series -- for instance via the eigenvalues of their correlation matrix: a family of near-duplicates concentrates variance into one or two large eigenvalues (few effective bets), while genuinely diverse signals spread variance across many eigenvalues (closer to the raw count). You still need some correction, just not one calibrated to a trial count that overstates how many independent chances you actually took.`,
    answer: `Bonferroni with the raw trial count (200) assumes independence, which overcorrects badly when many of those signals are correlated variants of the same idea. Estimate the effective number of independent tests from the eigenvalue spread of the signals' correlation matrix -- a Nyholt/Cheverud-style formula that shrinks toward 1 as eigenvalues concentrate into a few dominant components -- and apply the correction using that smaller, more honest number instead.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
# simulate 200 correlated signal-return series -- many are near-duplicates:
# a shared momentum factor plus small idiosyncratic noise per variant
n_days, n_signals = 500, 200
common_factor = rng.normal(size=n_days)
returns = pd.DataFrame(
    common_factor[:, None] * 0.8 + rng.normal(scale=0.6, size=(n_days, n_signals))
)

corr = returns.corr().to_numpy()
eigvals = np.linalg.eigvalsh(corr)   # symmetric matrix -> real eigenvalues

# Nyholt/Cheverud-style effective number of independent tests: shrinks toward
# 1 as eigenvalues concentrate (highly correlated family), toward M as they flatten out
M = n_signals
eff_tests = 1 + (M - 1) * (1 - eigvals.var(ddof=1) / M)

alpha = 0.05
bonferroni_naive = alpha / M
bonferroni_effective = alpha / eff_tests
print("naive Bonferroni alpha:", round(bonferroni_naive, 6))
print("effective-M Bonferroni alpha:", round(bonferroni_effective, 6), "M_eff:", round(eff_tests, 1))`,
    trap: `Applying naive Bonferroni with the raw count of 200 and concluding the discoveries don't survive correction. It's the opposite failure mode from p-hacking -- instead of under-correcting for a search, you over-correct for one that wasn't nearly as broad as it looks, potentially discarding a real, tradable signal because of how the search was counted, not because of any real evidence against it.`,
    followUp: `What would make M_eff estimated from eigenvalues understate the true number of independent bets? (If the sample history used to estimate the correlation matrix is short relative to the number of signals, the correlation estimates themselves are noisy and can spuriously look more or less concentrated than the true underlying relationship, so M_eff inherits that estimation error too.)`,
  },
  {
    id: "qr-stats-20260903-jarque-bera-normality",
    module: "stats",
    title: "Testing whether daily strategy returns are normal before trusting a t-test",
    difficulty: "warmup",
    question: `Before reporting a Sharpe ratio's confidence interval using a standard t-test, your interviewer asks: how would you check whether that's even a reasonable thing to do, given daily strategy returns are famously fat-tailed and skewed?`,
    thinking: `Reach for the Jarque-Bera test, which checks the null hypothesis that a sample's skewness is 0 and excess kurtosis is 0 -- the two population moments a true normal distribution has -- by combining sample skewness and kurtosis into a single chi-squared-distributed statistic, where a small p-value rejects normality. This matters directly for the Sharpe question because the usual t-test-based confidence interval for a Sharpe ratio assumes returns are i.i.d. normal, and daily strategy returns routinely fail that with negative skew (rare large losses) and excess kurtosis (fat tails from volatility clustering). A low Jarque-Bera p-value is the signal to either report the CI with an explicit caveat or switch to a method that doesn't assume normality, like a block bootstrap on the returns themselves. The test doesn't fix anything on its own -- it just tells you whether the assumption underlying the simpler method is trustworthy enough to lean on, or whether it's worth paying for a more robust approach.`,
    answer: `Run the Jarque-Bera test, which checks whether sample skewness and excess kurtosis are both consistent with zero -- true for a normal distribution -- via a single chi-squared statistic. A small p-value rejects normality, which is expected for daily strategy returns, typically negatively skewed and fat-tailed, and is the signal to either caveat the t-test-based Sharpe CI explicitly or switch to a bootstrap-based CI that doesn't assume normality.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
# simulate fat-tailed, negatively skewed daily returns -- realistic for a strategy
# with occasional large drawdowns, unlike a symmetric normal
returns = np.concatenate([
    rng.normal(0.001, 0.01, 950),
    rng.normal(-0.04, 0.02, 50),   # rare large-loss days, fattens the left tail
])

jb_stat, jb_pvalue = stats.jarque_bera(returns)
print("JB stat:", round(jb_stat, 2), "p-value:", round(jb_pvalue, 4))

skew = stats.skew(returns)
kurt = stats.kurtosis(returns)   # excess kurtosis, 0 for a true normal
print("skew:", round(skew, 2), "excess kurtosis:", round(kurt, 2))

if jb_pvalue < 0.05:
    print("Reject normality -- prefer a bootstrap CI for the Sharpe ratio")`,
    trap: `Treating a rejected Jarque-Bera test as disqualifying for using a Sharpe ratio at all, rather than what it actually says: it's the standard t-test-based confidence interval around it that's unreliable. The Sharpe ratio remains a fine summary statistic; it's specifically the parametric CI construction that needs a more robust alternative.`,
  },
  {
    id: "qr-stats-20260904-block-bootstrap",
    module: "stats",
    title: "Block bootstrap for autocorrelated returns",
    difficulty: "core",
    question: `You want a confidence interval on a strategy's annualized Sharpe ratio via bootstrap. If you resample daily returns with the standard iid bootstrap (drawing individual days with replacement), what goes wrong when the strategy's returns are autocorrelated -- say, a slow-moving trend strategy -- and how does a block bootstrap fix it?`,
    thinking: `An iid bootstrap treats each day's return as if it were independent of every other day, then randomly reshuffles them, which by construction destroys any serial correlation structure the true return series has. If the actual strategy returns are positively autocorrelated, as trend-following often is over short horizons, the standard iid bootstrap resamples typically show artificially small variance relative to the truth, because reshuffling independently averages out streaks that a genuinely autocorrelated series would preserve. That makes the resulting confidence interval on the Sharpe ratio too narrow -- falsely precise. The block bootstrap fixes this by resampling contiguous blocks of consecutive days, long enough to span the autocorrelation's typical horizon, rather than individual days, preserving the local dependence structure within each block while still bootstrapping across blocks.`,
    answer: `The iid bootstrap reshuffles days independently, destroying the serial correlation in the true series, which typically makes the bootstrapped Sharpe CI too narrow when returns are actually autocorrelated. A block bootstrap resamples contiguous chunks of consecutive days instead of single days, preserving the local dependence structure within each block while still randomizing across blocks, giving a more honest, usually wider, CI.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1000
# simulate autocorrelated returns via an AR(1) process -- a stand-in for
# a slow trend strategy's genuinely dependent daily P&L
noise = rng.normal(0, 0.01, n)
returns = np.zeros(n)
for t in range(1, n):
    returns[t] = 0.3 * returns[t - 1] + noise[t]   # positive serial correlation

def sharpe(r):
    return r.mean() / r.std() * np.sqrt(252)

def iid_bootstrap_ci(r, n_boot=2000):
    boots = [sharpe(rng.choice(r, size=len(r), replace=True)) for _ in range(n_boot)]
    return np.percentile(boots, [2.5, 97.5])

def block_bootstrap_ci(r, block_len=20, n_boot=2000):
    n_blocks = len(r) // block_len
    boots = []
    for _ in range(n_boot):
        starts = rng.integers(0, len(r) - block_len, n_blocks)
        sample = np.concatenate([r[s:s + block_len] for s in starts])
        boots.append(sharpe(sample))
    return np.percentile(boots, [2.5, 97.5])

print("iid CI:  ", np.round(iid_bootstrap_ci(returns), 3))     # artificially narrow
print("block CI:", np.round(block_bootstrap_ci(returns), 3))    # wider, more honest`,
    trap: `Picking a block length that's too short relative to the true autocorrelation horizon -- if the dependence decays over roughly 20 days but the block length is 5, only part of the missing variance is recovered and the CI is still falsely narrow, just less so.`,
    followUp: `How would you choose the block length in practice rather than guessing? (Look at the sample autocorrelation function of the returns and pick a block length past the lag where autocorrelation decays to roughly zero, or use a data-driven method like the stationary bootstrap's geometric block length tuned to that decay horizon.)`,
  },
  {
    id: "qr-stats-20260905-sharpe-standard-error",
    module: "stats",
    title: "Standard error of the Sharpe ratio: building a confidence interval, not just a point estimate",
    difficulty: "hard",
    question: `A strategy shows a backtested Sharpe ratio of 1.2 over 3 years of daily returns. Your PM asks: what's the confidence interval on that 1.2? How do you actually compute a standard error for a Sharpe ratio rather than just reporting the point estimate?`,
    thinking: `The Sharpe ratio is a ratio of two estimated quantities -- mean and standard deviation of returns -- so its own sampling variance isn't the variance of either input alone; it needs its own asymptotic formula. Under the assumption of i.i.d. normal returns, the classic result (Lo, 2002) gives the standard error of the estimated Sharpe as approximately sqrt((1 + 0.5*SR^2) / n), where n is the number of return observations and SR is the (per-period, not annualized) Sharpe ratio -- note the SR^2 term means the standard error itself grows with the Sharpe you're trying to measure, not just shrinking with more data. With daily data for 3 years, n is roughly 750, which sounds like a lot, but the resulting standard error on a daily Sharpe of about 0.076 (1.2 annualized / sqrt(252)) is still non-trivial relative to the estimate, and that uncertainty compounds when you annualize by multiplying by sqrt(252). The formula also assumes i.i.d. normal returns with no autocorrelation, which is close to never literally true for real return series -- positive autocorrelation (common in less liquid strategies) inflates the true standard error beyond what the naive formula reports, so this is a lower bound on uncertainty, not the final word.`,
    answer: `Use Lo's asymptotic formula: SE(Sharpe) is approximately sqrt((1 + 0.5*SR^2) / n) for the per-period Sharpe under i.i.d. normal returns, where n is the number of return observations. Scale up for annualization the same way the Sharpe itself is annualized. This assumes no autocorrelation, so for a strategy with serially correlated returns treat this as an optimistic lower bound and widen it (e.g. via a block bootstrap) rather than trusting it at face value.`,
    python: `import numpy as np

def sharpe_confidence_interval(daily_returns: np.ndarray, periods_per_year: int = 252, z: float = 1.96):
    n = len(daily_returns)
    mu, sigma = daily_returns.mean(), daily_returns.std(ddof=1)
    sr_daily = mu / sigma

    # Lo (2002) asymptotic standard error of the estimated Sharpe ratio,
    # under the i.i.d.-normal-returns assumption -- note it scales with SR^2 too,
    # not just 1/sqrt(n), so a higher measured Sharpe is itself noisier to pin down
    se_daily = np.sqrt((1 + 0.5 * sr_daily ** 2) / n)

    sr_annual = sr_daily * np.sqrt(periods_per_year)
    se_annual = se_daily * np.sqrt(periods_per_year)   # same sqrt(T) scaling as the Sharpe itself

    return sr_annual, (sr_annual - z * se_annual, sr_annual + z * se_annual)

rng = np.random.default_rng(0)
# simulate 3 years of daily returns with a true annualized Sharpe near 1.2
daily = rng.normal(1.2 / 252, 1.0 / np.sqrt(252), size=750)
sr, (lo, hi) = sharpe_confidence_interval(daily)
print(f"Sharpe = {sr:.2f}, 95% CI = ({lo:.2f}, {hi:.2f})")
# the interval is often surprisingly wide even with 750 daily observations`,
    trap: `Reporting the point estimate "Sharpe = 1.2" with no interval at all, or worse, treating a Sharpe from 3 years of daily data as precisely known because n=750 sounds large -- the SR^2 term in the standard error formula means a genuinely good strategy's Sharpe is intrinsically harder to pin down precisely than a mediocre one's, not easier.`,
    followUp: `How does positive autocorrelation in the returns change this? (It inflates the true variance beyond Lo's i.i.d. formula -- the same issue as overlapping-returns Newey-West adjustment -- so the honest move is either a Newey-West-adjusted version of the Sharpe SE or a block bootstrap over the return series, both of which widen the interval further.)`,
  },
  {
    id: "qr-stats-20260906-attenuation-bias-noisy-signal",
    module: "stats",
    title: "Attenuation bias: why a noisily-measured signal understates its own true IC",
    difficulty: "hard",
    question: `You regress forward returns on a signal that is itself estimated with error -- say, an analyst-revision score built from a small, noisy sample of estimates for many names. The measured IC comes back at 0.02, weaker than a cleaner version of the same idea on the largest, most-covered names, where it's 0.05. Before concluding the small-cap version of the signal is genuinely weaker, what statistical effect should you rule out?`,
    thinking: `Separate two different reasons a regression slope, and by extension an IC, can come out small: the true relationship is weak, or the true relationship is fine but your X variable is measured with noise -- attenuation bias, the classical errors-in-variables result. Adding pure measurement noise to a predictor doesn't change the true relationship between the underlying quantity and the outcome, but it adds variance to the observed predictor that has zero covariance with the outcome, diluting the measured correlation toward zero -- and the effect is mechanically larger the noisier the measurement. A signal built from fewer, noisier analyst estimates, typical for small caps that get less coverage, will show a systematically smaller measured IC than the identical construction on well-covered large caps, even if the TRUE underlying relationship is equally strong in both universes. This matters exactly for a coverage-driven split like large-cap vs small-cap, since coverage quality itself correlates with the split you're trying to draw a conclusion from -- so estimate the measurement noise directly and correct the observed correlation, or at minimum report a reliability-adjusted IC alongside the raw one.`,
    answer: `Rule out attenuation bias (classical errors-in-variables) before concluding the small-cap signal is truly weaker: measurement noise in the predictor mechanically shrinks the measured correlation toward zero even when the true underlying relationship is identical, and small caps' thinner analyst coverage means that version of the signal is measured with more error by construction. Estimate the signal's reliability (signal variance over total variance, from analyst-estimate dispersion) and report a reliability-adjusted IC -- the raw 0.02 vs 0.05 gap may be entirely a measurement-noise artifact rather than a real difference in the underlying relationship.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 2000

# true underlying signal is IDENTICAL in strength for both universes --
# only the measurement noise added on top differs by coverage quality
true_signal = rng.normal(size=n)
fwd_return = 0.05 * true_signal + rng.normal(scale=1.0, size=n)   # same true relationship

# large-cap: well-covered, low measurement noise added to the true signal
observed_large = true_signal + rng.normal(scale=0.3, size=n)
# small-cap: thin analyst coverage, much noisier measurement of the SAME true signal
observed_small = true_signal + rng.normal(scale=1.5, size=n)

ic_large = np.corrcoef(observed_large, fwd_return)[0, 1]
ic_small = np.corrcoef(observed_small, fwd_return)[0, 1]
print("measured IC, large-cap (low noise):", round(ic_large, 3))
print("measured IC, small-cap (high noise):", round(ic_small, 3))
# the gap is entirely attenuation bias -- the TRUE relationship never changed

# reliability = signal variance / (signal variance + noise variance);
# dividing the observed IC by sqrt(reliability) approximately undoes the dilution
reliability_small = np.var(true_signal) / np.var(observed_small)
corrected_ic_small = ic_small / np.sqrt(reliability_small)
print("noise-corrected small-cap IC:", round(corrected_ic_small, 3))   # much closer to large-cap's`,
    trap: `Concluding a signal "doesn't work in small caps" from a lower raw IC without checking whether the signal's own input data is noisier there. Coverage-driven noise differences are common precisely in the splits people care most about (small vs large cap, emerging vs developed, low vs high analyst coverage), so the comparison is confounded exactly where the conclusion is being drawn.`,
    followUp: `If you can't directly measure the noise variance to correct for it, what's a cheaper diagnostic that at least tells you attenuation is present? (Split the small-cap universe further by analyst-count buckets and check whether measured IC rises monotonically with coverage for the identical signal construction -- a rising IC purely as a function of coverage, with nothing else changing, is the fingerprint of attenuation rather than a genuinely weaker relationship.)`,
  },
  {
    id: "qr-stats-20260907-statistical-vs-economic-significance",
    module: "stats",
    title: "A signal with a highly significant t-stat but no economic significance",
    difficulty: "warmup",
    question: `You test a signal on 15 years of daily cross-sectional data and get an IC t-stat of 6.2 (very significant), but the raw IC itself is 0.008. Your PM is unimpressed and says it's not worth trading. Who's right, and what's the distinction being made?`,
    thinking: `Both can be right at once, because significance and magnitude are answering different questions. The t-stat answers "is this relationship distinguishable from pure noise, given how much data I have" -- and with 15 years of daily cross-sectional observations, n is enormous, so even a very small true IC becomes statistically detectable; the t-stat is roughly IC times sqrt(n), so a tiny IC combined with a huge n can still clear a significance bar easily. The PM's question is different: "is this relationship large enough, after costs and given achievable position sizing, to move the needle on P&L." An IC of 0.008 is close to indistinguishable from zero in practical terms -- it might not survive transaction costs, and the position sizes it would justify are tiny relative to any capacity target. Large n makes it easy to find statistically real but economically trivial relationships; the fix isn't a different test, it's reporting both numbers together and setting an explicit economic bar (e.g. minimum IC needed to clear costs at target capacity) rather than treating "significant" as synonymous with "tradeable."`,
    answer: `Both are right -- they're answering different questions. Statistical significance (the t-stat) asks whether the relationship is distinguishable from noise given the sample size; with enormous n from 15 years of daily cross-sectional data, even a tiny true IC clears that bar easily, since the t-stat scales roughly with IC times sqrt(n). Economic significance asks whether the effect is large enough to matter after costs and realistic sizing -- an IC of 0.008 likely isn't. Report both together and set an explicit minimum-IC bar tied to costs and target capacity, rather than treating "statistically significant" as "worth trading."`,
    python: `import numpy as np

def ic_t_stat(ic: float, n: int) -> float:
    # standard large-sample approximation: t ~ IC * sqrt(n)
    # (ignores autocorrelation adjustment for this illustration)
    return ic * np.sqrt(n)

years, obs_per_year = 15, 252
n = years * obs_per_year

tiny_ic = 0.008
t = ic_t_stat(tiny_ic, n)
print(f"IC = {tiny_ic}, n = {n}, t-stat = {t:.2f}")   # highly "significant" from n alone

# show how little n it actually takes to make an even smaller IC "significant"
for test_ic in [0.001, 0.003, 0.008, 0.02]:
    needed_n = (1.96 / test_ic) ** 2   # n required to hit t=1.96 (95% significance) for this IC
    print(f"IC={test_ic:.3f} needs n={needed_n:,.0f} obs to be 'significant' at 95%")
# a genuinely tiny IC still clears significance with a large enough sample --
# significance alone says nothing about whether it's big enough to trade`,
    trap: `Reporting only the t-stat (or only the p-value) in a signal writeup and treating "p < 0.05" as the finish line. A large enough sample makes almost any nonzero true effect eventually pass a significance test, so the t-stat alone can't distinguish a real, tradeable edge from real-but-economically-irrelevant noise.`,
    followUp: `How would you set a principled minimum-IC bar instead of an arbitrary round number? (Back it out from the strategy's cost structure and target capacity: given expected turnover and per-trade cost, solve for the minimum IC at which expected post-cost P&L is positive at the position sizes you'd actually run, rather than picking a threshold like "IC > 0.02" out of habit.)`,
  },
  {
    id: "qr-stats-20260908-se-vs-std",
    module: "stats",
    title: "Standard deviation vs standard error: what shrinks with sample size",
    difficulty: "warmup",
    question: `A colleague says "the daily returns have a standard deviation of 1.5 percent, and with 500 observations the standard error is small, so we can be confident the mean return is really positive." Are standard deviation and standard error the same idea, and why does having more observations change the second number but not the first?`,
    thinking: `Standard deviation describes the spread of the DATA itself -- how much any single daily return typically differs from the average return, a property of the underlying process that does not shrink just because you watched it for longer; if daily returns genuinely have 1.5% typical dispersion, that stays roughly 1.5% whether you have 50 or 50,000 observations, because it describes one draw, not an average. Standard error describes the spread of an ESTIMATE -- specifically how much the sample MEAN would vary if you reran the whole data-collection process many times -- and because averaging noisy things cancels noise, the standard error of a mean shrinks as one over the square root of the sample size. This is exactly the mechanism behind every Sharpe-ratio-standard-error and IC-significance card elsewhere in this module; confusing the two means treating the raw volatility of daily returns as if it told you how confident to be in the AVERAGE, when on its own it says nothing about that.`,
    answer: `Standard deviation measures the dispersion of individual observations -- a property of the data-generating process that does not shrink with sample size. Standard error measures the uncertainty in an ESTIMATE, such as the sample mean, and equals standard deviation divided by the square root of the number of observations -- so it DOES shrink as you collect more data, because averaging cancels noise. "500 observations makes the standard error small" is a claim about the mean's precision, not about the return series itself, which is still just as volatile as before.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
daily_returns = rng.normal(0.0005, 0.015, size=500)   # true std = 1.5%, mean = 0.05%

sample_std = daily_returns.std(ddof=1)                # ~1.5% regardless of n
standard_error_of_mean = sample_std / np.sqrt(len(daily_returns))

print(round(sample_std, 4), round(standard_error_of_mean, 5))

# demonstrate: std stays ~flat as n grows, SE keeps shrinking
for n in [50, 500, 5000, 50000]:
    sample = rng.normal(0.0005, 0.015, size=n)
    s = sample.std(ddof=1)
    se = s / np.sqrt(n)
    print(n, round(s, 4), round(se, 5))
# std column: hovers near 0.015 at every n
# SE column: keeps shrinking, roughly halving every time n quadruples`,
    trap: `Reporting a Sharpe ratio's numerator (the mean) as "confident" just because the DENOMINATOR -- the return series' own standard deviation -- happens to be small in absolute terms. A low-volatility strategy does not automatically have a well-estimated mean; that requires enough observations RELATIVE TO the volatility, which is exactly what the Sharpe-ratio standard error cards elsewhere in this module quantify.`,
    followUp: `Given standard error equals standard deviation over the square root of n, how many more observations do you need to cut the standard error in half? (4x -- the square-root relationship means precision improves very slowly with more data, which is the whole reason track records take years to become statistically meaningful.)`,
  },
  {
    id: "qr-stats-20260909-deflated-sharpe-ratio",
    module: "stats",
    title: "Deflated Sharpe Ratio: discounting a backtested Sharpe for how many strategies you tried",
    difficulty: "hard",
    question: `You tested 200 signal variants over the same historical data and kept the one with the best backtested Sharpe ratio, 2.1. A colleague says the "real" Sharpe you should trust is much lower than 2.1, even though the backtest math is correct. Why, and how would you quantify the discount?`,
    thinking: `This is the multiple-testing problem applied to backtesting: if you try enough worthless strategies against the same noisy historical sample, the BEST of them will show an impressively high Sharpe purely by chance, the same way the tallest person in a big enough random crowd looks unusually tall without being special. A Sharpe of 2.1 chosen as the best of 200 trials is much less trustworthy than the same 2.1 as your ONE pre-registered hypothesis, even though the number itself is computed identically. The Deflated Sharpe Ratio (Bailey & Lopez de Prado) formalizes this: it computes the probability that the observed Sharpe exceeds what you'd expect from the MAXIMUM of N independent Sharpe ratios under a null of zero true skill, using the expected value of a maximum of N Gaussians (which grows like sqrt(2 ln N)) as the bar you have to clear, further adjusted for the skew and kurtosis of the actual return distribution. More trials tested means a higher bar, so the same raw Sharpe becomes less impressive.`,
    answer: `Selecting the best of many backtested variants is a multiple-comparisons problem: the maximum of many noisy Sharpe estimates is upward-biased even with zero true skill, purely from selection. The Deflated Sharpe Ratio corrects for this by computing the probability the observed Sharpe exceeds the EXPECTED maximum of N independent trials under the null (which grows roughly with sqrt(2 ln N)), adjusted for the return distribution's skew and kurtosis -- so the same 2.1 Sharpe from 200 trials clears a much higher bar than a single pre-registered test, and often isn't actually significant once deflated.`,
    python: `import numpy as np
from scipy import stats

def deflated_sharpe_ratio(sr_observed, n_trials, n_obs, skew=0.0, kurt=3.0):
    # expected max Sharpe under the null of N independent, skill-less
    # trials -- grows like sqrt(2*ln(N)), the classic max-of-Gaussians result
    euler_gamma = 0.5772
    log_n = np.log(n_trials)
    expected_max_sr = (np.sqrt(2 * log_n) - euler_gamma / np.sqrt(2 * log_n)) / np.sqrt(n_obs)

    # standard error of the Sharpe estimate, adjusted for skew/kurtosis
    # of the actual return distribution (fat tails widen the SE)
    sr_std = np.sqrt(
        (1 - skew * sr_observed + (kurt - 1) / 4 * sr_observed**2) / (n_obs - 1)
    )

    # probability the observed SR exceeds the "by chance" bar
    z = (sr_observed - expected_max_sr) / sr_std
    return stats.norm.cdf(z)

dsr = deflated_sharpe_ratio(sr_observed=2.1 / np.sqrt(252), n_trials=200, n_obs=1260)
print(f"deflated sharpe probability: {dsr:.3f}")   # much less confident than raw 2.1 suggests`,
    trap: `Reporting only the single best backtested Sharpe without disclosing, even to yourself, how many variants were tried to find it. The number of trials is itself a critical piece of information for judging significance -- omitting it, even unintentionally, makes an overfit strategy indistinguishable from a genuinely skillful one on paper.`,
    followUp: `The 200 variants you tried aren't independent -- many share overlapping logic, like different lookback windows of the same base signal. Does that make the multiple-testing correction more or less severe than treating them as 200 independent trials?`,
  },
  {
    id: "qr-stats-20260910-clustered-standard-errors",
    module: "stats",
    title: "Clustering standard errors by date in a panel regression",
    difficulty: "core",
    question: `You regress daily stock returns on a signal across your whole panel -- thousands of stocks, hundreds of dates -- pooled into one big OLS regression, and report the standard OLS standard errors. A colleague says you need to cluster by date. What is that fixing, and why does it usually make your t-stats smaller rather than larger?`,
    thinking: `Recall what plain OLS standard errors assume: every residual is drawn independently of every other residual. In a pooled cross-sectional panel that assumption fails in a very specific direction -- residuals from DIFFERENT stocks on the SAME date share a common shock, a market-wide move, a macro surprise, a data vendor's timing quirk -- so they are correlated with each other even though they are uncorrelated across different dates. That is the mirror image of the Newey-West problem, which fixes correlation ACROSS time for the same entity; clustering by date fixes correlation ACROSS entities on the SAME time period. Ignoring it means the regression behaves as if it has thousands of independent observations per date when it effectively has much closer to one big observation per date, so standard errors come out too small and t-stats too large -- exactly the same mechanism as pretending overlapping windows are independent. Clustering by date recomputes the standard errors using the covariance structure of date-level score contributions, which almost always widens them.`,
    answer: `Pooled OLS assumes every residual is independent, but residuals from different stocks on the same date share common shocks (market moves, macro news), so the effective number of independent observations is far closer to the number of DATES than the number of stock-date rows. Clustering by date corrects the standard errors for that within-date correlation, and because it is adding back variance the naive calculation ignored, it almost always makes standard errors bigger and t-stats smaller -- the naive pooled t-stat was overstating precision by treating correlated observations as independent.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

# panel: long format, one row per (date, ticker), columns 'ret', 'sig', 'date'
rng = np.random.default_rng(0)
n_dates, n_names = 250, 400
dates = np.repeat(np.arange(n_dates), n_names)
# a shared date-level shock injected into every name's return that day --
# exactly the correlation structure clustering is meant to correct for
date_shock = rng.normal(0, 0.01, n_dates)[dates]
sig = rng.normal(0, 1, n_dates * n_names)
ret = 0.001 * sig + date_shock + rng.normal(0, 0.01, n_dates * n_names)
panel = pd.DataFrame({"date": dates, "sig": sig, "ret": ret})

model = smf.ols("ret ~ sig", data=panel).fit()               # naive OLS SEs
clustered = smf.ols("ret ~ sig", data=panel).fit(
    cov_type="cluster", cov_kwds={"groups": panel["date"]}   # cluster by DATE
)
print(round(model.bse["sig"], 6), round(clustered.bse["sig"], 6))
print(round(model.tvalues["sig"], 2), round(clustered.tvalues["sig"], 2))
# clustered SE is materially larger -- naive OLS overstated precision`,
    trap: `Clustering only by stock (to fix serial correlation within a name's own time series) while leaving the same-date correlation across stocks unaddressed. Real panels often need BOTH -- double clustering, by date and by name -- because a signal can be autocorrelated within a stock's own history and share common date-level shocks with every other stock at the same time; fixing only one axis still overstates significance.`,
    followUp: `With both a fast-decaying signal and a slow one in the same panel, does clustering by date correct for the OVERLAPPING-WINDOW problem from the Newey-West card too, or is that still a separate correction you need to add? (Separate -- date clustering fixes cross-sectional correlation within a date; overlapping-window autocorrelation within one name's own time series still needs its own correction, e.g. Newey-West, or double-clustering that includes a within-entity time dimension.)`,
  },
  {
    id: "qr-stats-20260911-welch-vs-student-t",
    module: "stats",
    title: "Welch's t-test vs Student's t-test for comparing two strategies",
    difficulty: "core",
    question: `You want to test whether Strategy A's mean daily return is significantly different from Strategy B's. A has 3 years of history, B only launched 9 months ago, and A's returns look noticeably more volatile. Your teammate reaches for scipy.stats.ttest_ind with default settings. What's wrong with that, and what should change?`,
    thinking: `The default two-sample t-test (Student's) makes an assumption that's easy to forget because it isn't spelled out in the call: it POOLS the two samples' variances into one shared estimate, which is only valid when both populations genuinely share the same variance. That assumption is violated on its face here -- different volatility is stated in the setup -- and the unequal sample sizes on top of it are exactly the combination that makes pooling matter most: with unequal n and unequal variance, Student's t-test's Type I error rate can be badly miscalibrated. Welch's t-test fixes this by using each sample's own variance separately, no pooling, and adjusting the degrees of freedom via the Welch-Satterthwaite equation -- which costs essentially nothing when the variances happen to be equal and protects you when they are not, which is why some statisticians argue it should simply be the default two-sample comparison.`,
    answer: `Student's t-test pools both samples' variances into a single estimate, which is invalid here since A and B visibly have different volatility -- and with unequal sample sizes on top, that mismatch can meaningfully distort the test's Type I error rate. Welch's t-test instead uses each sample's own variance separately and adjusts the degrees of freedom via the Welch-Satterthwaite formula, with no pooling assumption. Pass equal_var=False to scipy's ttest_ind (that's literally Welch's test) -- it costs nothing when variances are actually equal and protects you when they aren't, so there's rarely a reason to default to the pooled version at all.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
# A: 3 years, higher volatility. B: 9 months, lower volatility -- unequal
# n AND unequal variance, the exact combination that breaks pooling
ret_a = rng.normal(0.0003, 0.014, 756)
ret_b = rng.normal(0.0005, 0.008, 189)

# WRONG default: pools variance into one estimate -- invalid when the two
# samples' true variances differ, and worse with unequal sample sizes
t_pooled, p_pooled = stats.ttest_ind(ret_a, ret_b, equal_var=True)

# RIGHT: Welch's t-test -- no pooling, each sample keeps its own variance,
# degrees of freedom adjusted via Welch-Satterthwaite
t_welch, p_welch = stats.ttest_ind(ret_a, ret_b, equal_var=False)

print(round(t_pooled, 3), round(p_pooled, 4))
print(round(t_welch, 3), round(p_welch, 4))
# the p-values can disagree meaningfully -- the pooled version's calibration
# is untrustworthy exactly when variances and sample sizes both differ`,
    trap: `Running Levene's test to "check" whether variances are equal before deciding which t-test to use. That two-step procedure has its own well-documented problem -- the choice of test now depends on a noisy preliminary test that can itself be wrong, especially with a small B sample. Simpler and safer: default to Welch's always, since it converges to the same answer as Student's when variances genuinely are equal.`,
    followUp: `Both return series are also autocorrelated day to day, not just unequal in variance. Does switching to Welch's t-test fix that problem too, or is autocorrelation a completely separate violation that needs its own correction (e.g. block bootstrap or Newey-West) on top of it?`,
  },
  {
    id: "qr-stats-20260912-fisher-z-correlation-ci",
    module: "stats",
    title: "Confidence interval for a correlation: Fisher's z-transform",
    difficulty: "warmup",
    question: `You measure a correlation of 0.35 between two signals using 100 paired daily observations and want an honest confidence interval on it. Why can't you just apply a normal approximation directly to the correlation itself, and what does Fisher's z-transform do instead?`,
    thinking: `A sample correlation coefficient is bounded between minus one and one, and its sampling distribution is skewed except right at zero -- as the true correlation approaches either boundary, the estimator's distribution compresses hard against it, so a symmetric normal approximation applied directly to r either extends nonsensically past the boundary or badly misstates the interval's shape for anything but small correlations near zero. Fisher's fix is a variance-stabilizing transform: z equals one half the natural log of (1 + r) over (1 - r), which maps the bounded interval onto the entire real line and, for reasonably-sized samples, has an approximately NORMAL distribution with a simple standard error of one over the square root of (n minus 3) -- depending only on sample size, not on the unknown true correlation. Build the confidence interval in z-space using that clean normal approximation, then transform the endpoints back to correlation units with the inverse, tanh. The payoff is an interval that respects the boundary and is far more accurate than a naive normal approximation on r directly, especially once correlations climb past roughly 0.3 to 0.4 or the sample is not huge.`,
    answer: `A correlation is bounded in (-1, 1) and its sampling distribution skews as it approaches those bounds, so a symmetric normal approximation applied directly to r is inaccurate and can even suggest values outside the valid range. Fisher's z-transform, one half the log of (1+r) over (1-r), maps r onto the whole real line where it is approximately normal with standard error one over the square root of n minus 3 -- independent of the unknown true correlation. Build the interval in z-space, then invert with tanh to get back an interval in correlation units that respects the boundary.`,
    python: `import numpy as np
from scipy import stats

r = 0.35
n = 100

# Fisher's variance-stabilizing transform: maps (-1, 1) onto the real line
z = 0.5 * np.log((1 + r) / (1 - r))          # equivalently np.arctanh(r)
se_z = 1.0 / np.sqrt(n - 3)                  # depends ONLY on sample size

crit = stats.norm.ppf(0.975)                 # 95% two-sided
z_lo, z_hi = z - crit * se_z, z + crit * se_z

# invert back to correlation units with tanh -- the interval respects
# the -1 to 1 boundary automatically, no clipping required
r_lo, r_hi = np.tanh(z_lo), np.tanh(z_hi)
print(round(r_lo, 3), round(r_hi, 3))

# contrast with the naive (WRONG for this range) direct normal approximation
se_naive = np.sqrt((1 - r**2) / (n - 2))
naive_lo, naive_hi = r - crit * se_naive, r + crit * se_naive
print(round(naive_lo, 3), round(naive_hi, 3))   # noticeably different, less accurate`,
    trap: `Applying the plain normal approximation, r plus or minus a critical value times its naive standard error, when r is not close to zero or the sample is modest. It understates uncertainty near the boundary and can produce a nonsensical interval extending past 1 or below -1 -- an easy tell that the wrong approximation was used.`,
    followUp: `You want to test whether two correlations, measured on independent samples, are significantly different from each other. How does Fisher's z make that test straightforward? (The difference of the two z-values, divided by the combined standard error from both sample sizes, is approximately standard normal -- a clean two-sample z-test that comparing raw correlations directly does not offer.)`,
  },
  {
    id: "qr-stats-20260913-diebold-mariano",
    module: "stats",
    title: "Diebold-Mariano test: is Model A's forecast really more accurate than Model B's?",
    difficulty: "hard",
    question: `You have two competing return-forecasting models scored out-of-sample over the same 500 days, and Model A has a lower mean squared forecast error than Model B. Your PM asks if that difference is statistically meaningful or could be noise. A plain paired t-test on the two error series is tempting -- what's the more appropriate test here, and what does it fix that the paired t-test doesn't?`,
    thinking: `Define the loss differential d_t = L(error_A,t) - L(error_B,t) for some loss function (squared error is the common choice); the question of whether Model A beats Model B reduces to testing whether E[d_t] equals zero. A paired t-test on d_t IS testing exactly that mean, which is why it's tempting -- but forecast errors from time-series models are almost always autocorrelated, for the same reason overlapping windows are: a persistent regime, a multi-step-ahead forecast horizon, or shared exposure to the same underlying series. A plain t-test assumes independent differences, so it understates the true standard error of the mean loss differential and overstates significance. The Diebold-Mariano test is essentially that same paired test, but with a Newey-West-style long-run variance estimate for d_t's mean, truncated at a lag tied to the forecast horizon -- which is exactly why it's the standard tool for this comparison instead of a naive t-test.`,
    answer: `The Diebold-Mariano test is the right tool -- it tests whether the mean loss differential d_t = L(error_A,t) - L(error_B,t) is zero, exactly like a paired t-test, but it estimates that mean's standard error using a Newey-West-style long-run variance that accounts for autocorrelation in d_t, which is nearly always present in forecast errors. A plain paired t-test assumes independent differences and will understate the standard error, overstating how confident you should be that Model A genuinely beats Model B.`,
    python: `import numpy as np
from scipy import stats

def diebold_mariano(loss_a: np.ndarray, loss_b: np.ndarray, h: int = 1) -> tuple[float, float]:
    d = loss_a - loss_b                      # loss differential each period
    n = len(d)
    d_bar = d.mean()

    # Newey-West long-run variance of d_bar: same autocorrelation-
    # correction idea as clustering/Newey-West elsewhere, truncated at
    # h-1 lags since an h-step-ahead forecast error is naturally
    # autocorrelated up to that many lags
    var_d = np.var(d, ddof=0)
    for lag in range(1, h):
        cov = np.cov(d[lag:], d[:-lag])[0, 1]
        var_d += 2 * (1 - lag / h) * cov
    se = np.sqrt(var_d / n)

    dm_stat = d_bar / se
    p_value = 2 * (1 - stats.norm.cdf(abs(dm_stat)))
    return dm_stat, p_value

rng = np.random.default_rng(0)
err_a = rng.normal(0, 1.0, 500)
err_b = err_a + rng.normal(0.05, 0.3, 500)   # B is slightly noisier than A
dm_stat, p_value = diebold_mariano(err_a ** 2, err_b ** 2, h=1)
print(round(dm_stat, 3), round(p_value, 4))`,
    trap: `Running the DM test on in-sample fitted errors instead of genuine out-of-sample forecast errors. The test's asymptotics assume the forecasts being compared are the models' actual predictions for data they didn't see, not residuals from a model fit to minimize exactly that error -- in-sample errors will favor whichever model has more free parameters, not whichever one actually forecasts better.`,
    followUp: `Both models are forecasting the same 5-day-ahead return, so their errors overlap by construction. Does that change the h you'd use in the Newey-West correction inside the DM test, and why? (Yes -- set h to the forecast horizon, e.g. h=5, since overlapping multi-step forecasts induce autocorrelation up to that many lags, the same overlap discipline that applies to Newey-West elsewhere in this module.)`,
  },
  {
    id: "qr-stats-20260914-jobson-korkie-correlated-sharpe",
    module: "stats",
    title: "Comparing two correlated strategies' Sharpe ratios: the Jobson-Korkie/Memmel test",
    difficulty: "hard",
    question: `Strategy A has a backtested Sharpe of 1.8, Strategy B has 1.3, both estimated on the same 5 years of daily returns. The two return series are correlated at about 0.6, since they trade overlapping instruments. Can you use a plain two-sample t-test (or Welch's) to say A's Sharpe is significantly higher than B's, and if not, what should you use instead?`,
    thinking: `A standard two-sample t-test assumes the two samples are INDEPENDENT, which is exactly the assumption that fails here -- A and B's daily returns are drawn on the same calendar days from overlapping markets, so they're correlated, and ignoring that correlation in a naive test gets the variance of the Sharpe DIFFERENCE wrong. What you actually want is a test built around Var(Sharpe_A minus Sharpe_B) that explicitly includes a covariance term between the two Sharpe estimates -- that's the Jobson-Korkie test (with Memmel's later correction to the variance formula, which is the version people actually use), which derives the asymptotic variance of the Sharpe difference as a function of both strategies' variances, their covariance, and their individual Sharpe ratios, then forms a z-statistic from that. The intuition worth holding onto: when two strategies are positively correlated, their Sharpe DIFFERENCE is often more precisely estimable than treating them as independent would suggest, because a lot of common market-wide noise cancels out of the comparison.`,
    answer: `No -- a plain or Welch's t-test assumes independence, which two correlated strategies violate, and gets the variance of the Sharpe difference wrong. Use the Jobson-Korkie test with Memmel's correction: it derives Var(Sharpe_A minus Sharpe_B) from both strategies' variances, their COVARIANCE, and their Sharpe ratios, then forms a z-statistic from the observed Sharpe gap divided by the square root of that variance. Positive correlation between the two strategies generally tightens the test relative to wrongly assuming independence.`,
    trap: `Assuming that because both Sharpes individually look statistically significant from zero, their DIFFERENCE must also be significant. Significance of each Sharpe on its own says nothing about the precision of the gap between them -- that requires the joint, covariance-aware variance, which can make a seemingly large gap statistically weak, or a small gap surprisingly solid, depending on the correlation structure.`,
    followUp: `How would you estimate the correlation term you need for the Memmel variance formula if Strategy B only has 2 years of live history against Strategy A's 5 years of backtest?`,
  },
  {
    id: "qr-stats-20260915-law-of-small-numbers",
    module: "stats",
    title: "The law of small numbers: why 20 good trades don't prove a strategy works",
    difficulty: "warmup",
    question: `A researcher shows you a strategy that won 14 of its last 20 trades and asks if that's statistically meaningful. How do you reason about it on the spot, and what's the underlying mistake in trusting a small sample this way?`,
    thinking: `This is the "law of small numbers" -- intuition treats small samples as if they already behave like the large samples the true law of large numbers describes, but a small sample's own randomness is huge relative to its size. Frame it as a hypothesis test in your head: under a null of a fair coin (50% win rate), what's the probability of seeing 14-or-more wins in 20 trades just by chance? That's a binomial tail probability, and it isn't tiny -- it's around 6%, comfortably inside what noise alone produces regularly. Twenty trades is not a strategy track record, it's a coin-flip streak's worth of data; even a genuinely-skilled strategy with a true 55% win rate would land at 14/20-or-worse a large fraction of the time, and a genuinely useless one would land at 14/20 a non-trivial fraction of the time too. The honest answer at that sample size is "we cannot tell yet," not "yes" or "no."`,
    answer: `Treat it as a binomial test against a null of no edge: 14 of 20 has roughly a 6% chance of occurring under a fair coin, which is not strong evidence against the null at any conventional threshold -- and that's before even considering trade outcomes are rarely independent or identically distributed. The deeper mistake is the "law of small numbers": people intuitively expect a small sample to already look like the underlying probability, when in fact 20 observations carry enormous sampling noise. The honest response is that 20 trades cannot distinguish a real edge from luck; you need a much larger sample, or an out-of-sample period, before concluding either way.`,
    python: `from scipy.stats import binom

# null hypothesis: no edge, true win probability = 0.50
n, k, p = 20, 14, 0.50

# P(X >= 14) under Binomial(20, 0.5) -- the one-sided tail
p_value = 1 - binom.cdf(k - 1, n, p)
print(round(p_value, 3))   # ~0.058 -- not below the usual 0.05 bar

# compare: the SAME ~58% apparent win rate at a much larger sample size
n2, k2 = 200, 116   # 58% of 200
p_value2 = 1 - binom.cdf(k2 - 1, n2, p)
print(round(p_value2, 4))   # much smaller -- same apparent edge, now real evidence`,
    trap: `Treating "statistically significant" as a binary pass/fail based on eyeballing a decent-looking win rate, without ever computing what result the null hypothesis (no edge) would typically produce at this sample size. A 6% tail probability sounds close to significant, which is exactly the trap -- with only 20 trials, almost nothing clears a meaningful significance bar, and the correct answer is "insufficient data," not a verdict.`,
    followUp: `The researcher comes back with 200 trades and a 58% win rate. Walk through the same binomial-tail reasoning at that sample size -- does the conclusion change, and what does that tell you about how fast small-sample noise shrinks?`,
  },
  {
    id: "qr-stats-20260916-runs-test-streakiness",
    module: "stats",
    title: "The runs test: detecting non-random streakiness in trade outcomes",
    difficulty: "warmup",
    question: `A strategy has a 55% win rate over 200 trades, which looks solid on its own. But a teammate points out the wins and losses come in long unbroken streaks -- 15 wins in a row, then 12 losses in a row, and so on -- rather than being scattered through the sequence. Why does that pattern matter, and how would you test for it formally?`,
    thinking: `Win rate alone is a marginal statistic -- it counts outcomes but throws away their ORDER. Two sequences with identical win rates can look completely different: one where wins and losses interleave close to randomly, and one where they clump into long runs. A run is a maximal streak of the same outcome, and under the null hypothesis that outcomes are independent (each trade's result unrelated to the last), the total NUMBER of runs in a sequence of a given length and win/loss split has a known distribution -- there's a formula for its expected value and variance under independence. Far fewer runs than expected means outcomes are clumping (positive serial dependence: a win makes another win more likely, and vice versa) -- exactly the streak pattern described. That's actionable information a plain win rate hides completely: it suggests the strategy's "edge" might really be regime-dependent (it works in bursts when a certain market condition holds) rather than a steady, trade-independent edge, which changes how you'd size and risk-manage it.`,
    answer: `Win rate ignores sequence order entirely, so it can't distinguish independent wins/losses from ones that clump into long streaks -- and streaks suggest the outcomes aren't independent, which usually means a regime-dependent edge rather than a steady one. The Wald-Wolfowitz runs test formalizes this: under the null of independent outcomes, the expected number of runs and its variance have closed-form formulas given the counts of wins and losses, so you compute a z-statistic comparing the observed run count to that expectation. Significantly fewer runs than expected is evidence of positive serial dependence -- streakiness -- that a bare win rate completely misses.`,
    python: `import numpy as np
from scipy import stats

# simulate two sequences with the IDENTICAL 55% win rate but different clumping
np.random.seed(0)
independent_seq = np.random.choice([1, 0], size=200, p=[0.55, 0.45])   # true iid
streaky_seq = np.repeat(np.random.choice([1, 0], size=25, p=[0.55, 0.45]), 8)[:200]  # clumped

def runs_test(seq):
    n1 = int(seq.sum())          # count of wins
    n0 = len(seq) - n1           # count of losses
    runs = 1 + int(np.sum(seq[1:] != seq[:-1]))   # count sign changes + 1

    # under independence: closed-form mean and variance of the run count
    mean_runs = 2 * n1 * n0 / (n1 + n0) + 1
    var_runs = (2 * n1 * n0 * (2 * n1 * n0 - n1 - n0)) / (
        (n1 + n0) ** 2 * (n1 + n0 - 1)
    )
    z = (runs - mean_runs) / np.sqrt(var_runs)
    p_value = 2 * (1 - stats.norm.cdf(abs(z)))
    return runs, mean_runs, z, p_value

for name, seq in [("independent", independent_seq), ("streaky", streaky_seq)]:
    runs, expected, z, p = runs_test(seq)
    print(f"{name}: runs={runs}, expected={expected:.1f}, z={z:.2f}, p={p:.4f}")
# streaky sequence: far fewer runs than expected -> large negative z, tiny p-value`,
    trap: `Concluding "the strategy is fine" purely from a healthy-looking win rate without ever inspecting the sequence of outcomes. A win rate is silent on serial dependence, so a strategy that's really just riding one long favorable stretch (and could just as easily be riding one long UNFAVORABLE stretch next) can post identical summary stats to a genuinely steady edge.`,
    followUp: `The runs test flags significant streakiness. What are two structurally different explanations for it -- a real regime-dependent edge (the strategy only works when some observable condition holds) versus a purely mechanical artifact (e.g. overlapping holding periods creating autocorrelated P&L even though each entry decision was independent) -- and how would you tell them apart?`,
  },
  {
    id: "qr-stats-20260917-wild-bootstrap-heteroskedastic",
    module: "stats",
    title: "Wild bootstrap for a heteroskedastic cross-sectional regression",
    difficulty: "hard",
    question: `You run a cross-sectional regression of next-month return on a signal, across a few hundred stocks, and want a bootstrap confidence interval for the signal's coefficient. Small-cap stocks have visibly higher residual variance than large-caps in your residual plot. Why does a standard pairs (case) bootstrap actually handle this fine, but a plain i.i.d. residual bootstrap doesn't -- and what's the residual-based alternative that also handles it?`,
    thinking: `A plain residual bootstrap pools ALL residuals into one bag, resamples from that bag, and reattaches them to arbitrary fitted values, which implicitly assumes every observation's error variance is exchangeable. That's exactly false here: pooling and reattaching a small-cap's large residual onto a large-cap's fitted value fabricates a data point with the wrong error scale. Pairs (case) bootstrap sidesteps this entirely by resampling whole (X, y) ROWS with replacement -- a resampled small-cap always carries its OWN real residual along with its own regressor, so whatever heteroskedasticity existed in the original data is preserved automatically. If you want to stay in the residual-bootstrap framework anyway (useful when regressors have very few unique values, where resampling rows risks a degenerate design), the wild bootstrap fixes it directly: keep each residual attached to its own row, but multiply it by an independent random +/-1 draw per resample, preserving each observation's own error magnitude while still randomizing sign to build the sampling distribution.`,
    answer: `Pairs bootstrap resamples whole (X, y) rows together, so a small-cap's large residual always travels with its own small-cap regressor -- it never gets pooled and reattached to a large-cap's fitted value, so heteroskedasticity is preserved automatically. A plain i.i.d. residual bootstrap instead pools all residuals and reattaches them to arbitrary fitted values, implicitly assuming every observation's error variance is exchangeable, which fabricates data with the wrong error scale under heteroskedasticity. The wild bootstrap fixes the residual approach directly: keep each residual attached to its own row, but multiply it by an independent random +/-1 (Rademacher) draw per resample, preserving each observation's own error magnitude while still randomizing sign.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 300
market_cap_decile = rng.integers(1, 11, n)   # 1 = small, 10 = large
signal = rng.normal(0, 1, n)
# heteroskedastic noise: small-caps (low decile) have bigger residual variance
noise_scale = 0.05 * (11 - market_cap_decile)
resid_true = rng.normal(0, noise_scale)
next_month_ret = 0.02 * signal + resid_true

X = np.column_stack([np.ones(n), signal])
beta_hat, *_ = np.linalg.lstsq(X, next_month_ret, rcond=None)
fitted = X @ beta_hat
resid = next_month_ret - fitted

def wild_bootstrap_ci(n_boot: int = 2000) -> tuple[float, float]:
    boot_betas = np.empty(n_boot)
    for b in range(n_boot):
        # each residual keeps its OWN row's magnitude -- only the sign flips
        sign = rng.choice([-1.0, 1.0], size=n)
        y_boot = fitted + resid * sign
        beta_boot, *_ = np.linalg.lstsq(X, y_boot, rcond=None)
        boot_betas[b] = beta_boot[1]
    return float(np.percentile(boot_betas, 2.5)), float(np.percentile(boot_betas, 97.5))

print(wild_bootstrap_ci())`,
    trap: `Running a plain i.i.d. residual bootstrap and treating a visibly heteroskedastic residual plot as a minor cosmetic issue. It silently narrows the confidence interval for coefficients on regressors correlated with the variance driver (like a market-cap-correlated signal), making a genuinely uncertain estimate look more precise than it is.`,
    followUp: `You have very few unique values of a regressor, like a sector dummy with only 8 sectors. Why does that make pairs bootstrap risky too, and how does that push you back toward the wild bootstrap?`,
  },
  {
    id: "qr-stats-20260918-sharpe-standard-error-lo",
    module: "stats",
    title: "Standard error of the Sharpe ratio, and Lo's autocorrelation correction",
    difficulty: "hard",
    question: `You report an annualized Sharpe ratio of 1.2 on 3 years of daily returns and want a confidence interval around it, not just the point estimate. What is the standard error formula under i.i.d. returns, and why does it understate uncertainty for a strategy with autocorrelated returns, like one holding positions for several days?`,
    thinking: `Start from the textbook result: under i.i.d. returns, the standard error of the sample Sharpe ratio is approximately sqrt((1 + SR^2/2) / n), where n is the number of return observations and SR is expressed at that same frequency. Note the asymmetry buried in that formula: precision improves with sqrt(n), so three years of DAILY data (~750 points) gives a much tighter interval than three years of MONTHLY data (36 points) for the same underlying Sharpe -- more frequent sampling looks like more information. But that i.i.d. assumption is exactly what a strategy with return autocorrelation violates: if your positions persist for several days, consecutive daily returns aren't independent draws, they're correlated observations of a slower-moving process, so your ~750 daily points contain meaningfully fewer than 750 independent pieces of information. Lo's correction scales the i.i.d. standard error by a factor built from the return series's own autocorrelations, inflating it for positive autocorrelation -- exactly the case for a slow-turnover strategy -- which is precisely when the naive formula is most misleadingly tight.`,
    answer: `Under i.i.d. returns, SE(SR) is approximately sqrt((1 + SR^2/2) / n) with n the number of return observations at the return frequency. That understates the true uncertainty whenever returns are autocorrelated, which happens naturally for a strategy holding positions across multiple days -- consecutive returns aren't independent, so the effective sample size is smaller than n. Lo's correction inflates the standard error using the return series's own autocorrelation structure; skipping it for a slow-turnover strategy reports a confidence interval that looks tighter than the data actually support.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
rets = pd.Series(rng.normal(0.0004, 0.01, 756))   # illustrative daily returns
n = len(rets)
sr_daily = rets.mean() / rets.std()

# naive i.i.d. standard error, at the DAILY frequency, then annualize
se_daily_naive = np.sqrt((1 + sr_daily**2 / 2) / n)
se_annual_naive = se_daily_naive * np.sqrt(252)

# Lo's correction: inflate using the return series's own autocorrelations.
# positive serial correlation (typical for a multi-day-hold strategy) makes
# this factor > 1, widening the interval versus the naive i.i.d. estimate
acf = [rets.autocorr(lag=k) for k in range(1, 6)]
correction = 1 + 2 * sum((1 - k / n) * rho for k, rho in enumerate(acf, start=1))
se_annual_lo = se_annual_naive * np.sqrt(max(correction, 1.0))

print(round(se_annual_naive, 4), round(se_annual_lo, 4))`,
    trap: `Reporting a Sharpe confidence interval built from the i.i.d. formula for a strategy you know holds positions for days or weeks. The interval looks reassuringly tight, but the underlying assumption -- that each daily return is an independent piece of evidence -- is false by construction for anything but a pure daily-turnover strategy, and the true uncertainty is wider than reported.`,
    followUp: `Two strategies have the identical point-estimate Sharpe of 1.2 over the same three years, but one turns over daily and the other holds positions for a month. Whose Sharpe estimate do you trust more, and can you say that from the Sharpe ratio alone without looking at turnover?`,
  },
  {
    id: "qr-stats-20260919-window-search-overfit",
    module: "stats",
    title: "Multiple testing over backtest date ranges, not just signals",
    difficulty: "hard",
    question: `A researcher reports a fantastic backtest but mentions in passing that they "tried a few different start and end dates before settling on 2015-2023 because it looked cleanest." Why is that sentence more concerning than a mediocre single-window Sharpe ratio, and how do you think about correcting for it?`,
    thinking: `Recognize this as the multiple-testing problem wearing a different costume -- it's not about testing many signals, it's about testing many WINDOWS of the same signal, and the researcher already told you the selection was outcome-dependent ("looked cleanest" means the result was seen before the window was picked). Every candidate start/end date pair is effectively another trial, and picking the best-looking one after the fact inflates the apparent Sharpe exactly the way trying 100 random signals and reporting only the best one does -- except here there's no clean count of how many windows were tried the way there might be a clean count of signals, which makes a Bonferroni-style correction hard to apply mechanically. The practical response is less about a formula and more about discipline: distrust any backtest whose date range was chosen after seeing performance, re-run the identical strategy on windows the researcher did NOT choose (periods before and after the reported window, other market regimes), and treat "looks cleanest" as a direct admission that the reported number is upward biased by an unknown, unquantifiable amount.`,
    answer: `This is multiple-testing bias applied to date ranges instead of signals: trying several windows and keeping the best-looking one inflates the reported Sharpe the same way trying many signals and reporting only the winner does, except the "number of trials" here is informal and can't be cleanly Bonferroni-corrected. The fix is procedural, not statistical: insist the window be chosen before seeing performance, or fixed by an external rule like using all available history, and independently re-test on periods the researcher did not get to pick, including ones before and after the reported window.`,
    trap: `Accepting the number because "2015-2023 is a long enough window to be statistically meaningful." Window LENGTH being reasonable says nothing about whether the window's ENDPOINTS were chosen with knowledge of the results -- a long, honestly-chosen window and a long, cherry-picked window look identical from the reported Sharpe alone.`,
    followUp: `The researcher can't remember exactly which alternative windows they tried, only that "a few." How would you design a policy for future research so this kind of untracked window search can't happen again, even innocently?`,
  },
  {
    id: "qr-stats-20260920-fama-macbeth",
    module: "stats",
    title: "Fama-MacBeth two-step regression for cross-sectional risk premia",
    difficulty: "hard",
    question: `You want to estimate the average risk premium (expected return per unit of exposure) for a factor across your universe, using T months of cross-sectional data. Why not just pool all (ticker, month) observations into one big panel regression of return on factor exposure? What does the Fama-MacBeth procedure do instead, and why?`,
    thinking: `The pooled-panel instinct treats every (ticker, month) pair as one independent observation, but returns within the same month are cross-sectionally correlated -- a market-wide shock moves everyone together, so pooling massively overstates your effective sample size and understates standard errors, similar to the overlapping-returns problem but across names instead of across time. Fama-MacBeth splits the estimation into two honest stages: run T separate cross-sectional regressions, one per month, of that month's returns on that month's factor exposures, giving you a time series of T monthly slope estimates, where T (the number of independent time periods) is the real sample size for inference. The risk premium is then just the average of those T slopes, and its standard error comes from the standard deviation of that time series divided by the square root of T -- inference over independent months, not over correlated cross-sections, is what makes the standard errors honest.`,
    answer: `Pooling (ticker, month) observations treats cross-sectionally correlated same-month returns as independent, badly overstating the effective sample size. Fama-MacBeth instead runs one cross-sectional regression per month, producing a time series of T monthly slope estimates; the risk premium is the average of those slopes, and its standard error is the time-series standard deviation of the slopes divided by the square root of T -- inference over T independent months, the real, honest sample size.`,
    python: `import pandas as pd
import numpy as np

panel = panel.dropna(subset=["ret", "exposure"])

def month_slope(g: pd.DataFrame) -> float:
    # one cross-sectional regression per month: return on factor exposure
    x = g["exposure"].to_numpy()
    y = g["ret"].to_numpy()
    x_c = x - x.mean()
    return float((x_c @ (y - y.mean())) / (x_c @ x_c))   # OLS slope, demeaned form

monthly_slopes = panel.groupby("month").apply(month_slope)   # a time series of T slopes

# risk premium = mean of the monthly slopes; SE from their own dispersion,
# not from the pooled panel -- this is the whole point of the procedure
premium = monthly_slopes.mean()
se = monthly_slopes.std(ddof=1) / np.sqrt(len(monthly_slopes))
t_stat = premium / se
print(round(premium, 5), round(se, 5), round(t_stat, 2))`,
    trap: `Reporting a t-stat from a single pooled panel regression with thousands of (ticker, month) rows. The huge N makes the t-stat look enormous, but most of that N is fake independence -- the true sample size for this question is the number of months, often under 300, and the honest Fama-MacBeth t-stat is routinely a fraction of the pooled one.`,
    followUp: `The monthly slopes themselves show strong autocorrelation -- a good month tends to be followed by another good month. What does that do to the simple standard-error formula above, and what correction would you reach for?`,
  },
  {
    id: "qr-stats-20260921-minimum-backtest-length",
    module: "stats",
    title: "Minimum Backtest Length: is 3 years even enough data to trust a Sharpe found via search",
    difficulty: "hard",
    question: `A colleague backtested 200 variations of a signal (different lookback windows, different neutralization schemes) and is excited about the one with a Sharpe of 1.8 over 3 years of daily data. Before even looking at the Deflated Sharpe Ratio math, is 3 years of data even long enough to trust ANY Sharpe estimate found this way, regardless of how many trials you correct for?`,
    thinking: `This is a distinct question from multiple-testing correction -- even a single, honestly-reported Sharpe estimate has a standard error that shrinks slowly (roughly as 1 over the square root of T), so there's a minimum amount of data below which you simply can't distinguish a Sharpe of 1.8 from a much lower true Sharpe with any statistical confidence, no matter how you correct for how many strategies were tried. Bailey and de Prado's Minimum Backtest Length result formalizes this: given N trials searched and a target false-discovery risk, there's a minimum number of OBSERVATIONS needed before the best-of-N Sharpe found is likely to reflect a real edge rather than the best draw from noise -- and it scales with log(N), so searching 200 variations instead of 20 doesn't require 10x the data, but it does push the minimum up meaningfully. The practical habit: before trusting any backtested Sharpe from a search, check both how many trials happened AND how much data was available, since either one alone being small doesn't save you if the other is also small.`,
    answer: `Multiple-testing correction and having ENOUGH data are two separate requirements -- even a single honest Sharpe estimate needs a minimum sample length before its standard error is small enough to trust, and that minimum grows with the number of trials searched (roughly with log(N), per Bailey and de Prado's Minimum Backtest Length). Three years of daily data searched over 200 variations is very plausibly below that minimum -- check the required length before trusting a Deflated Sharpe correction on top of it.`,
    python: `import numpy as np
from scipy.stats import norm

def minimum_backtest_length(n_trials: int, target_sharpe: float) -> float:
    # Bailey & de Prado approximation: minimum number of (daily) observations
    # needed so the BEST of n_trials Sharpe draws is unlikely to be pure noise --
    # uses the classic extreme-value approximation for E[max of n std normals]
    euler_gamma = 0.5772
    expected_max_z = (
        (1 - euler_gamma) * norm.ppf(1 - 1.0 / n_trials)
        + euler_gamma * norm.ppf(1 - 1.0 / (n_trials * np.e))
    )
    min_years = (expected_max_z / target_sharpe) ** 2
    return min_years * 252   # trading days

days_needed = minimum_backtest_length(n_trials=200, target_sharpe=1.8)
print("minimum days needed:", round(days_needed), "(~", round(days_needed / 252, 1), "years)")
print("days actually used: 756 (3 years)")`,
    trap: `Assuming that once you apply the Deflated Sharpe Ratio's trial-count correction, sample length stops mattering. The DSR correction and the minimum-length requirement address different failure modes -- correcting for 200 trials on data that's fundamentally too short to estimate any Sharpe precisely still leaves you with an unreliable number, just a more honestly-labeled unreliable number.`,
    followUp: `The formula assumes each of the 200 trials is an independent draw. In practice, many of those 200 lookback-window variations are highly correlated with each other -- a 20-day and 21-day window produce nearly the same backtest. Does that make the effective minimum length larger or smaller than the naive n_trials=200 calculation suggests?`,
  },
  {
    id: "qr-stats-20260923-purged-embargo-cross-validation",
    module: "stats",
    title: "Purging and embargo in time-series cross-validation, not just walk-forward ordering",
    difficulty: "hard",
    question: `You switch from a single train/test split to k-fold cross-validation to get more stable performance estimates for a return-predicting model, keeping folds in chronological blocks so you're never training on data from after the test block. Your cross-validated Sharpe still looks too good relative to live performance. What's still leaking, and what do "purging" and "embargo" fix?`,
    thinking: `Chronological fold ordering only prevents training on data that comes AFTER the test block in calendar time -- it does nothing about a much sneakier overlap: your label for a row at time t often depends on a FUTURE price (a 5-day forward return, say), so any training row whose label window OVERLAPS the test block's time range effectively contains information about test-period prices, even though the row's own timestamp sits safely in the "past" fold. Purging removes training rows whose label horizon overlaps the test window at all, closing that direct leak. Embargo goes further: even AFTER purging, a training sample sitting immediately before the test block can still be informative about it because of serial correlation in returns and slowly-decaying features -- so embargo removes an additional buffer of rows right before (and often after) each test block, not because their labels literally overlap, but because their features are still highly correlated with what the test block will see.`,
    answer: `Chronological folds stop you training on data from the future relative to a test block, but if labels are built from a forward-looking horizon (e.g. a 5-day return), any training row whose label window overlaps the test period still leaks test-period information despite having an earlier timestamp. Purging drops those overlapping-label training rows; embargo additionally removes a buffer of rows immediately adjacent to each test block to account for serial correlation in features and returns that persists even after the direct label overlap is gone.`,
    python: `import pandas as pd
import numpy as np

n = 20
dates = pd.date_range("2026-01-01", periods=n, freq="D")
label_horizon = 5   # each label is a forward 5-day return

test_start, test_end = 10, 14   # test block: indices 10..14 inclusive

# PURGE: drop any training row whose label window [i, i+horizon] overlaps the test block
train_idx = [i for i in range(n) if not (test_start <= i <= test_end)]
purged_idx = [i for i in train_idx if not (i + label_horizon >= test_start and i <= test_end)]

# EMBARGO: additionally drop a buffer of rows right before the test block
embargo = 3
embargoed_idx = [i for i in purged_idx if not (test_start - embargo <= i < test_start)]

print("naive train size:", len(train_idx))
print("after purge:", len(purged_idx))
print("after purge + embargo:", len(embargoed_idx))`,
    trap: `Believing "my folds are in chronological order, so there's no leakage" is sufficient. Ordering fixes calendar-direction leakage but says nothing about label-horizon overlap, which is exactly the leak that inflates cross-validated performance while looking, on the surface, like a careful walk-forward setup.`,
    followUp: `With purging and embargo both applied aggressively, you're left with noticeably less usable training data per fold. Is there a principled way to size the embargo window rather than picking a round number, tied to how quickly the feature's own autocorrelation decays?`,
  },
  {
    id: "qr-stats-20260924-effective-independent-bets-breadth",
    module: "stats",
    title: "Effective number of independent bets: correcting breadth in the Fundamental Law",
    difficulty: "hard",
    question: `You're told the Fundamental Law of Active Management says IR ~ IC * sqrt(breadth), and your universe has 500 names, so you plug in breadth=500. Your realized IR is far below what that predicts even though your measured IC matches your estimate. What's the likely error in that breadth number, and how do you fix it?`,
    thinking: `The law's derivation assumes each of the "breadth" bets is an independent source of information -- but 500 stocks in one universe aren't 500 independent bets, they share sector exposure, market beta, and correlated fundamentals, so your signal's forecasts on different names are themselves correlated even if your feature construction never explicitly encodes that. Plugging in the raw stock count overstates breadth and therefore overstates the IR the law predicts. The standard fix estimates an effective breadth that accounts for average pairwise correlation rho-bar among the bets: N_eff = N / (1 + (N-1)*rho_bar). At rho_bar=0 this collapses back to N, meaning truly independent bets; as rho_bar rises toward 1, N_eff collapses toward 1, meaning highly correlated bets contribute almost no extra breadth no matter how many names you add. It's the same diversification insight as portfolio construction, applied to signal breadth instead of position count.`,
    answer: `Raw stock count overstates breadth because it assumes independent bets, and 500 names sharing sector and market exposure are not independent. Use effective breadth N_eff = N / (1 + (N-1)*rho_bar), where rho_bar is the average pairwise correlation among the bets -- it collapses toward the raw count only as correlation goes to zero, and toward a small number as correlation rises, which is usually why realized IR undershoots the naive sqrt(N) prediction.`,
    python: `import numpy as np

N = 500
ic = 0.03

# naive (and wrong) breadth: treats every name as an independent bet
ir_naive = ic * np.sqrt(N)

# effective breadth accounts for average pairwise correlation among
# bets -- e.g. sector/beta co-movement in the underlying forecasts
rho_bar = 0.15   # estimated from realized cross-sectional forecast correlation
n_eff = N / (1 + (N - 1) * rho_bar)
ir_effective = ic * np.sqrt(n_eff)

print("naive breadth:", N, "IR:", round(ir_naive, 3))
print("effective breadth:", round(n_eff, 1), "IR:", round(ir_effective, 3))
# n_eff collapses toward roughly 1/rho_bar once N is large -- adding
# more correlated names past that point buys almost no extra IR`,
    trap: `Treating IR ~ IC*sqrt(breadth) as validated once IC checks out, without separately checking whether the implied breadth is remotely plausible for your universe. A 500-name universe with typical equity correlations often has effective breadth closer to 20-50, not 500 -- a gap that fully explains an IR shortfall that looks mysterious if you only check IC.`,
    followUp: `How would you actually estimate rho_bar for a live signal without waiting years for enough independent regime observations -- from the covariance of your feature's cross-sectional exposures, or from the realized covariance of the resulting per-name forecast errors?`,
  },
  {
    id: "qr-stats-20260925-fisher-combined-pvalues",
    module: "stats",
    title: "Fisher's method: combining p-values from a signal's related sub-tests",
    difficulty: "core",
    question: `Your value signal has three components -- earnings yield, book-to-price, and sales-to-price -- and you've tested each one's IC for significance separately, getting p-values of 0.08, 0.12, and 0.09. None clears the conventional 0.05 bar alone. A colleague says "combine them with Fisher's method to get one significant p-value for the whole value family." What does Fisher's method actually compute, and why is applying it here dangerous?`,
    thinking: `Pin down what Fisher's method assumes before trusting its output: it combines p-values from INDEPENDENT tests into a single chi-squared statistic, minus 2 times the sum of the log p-values, distributed chi-squared with 2k degrees of freedom under the joint null that every one of the k tests is simultaneously a true null. It is built for genuinely separate pieces of evidence pointing the same direction -- combining results from unrelated studies is the textbook use case. Now check whether that assumption holds here: earnings yield, book-to-price, and sales-to-price are all flavors of the same underlying cheapness effect, routinely correlated 0.5 to 0.8-plus cross-sectionally, so they are much closer to one test measured three noisy ways than to three independent confirmations. Feeding correlated p-values into a method that assumes independence systematically overstates the combined significance, because it counts correlated echoes of one weak signal as if they were three separate pieces of evidence. The three near-miss p-values likely mean "one weak value effect, measured three correlated ways," not "three independent confirmations."`,
    answer: `Fisher's method combines p-values from INDEPENDENT tests into one chi-squared statistic testing the joint null that all are simultaneously true nulls -- valid evidence-combination when the tests are genuinely separate. Earnings yield, book-to-price, and sales-to-price are correlated proxies for one underlying cheapness effect, not independent tests, so feeding their p-values into Fisher's method overstates significance: it treats three correlated echoes of one weak signal as three independent confirmations. Better: build one composite z-score from the three components and test THAT once, or explicitly discount for the effective number of independent tests implied by their correlation.`,
    python: `import numpy as np
from scipy import stats

pvals = np.array([0.08, 0.12, 0.09])

# Fisher's combined statistic -- valid ONLY under independence
fisher_stat = -2.0 * np.sum(np.log(pvals))
fisher_p = 1.0 - stats.chi2.cdf(fisher_stat, df=2 * len(pvals))
print(round(fisher_stat, 3), round(fisher_p, 4))
# looks tantalizingly significant -- but the independence assumption is false here

# demonstrate WHY: simulate three t-stats from one shared latent factor
# (their common "true cheapness" signal) plus idiosyncratic noise, at rho=0.7
rng = np.random.default_rng(0)
n_sims, k = 20000, 3
rho = 0.7
shared = rng.standard_normal(n_sims)
idio = rng.standard_normal((n_sims, k))
correlated_z = np.sqrt(rho) * shared[:, None] + np.sqrt(1 - rho) * idio

# under the TRUE null (no real value effect at all), how often does Fisher's
# method falsely reject at the 5% level when the underlying tests are this correlated?
correlated_p = 2 * (1 - stats.norm.cdf(np.abs(correlated_z)))
fisher_stats = -2.0 * np.log(correlated_p).sum(axis=1)
false_reject_rate = (1 - stats.chi2.cdf(fisher_stats, df=2 * k) < 0.05).mean()
print(round(false_reject_rate, 3))
# well above the nominal 5% -- Fisher's method is over-confident under correlation`,
    trap: `Running Fisher's method across many LOOKBACK WINDOWS of the same single signal (a 5-day, a 10-day, and a 20-day version of one momentum feature) and calling that "three independent confirmations" too. Same disease in a different disguise: any family of near-duplicate tests derived from one underlying signal violates the independence assumption the method requires, whether the duplication comes from correlated sub-components or overlapping windows.`,
    followUp: `If the true pairwise correlation between the three value sub-signals is about 0.7, roughly how many "effective independent tests" are you actually running, and how would that change the significance bar each individual p-value needs to clear?`,
  },
  {
    id: "qr-stats-20260926-pbo",
    module: "stats",
    title: "Probability of Backtest Overfitting (PBO)",
    difficulty: "hard",
    question: `You searched over 200 parameter combinations for a strategy and are about to ship the one with the best in-sample Sharpe. Your manager asks: how do you actually know that specific configuration will still be the best one out-of-sample, rather than just the luckiest of the 200? What is the Probability of Backtest Overfitting, and how would you estimate it?`,
    thinking: `Notice this is a different question from the multiple-testing corrections you'd reach for first. Bonferroni or Benjamini-Hochberg attack the significance of a single test statistic across many candidates -- they ask "is this one number surprising given how many chances it had to look good." PBO asks something more direct and more relevant to what you're actually about to do: does the SPECIFIC configuration your selection procedure crowned as the in-sample winner tend to keep winning out-of-sample, or does it tend to fall to the bottom half once you check. The standard estimator, combinatorially symmetric cross-validation, makes this concrete: split the full track record of all 200 configurations into some number of contiguous time blocks, enumerate every way of partitioning those blocks into one half in-sample and its complementary half out-of-sample, and for each such partition find whichever configuration ranks best in-sample, then check where that SAME configuration lands in the out-of-sample ranking. PBO is simply the fraction of all those partitions where the in-sample winner ends up below the out-of-sample median. A PBO near 50 percent means your selection procedure is barely better than picking a random configuration from the 200; a PBO near 0 means the in-sample ranking genuinely carries information about future performance.`,
    answer: `PBO is the probability that whatever configuration your search procedure selects as best in-sample turns out to rank below the median out-of-sample. Estimate it with combinatorially symmetric cross-validation: repeatedly split the full history into every possible complementary pair of in-sample and out-of-sample halves, find the in-sample winner each time, and measure how often it lands out-of-sample below the median of all candidates. A PBO near 50 percent says your search procedure is essentially selecting noise, not skill; a PBO near 0 says the in-sample ranking is trustworthy.`,
    trap: `Pointing to one good out-of-sample Sharpe on a single holdout period as proof the selected strategy isn't overfit. A single train/test split can look fine purely by chance even when a systematic PBO estimate across many different in/out partitions of the same history reveals the underlying selection procedure is unreliable most of the time -- one lucky split is not evidence about the procedure, only about that one split.`,
    followUp: `How does PBO relate to the Deflated Sharpe Ratio? (Both come from the same overfitting-aware lineage: DSR adjusts the statistical significance of one specific Sharpe number for how many trials produced it, while PBO instead measures whether the SELECTION PROCEDURE itself -- picking the in-sample best -- is reliable at all; a strategy can have a high DSR and still come from a search with a high PBO if you got unusually lucky on this particular winner.)`,
  },
  {
    id: "qr-stats-20260927-decile-monotonicity-test",
    module: "stats",
    title: "Is the decile spread real, or just top-bucket luck? Testing for monotonicity",
    difficulty: "hard",
    question: `You sort stocks into deciles by a signal each month and the top-minus-bottom decile spread has a healthy t-stat. But when you plot the average return of each of the 10 buckets, buckets 2 through 8 look like a flat, noisy line -- only decile 10 stands out. Is this signal doing what you think it's doing, and how would you formally test whether the decile returns are actually monotonic in the signal, not just top-bucket noise?`,
    thinking: `Separate two different claims the top-minus-bottom spread can be hiding: "the signal ranks stocks well across its whole range" versus "one extreme bucket happens to contain something else going on -- a crowded factor, a data artifact, a handful of high-beta names." A genuinely well-behaved ranking signal should produce returns that roughly increase (or decrease) bucket by bucket, because the whole premise of using continuous ranks is that MORE of the signal means MORE expected return, not just that the very top decile is special. The formal move is a monotonic relationship test: regress the ten bucket-mean returns on their bucket rank (1 through 10) and test whether the slope is both significant and whether the pattern deviates from monotonic more than sampling noise would explain -- the Patton-Timmermann test does exactly this by checking the sign pattern of consecutive bucket-return differences under a null of no relationship. A cheaper diagnostic first: compute Spearman correlation between bucket index and bucket mean return across just the ten points, and separately check whether the spread survives when you exclude the extreme decile (regress or spread deciles 2-9 only) -- if that spread collapses to noise, your "signal" is really "a flag for the top or bottom bucket," a much narrower and more fragile claim than a smoothly monotonic ranking signal.`,
    answer: `Top-minus-bottom significance alone doesn't prove the signal ranks well throughout its range -- it's consistent with one extreme bucket driving everything while the middle is flat noise. Test monotonicity directly: regress the decile means on decile rank and check the slope's significance, or use a dedicated test like Patton-Timmermann that examines whether the sign pattern of consecutive bucket-to-bucket return differences is more consistent than chance. As a cheap first pass, recompute the spread excluding the extreme decile (e.g. decile 9 minus decile 2) -- if that collapses toward zero, you have a top-bucket effect, not a genuinely monotonic ranking signal, and that materially changes how you'd size and trust it.`,
    python: `import numpy as np
import pandas as pd
from scipy import stats

# decile_means: Series indexed 1..10, average forward return per
# signal-sorted decile, already averaged across all rebalance dates.

ranks = np.arange(1, 11)

# Cheap first pass: correlation between bucket rank and bucket
# mean return across just these 10 points.
rank_corr, _ = stats.spearmanr(ranks, decile_means.values)

# Regression-based monotonicity check: is the slope of mean
# return on decile rank significant, controlling for how noisy
# each bucket mean itself is (weight by inverse variance if you
# have per-bucket standard errors; unweighted OLS as the simple
# version here).
slope, intercept, r, p, se = stats.linregress(ranks, decile_means.values)
print(round(slope, 5), round(p, 4))

# Does the spread survive dropping the extreme decile?
full_spread = decile_means[10] - decile_means[1]
trimmed_spread = decile_means[9] - decile_means[2]
# trimmed_spread collapsing toward zero relative to full_spread
# is the signature of a top/bottom-bucket-only effect rather than
# a genuinely monotonic ranking relationship across the range.

# Patton-Timmermann-style sign check: count how many of the 9
# consecutive bucket-to-bucket differences are positive (assuming
# the signal is supposed to rank in ascending order of return).
diffs = decile_means.diff().dropna()
n_up = (diffs > 0).sum()
# under a null of no relationship, n_up is Binomial(9, 0.5) --
# compare against that to see if 8 or 9 monotonic steps out of 9
# is actually surprising, versus just 6 or 7 which is not.
p_sign = 1 - stats.binom.cdf(n_up - 1, n=len(diffs), p=0.5)`,
    trap: `Concluding the signal is "fine" because the top-minus-bottom t-stat is high, without ever plotting or testing the middle buckets. A signal that is really just a binary top-decile flag still shows a significant top-minus-bottom spread, but sizing it as if it ranks the FULL population smoothly (equal-weighting across all ten legs of a long-short book, say) puts capital into the noisy middle buckets expecting a gradient of returns that was never actually there.`,
    followUp: `The monotonicity test comes back weak, but the top-minus-bottom spread is still strong and stable across years. What does that combination suggest about how you should actually construct the portfolio from this signal? (Trade it as a threshold/flag strategy -- long the top bucket, short the bottom, skip the middle entirely -- rather than a rank-weighted long-short book across the full population, since the middle carries no demonstrated ranking information to size against.)`,
  },
  {
    id: "qr-stats-20260928-heteroskedasticity-robust-se",
    module: "stats",
    title: "Heteroskedasticity-robust standard errors for a cross-sectional regression",
    difficulty: "core",
    question: `You regress next-month return on your value and momentum signals cross-sectionally, once per month, using ordinary least squares, and read off the t-stats from statsmodels' default output. A colleague points out that small, illiquid stocks have much noisier returns than large caps -- the regression residuals are clearly heteroskedastic, fanning out with size. Does that bias your coefficient estimates? Does it bias your t-stats? What do you do about it?`,
    thinking: `Separate two different things OLS gives you: the coefficients themselves, and the standard errors used to judge whether they're distinguishable from zero. Heteroskedasticity -- residual variance that changes across observations -- does NOT bias the coefficient point estimates; OLS stays unbiased there. What it breaks is the standard errors: the classical OLS formula assumes constant residual variance, and once that's violated, the formula is simply the wrong formula, so the t-stats and p-values it produces are wrong -- typically overstated significance when the noisiest observations (small illiquid names, numerous in this universe) dominate the residual variance. The fix changes only how standard errors are computed, not the model: heteroskedasticity-robust ("White"/HC) standard errors use a variance formula that doesn't assume constant residual variance, leaving the coefficients themselves untouched.`,
    answer: `Heteroskedasticity doesn't bias the coefficient estimates -- OLS point estimates stay unbiased. It does invalidate the classical standard-error formula, which assumes constant residual variance, so the t-stats and significance read off default OLS output can be wrong, usually overstated when noisy small-caps dominate the residual variance. Fix: recompute standard errors with a heteroskedasticity-robust ("White"/HC) estimator -- same coefficients, corrected inference -- rather than changing the regression itself.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 500
size_decile = rng.integers(1, 11, n)      # 1 = smallest, 10 = largest
value = rng.normal(size=n)
momentum = rng.normal(size=n)

# residual noise SCALES with how small/illiquid the name is --
# classic heteroskedasticity, not a constant-variance error term
noise = rng.normal(scale=(11 - size_decile) * 0.01, size=n)
fwd_ret = 0.01 * value + 0.005 * momentum + noise

X = sm.add_constant(pd.DataFrame({"value": value, "momentum": momentum}))
model = sm.OLS(fwd_ret, X).fit()                  # classical (non-robust) SEs
robust = sm.OLS(fwd_ret, X).fit(cov_type="HC1")   # White/HC-robust SEs

# same coefficients either way -- OLS point estimates are unaffected
assert np.allclose(model.params, robust.params)

# but standard errors (and therefore t-stats) usually DIFFER, often
# meaningfully, once small/illiquid names' noisier residuals are respected
print(model.bse)     # classical
print(robust.bse)    # HC1 -- what you should actually report`,
    trap: `Reporting the default (non-robust) t-stats from statsmodels without checking the cov_type. It's an easy line to skip because nothing errors -- the regression runs fine either way, and the inflated significance quietly survives into a signal-selection decision.`,
    followUp: `Your panel isn't just cross-sectional once -- it's stacked across 60 months with the same stocks repeating. What additional correlation structure does HC-robust alone still miss, and what estimator (hint: clustered, or Fama-MacBeth) handles it?`,
  },
  {
    id: "qr-stats-20260929-simpsons-paradox",
    module: "stats",
    title: "Simpson's paradox: an aggregate correlation that reverses sign once you split by subgroup",
    difficulty: "hard",
    question: `Pooling all sectors together, your value factor shows a positive correlation with forward returns. But when you compute the correlation separately within each sector, it's negative in every single sector. Both numbers came from the same data and the same computation, just aggregated differently. Which one do you trust, and what caused the flip?`,
    thinking: `This is Simpson's paradox: a trend that holds in every subgroup can reverse when the subgroups are pooled, if the grouping variable (sector here) is correlated with both the signal and the outcome. Concretely, if expensive sectors (high average value-factor level) also happen to have had strong returns for reasons unrelated to the value factor itself (a sector rotation, say), the between-sector variation dominates the pooled correlation and swamps the within-sector relationship, which is the one you actually care about for a factor that's supposed to work cross-sectionally within a date. The fix is architectural, not statistical: compute the factor's predictive relationship the way you'd trade it -- cross-sectionally, within sector and within date -- rather than pooling across sectors and dates where a confound can dominate. Trust the within-sector number; the pooled number is answering a different, less useful question dressed up as "does the factor work."`,
    answer: `Trust the within-sector correlation. Simpson's paradox occurs when a grouping variable is correlated with both the signal and the outcome, so the pooled correlation reflects between-group variation (sector membership predicting returns for reasons unrelated to the factor) rather than the within-group relationship the factor is actually supposed to capture. Since you'd trade this factor cross-sectionally within sector and date anyway, that's also the statistically correct number to look at.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
n_per_sector = 500

sectors = []
for sector, level, sector_return in [("tech", 2.0, 0.08), ("energy", -1.0, -0.02)]:
    # WITHIN each sector, higher value factor -> lower forward return
    factor = rng.normal(loc=level, scale=1.0, size=n_per_sector)
    fwd_ret = sector_return - 0.5 * factor + rng.normal(scale=1.0, size=n_per_sector)
    sectors.append(pd.DataFrame({"sector": sector, "factor": factor, "fwd_ret": fwd_ret}))

df = pd.concat(sectors, ignore_index=True)

pooled_corr = df["factor"].corr(df["fwd_ret"])
# positive: tech has BOTH a higher factor level and higher returns,
# so the between-sector gap dominates and flips the sign

within_sector_corr = df.groupby("sector").apply(
    lambda g: g["factor"].corr(g["fwd_ret"]), include_groups=False
)
# negative in every sector -- the real, tradeable relationship`,
    trap: `Reporting the pooled cross-sector correlation as "the factor works" when the sign only holds because of which sectors happen to have both high factor levels and high returns -- a confound, not the factor's actual predictive relationship.`,
    followUp: `Your universe is 100% tech and energy today, but next year you rebalance into a differently-sector-weighted universe. Does the within-sector correlation you measured still tell you what the pooled backtest return will look like? (Not directly -- the pooled outcome also depends on the future between-sector weighting, so you'd want to combine the within-sector relationship with an explicit sector-neutral portfolio construction, not just report the within-sector correlation alone.)`,
  },
  {
    id: "qr-stats-20260930-r-squared-vs-ic",
    module: "stats",
    title: "Why a return-forecasting regression with R-squared of 0.001 can still be a valuable signal",
    difficulty: "warmup",
    question: `You regress next-day return on a new signal and get an R-squared of 0.001 -- the signal explains one-tenth of one percent of return variance. A junior researcher wants to scrap it as useless. Is R-squared the right metric to judge a return-forecasting signal by, and what should you look at instead?`,
    thinking: `Daily returns are almost entirely noise -- idiosyncratic news, order flow, market-wide moves unrelated to your signal -- so even a signal with real, tradeable, statistically significant predictive power will only ever explain a tiny sliver of total return variance; R-squared answers "how much of the variance did you explain," and the honest answer for any real alpha signal at daily frequency is "almost none," by the nature of what returns are made of, not because the signal is weak. What actually matters for tradeability is whether the SIGN of the prediction is reliably right more often than chance, scaled appropriately, and whether that edge survives costs and compounds into a real Sharpe ratio over many bets -- that's a question about the information coefficient (correlation between signal and forward return) and its statistical significance given the number of independent observations, not about how much of return variance gets explained. A stable 0.02 IC applied across thousands of names and days can support a very good Sharpe ratio while explaining essentially none of any single day's return variance.`,
    answer: `R-squared measures how much of total return variance a signal explains, and daily returns are dominated by noise unrelated to any single signal, so even a genuinely valuable, tradeable signal will show a tiny R-squared almost by construction -- 0.001 is not evidence the signal is useless. Judge predictive value instead by the information coefficient (correlation between signal and forward return) and its statistical significance given the number of independent bets, then translate that into expected performance via the Fundamental Law (IR is roughly IC times the square root of breadth) rather than by how much variance got explained.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 5000

# a genuinely useful signal: modest but real correlation with fwd return
signal = rng.normal(size=n)
fwd_ret = 0.02 * signal + rng.normal(scale=1.0, size=n)  # IC ~ 0.02 by construction

ic = np.corrcoef(signal, fwd_ret)[0, 1]
r_squared = ic ** 2   # for a simple univariate regression, R^2 == IC^2

print(round(ic, 4), round(r_squared, 6))
# ic ~ 0.02, r_squared ~ 0.0004 -- tiny variance explained, same signal

# what actually matters: is the IC stable and significant given breadth?
# rough t-stat for an IC under a large-sample normal approximation
t_stat = ic * np.sqrt(n - 2) / np.sqrt(1 - ic ** 2)
print(round(t_stat, 2))
# a highly significant t-stat on a 0.02 IC despite a near-zero R^2 --
# R^2 and "is this signal tradeable" are answering different questions`,
    trap: `Screening candidate signals by a minimum R-squared threshold. That filter systematically rejects exactly the kind of small, real, high-breadth edges that quant strategies are built on, while doing nothing to catch a genuinely overfit signal that happens to show a higher R^2 on a small in-sample window.`,
    followUp: `Two signals have the identical IC of 0.02, but one is computed daily across 3000 names and the other monthly across 50 names. Which one supports a better Sharpe ratio, and why? (The daily, wider-breadth signal -- the Fundamental Law says IR scales with the square root of the number of independent bets, and more names times more frequent rebalancing means far more independent bets per year, even at the identical per-bet IC.)`,
  },
  {
    id: "qr-stats-20261001-autocorrelation-sharpe-newey-west",
    module: "stats",
    title: "Autocorrelated returns inflate a naive Sharpe-ratio t-stat; Newey-West standard errors correct it",
    difficulty: "hard",
    question: `A strategy's daily returns have a Sharpe ratio of 1.8 computed the usual way, and you compute a t-stat for "is the mean return significantly different from zero" using the standard formula mean / (std / sqrt(n)), assuming independent daily returns. A colleague points out the strategy's returns have positive day-to-day autocorrelation (around 0.15) because of how slowly it trades into positions. Why does that autocorrelation make your t-stat too optimistic, and how do you fix it?`,
    thinking: `The standard error formula std / sqrt(n) assumes each observation contributes one full, independent unit of information, so n observations give you n "votes" that each shrink the standard error by averaging away independent noise. Positive autocorrelation means consecutive returns move together -- today's return partially predicts tomorrow's -- so your n daily observations contain fewer than n independent pieces of information; you're effectively double-counting correlated moves as if they were separate evidence. The naive formula doesn't know this, so it understates the true standard error and overstates the t-stat and significance of your Sharpe ratio, making a strategy look more statistically robust than the data actually supports. Newey-West standard errors fix this by explicitly estimating and correcting for autocorrelation (and heteroskedasticity) up to some number of lags, inflating the standard error to reflect the true, smaller amount of independent information in an autocorrelated series -- the correction gets bigger the stronger and longer-lived the autocorrelation is.`,
    answer: `Positive autocorrelation means your daily returns aren't independent, so n days of data contain less than n independent observations' worth of information -- the naive std / sqrt(n) standard error assumes full independence and comes out too small, which makes the t-stat and apparent significance of the Sharpe ratio too optimistic. Newey-West standard errors correct this by explicitly estimating the autocorrelation structure up to a chosen number of lags and inflating the standard error accordingly, giving an honest, usually smaller, t-stat for the same mean return.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 1000

# simulate daily returns with genuine positive autocorrelation
# via an AR(1) process, mean slightly positive
innovations = rng.normal(loc=0.0002, scale=0.01, size=n)
returns = np.zeros(n)
returns[0] = innovations[0]
for t in range(1, n):
    returns[t] = 0.15 * returns[t - 1] + innovations[t]  # AR(1), phi=0.15

# naive t-stat: assumes independence, uses plain std / sqrt(n)
naive_se = returns.std(ddof=1) / np.sqrt(n)
naive_t = returns.mean() / naive_se

# Newey-West: regress returns on a constant, then ask for HAC
# (heteroskedasticity-and-autocorrelation-consistent) standard errors
model = sm.OLS(returns, np.ones(n)).fit(cov_type="HAC", cov_kwds={"maxlags": 5})
nw_t = model.tvalues[0]

print(round(naive_t, 2), round(nw_t, 2))
# Newey-West t-stat comes out noticeably SMALLER than the naive one --
# same data, honest accounting for the fact that correlated days
# carry less independent information than i.i.d. days would`,
    trap: `Treating a high naive Sharpe/t-stat as automatically trustworthy without checking the return series's own autocorrelation first. Slow-trading or mean-reverting strategies are exactly the ones prone to this inflation, and it's a five-minute check (plot the autocorrelation function, or just run a Newey-West regression) that a lot of backtests skip entirely.`,
    followUp: `Does annualizing the Sharpe ratio by multiplying by sqrt(252) make the autocorrelation problem better or worse? (Worse in relative terms -- the sqrt(252) annualization itself assumes i.i.d. returns too, so autocorrelated daily Sharpe compounds two separate violations of the same independence assumption, and the annualized number is overstated by more than the daily t-stat correction alone would suggest.)`,
  },
  {
    id: "qr-stats-20261002-james-stein-shrinkage-many-ics",
    module: "stats",
    title: "James-Stein shrinkage: why pulling every IC estimate toward the group mean helps",
    difficulty: "hard",
    question: `You've estimated the information coefficient (IC, the correlation between a signal and forward returns) separately for 40 related signals, each from a modest sample. Several come back surprisingly high, several surprisingly low or even negative, and you suspect some of that spread is just estimation noise rather than genuine differences in signal quality. A colleague suggests shrinking each estimate toward the group average before trusting it. Why would that actually help, and what's the counterintuitive part?`,
    thinking: `Each individual IC estimate, taken alone, is the best unbiased estimate of that signal's true IC -- that's the classical answer, and it's locally correct. The counterintuitive result, due to Stein, is that when you have many similar estimates simultaneously, you can do strictly better on average across all of them (in total squared error) by shrinking every single one partway toward the group's grand mean, even though no individual signal's true IC has anything to do with any other signal's -- you aren't claiming the true ICs are actually related, you're exploiting the fact that extreme observed estimates are disproportionately likely to be extreme BECAUSE of noise, not because the truth is extreme, so pulling them back toward the center fixes more noise-driven overshoot than it introduces truth-driven bias. The right amount of shrinkage depends on how noisy the individual estimates are relative to the spread of the group -- more shrinkage when each estimate is unreliable (small sample), less when samples are large and estimates are already precise.`,
    answer: `A single IC estimate alone is the textbook-best unbiased estimate of its own true value -- but James-Stein shrinkage shows that when you have many such estimates at once, shrinking every one partway toward the group's grand mean reduces total squared error across the whole set, even though the signals' true ICs are unrelated. The logic: an extreme observed estimate is more likely to be extreme from noise than from genuine signal quality, so pulling all estimates toward the center corrects more noise-driven overshoot than it introduces bias. Shrink harder when individual samples are small/noisy, lighter when they're already precise.`,
    python: `import numpy as np

# 40 signals' observed ICs (true quality similar, but noisy small samples
# push the observed spread wider than the true spread really is)
ic_hat = np.array([0.08, -0.03, 0.15, 0.01, -0.09, 0.06] + [0.02] * 34)
n_obs = 250   # sample size each IC was estimated from -- same for simplicity

grand_mean = ic_hat.mean()
# variance of each IC estimate under the null -- standard IC standard error
se2 = (1 - grand_mean ** 2) / n_obs

# James-Stein shrinkage factor: shrink MORE when individual noise (se2)
# is large relative to the observed cross-signal spread
k = len(ic_hat)
sample_var = ic_hat.var(ddof=1)
shrink = max(0.0, 1 - (k - 3) * se2 / (k * sample_var))

ic_shrunk = grand_mean + shrink * (ic_hat - grand_mean)
# extreme entries like 0.15 and -0.09 move noticeably toward grand_mean;
# already-typical entries like 0.02 barely move at all
print(np.round(ic_hat[:6], 3))
print(np.round(ic_shrunk[:6], 3))`,
    trap: `Treating each signal's IC estimate as if it stands entirely on its own, with no benefit from looking at its peers. That's true for a single isolated estimate, but once you have many comparable estimates, ignoring the group is leaving a free, no-extra-data reduction in total error on the table -- precisely the nonintuitive part interviewers are probing for.`,
    followUp: `What goes wrong if you apply this shrinkage across 40 signals that are NOT actually comparable -- say, 20 value signals and 20 unrelated momentum signals, pooled into one grand mean? (Shrinking toward a grand mean mixing two genuinely different signal families pulls each group toward the wrong center, introducing real bias; James-Stein's benefit depends on the group being exchangeable, so shrinkage should happen within each coherent family separately, not across unrelated ones.)`,
  },
  {
    id: "qr-stats-20261003-spurious-regression-nonstationary-levels",
    module: "stats",
    title: "Spurious regression: two trending price series fitting an implausibly good R-squared",
    difficulty: "core",
    question: `You regress one stock's raw price level on another's raw price level over five years and get an R-squared of 0.93 with a wildly significant t-stat. A teammate is excited about the "relationship." What's actually going on, and what should you have regressed instead?`,
    thinking: `Recognize the setup: both series are price LEVELS, and price levels are classic non-stationary series -- they wander and trend, and their variance grows with the sample window rather than settling around a fixed mean. Regressing one non-stationary series on another is the textbook spurious regression problem: two series that are each simply drifting in some direction over the sample window show a strong-looking linear relationship purely from sharing a trend, with no genuine economic link required at all. Standard regression theory -- the t-stats and R-squared you're reading off -- assumes stationarity; applied to trending levels, the formulas still compute A number, but that number no longer means what it's supposed to mean, which is why this phenomenon is called "spurious" rather than merely "weak." Fix: regress stationary transformations -- returns (percent changes) instead of levels. A genuine relationship should survive the switch; a spurious one usually collapses toward zero.`,
    answer: `Both series are non-stationary price levels, and regressing one trending series on another produces a spurious regression: a strong-looking R-squared and significant t-stat reflecting nothing more than both series sharing a drift, not any real relationship. Standard OLS inference assumes stationarity, which levels violate, so the reported statistics aren't trustworthy here. Rerun on returns (percent changes) instead of levels -- a genuine relationship tends to survive that switch, while a spurious one typically collapses toward an R-squared near zero.`,
    python: `import numpy as np
import pandas as pd

np.random.seed(1)
n = 1250   # roughly five years of trading days

# two INDEPENDENT random walks -- no real relationship by construction
walk_a = 100 + np.cumsum(np.random.normal(0.05, 1, n))   # drifting up
walk_b = 50 + np.cumsum(np.random.normal(0.03, 1, n))    # also drifting up

levels = pd.DataFrame({"a": walk_a, "b": walk_b})
corr_levels = levels["a"].corr(levels["b"])
print(f"correlation of LEVELS (no real link exists): {corr_levels:.2f}")
# often large and "significant"-looking despite zero true relationship

# fix: convert to returns first -- much closer to stationary
rets = levels.pct_change().dropna()
corr_rets = rets["a"].corr(rets["b"])
print(f"correlation of RETURNS (same underlying walks): {corr_rets:.2f}")
# collapses toward roughly zero -- the "relationship" was a shared-drift illusion`,
    trap: `Treating a high R-squared as automatically meaningful just because the t-stat crossed the usual significance threshold. The t-stat formula assumes the regression errors behave like a stationary process; feeding it two trending, non-stationary series breaks that assumption, so the t-stat is miscalibrated in exactly the direction that makes nonsense look significant.`,
    followUp: `Two genuinely cointegrated series (think a stock and its ETF-replicated basket) are each individually non-stationary too, yet a linear combination of them IS stationary. How do you tell a real cointegrating relationship apart from spurious regression using the same two trending series?`,
  },
  {
    id: "qr-stats-20261004-optional-stopping-sequential-peeking",
    module: "stats",
    title: "Optional stopping: peeking at a live Sharpe ratio and stopping the first time it looks significant",
    difficulty: "hard",
    question: `You've paper-traded a new signal for 40 days and check its cumulative t-stat on the Sharpe ratio every single day. On day 23 it crosses 2.0 for the first time, so you stop the trial and declare it significant. What's wrong with this, even though the day-23 t-stat genuinely was above 2.0?`,
    thinking: `A single fixed-sample t-test controls the false-positive rate at exactly the significance level you chose (say 5%), but that guarantee only holds if you pick the sample size in advance and look once. Checking every day and stopping the first time the statistic crosses a threshold is a different procedure entirely -- it's testing many correlated hypotheses (one per day) and reporting only the most favorable one, the same multiple-testing problem as a signal search across many strategies, just unfolding across time instead of across strategies. Under pure noise, a running t-stat computed from a cumulative sum behaves like a random walk and will cross almost any fixed threshold eventually with high probability if you watch long enough -- so "it crossed 2.0 at some point" is far weaker evidence than a single properly-planned test crossing 2.0. The fix is either a pre-committed fixed horizon you don't peek before, or a sequential testing procedure (a sequential probability ratio test or an alpha-spending function) designed to control the error rate under repeated looks.`,
    answer: `A t-stat computed cumulatively and checked daily is testing many correlated hypotheses, not one -- under pure noise a running statistic will cross almost any fixed threshold eventually with high probability if you watch it long enough, so "it crossed 2.0 on some day" is much weaker evidence than a single pre-planned test crossing 2.0. Either commit to a fixed sample size you don't peek before, or use a sequential testing procedure (SPRT, alpha-spending) built to control the false-positive rate under repeated looks.`,
    python: `import numpy as np

rng = np.random.default_rng(7)
n_trials, n_days = 2000, 40
false_positive_fixed_horizon = 0      # only look once, at day 40
false_positive_optional_stopping = 0  # look every day, stop at first crossing

for _ in range(n_trials):
    daily_returns = rng.normal(0, 1, n_days)   # pure noise -- no real signal
    cum = np.cumsum(daily_returns)
    n = np.arange(1, n_days + 1)
    running_tstat = (cum / n) / (1.0 / np.sqrt(n))   # running mean / running SE

    if abs(running_tstat[-1]) > 2.0:
        false_positive_fixed_horizon += 1
    if np.any(np.abs(running_tstat) > 2.0):   # stop the moment it ever crosses
        false_positive_optional_stopping += 1

print(false_positive_fixed_horizon / n_trials)      # close to the nominal ~5%
print(false_positive_optional_stopping / n_trials)  # much higher -- often 20-40%+`,
    trap: `Believing the day-23 t-stat is exactly as trustworthy as a t-stat computed from a single, pre-planned 23-day sample. It isn't -- the decision to stop was itself informed by having seen the data cross the threshold, which is the entire mechanism that inflates the false-positive rate.`,
    followUp: `How would you redesign the monitoring process so a trader can still watch the live Sharpe daily for risk-management purposes without that observation invalidating a later significance claim?`,
  },
  {
    id: "qr-stats-20261005-partial-correlation-shared-factor",
    module: "stats",
    title: "Partial correlation: are two signals' ICs really independent, or both just proxies for the same risk factor?",
    difficulty: "hard",
    question: `Signal A and signal B each have a standalone IC (information coefficient, the cross-sectional correlation between a signal and forward returns) of about 0.04, and their ICs are only weakly correlated with each other over time, which a teammate takes as proof they're two independent sources of alpha worth combining. Both signals, though, are known to load on the market-beta factor. How do you actually test whether their alpha is independent, and why might low correlation between their TIME SERIES of ICs not be enough?`,
    thinking: `Weak correlation between two signals' day-by-day IC time series tells you their SKILL happens to vary somewhat independently over time, but it says nothing about whether the underlying RETURN PREDICTION itself is independent -- two signals can both be driven substantially by the same common factor (market beta) and still show low correlation in how well they happen to work on any given day, simply because factor timing noise is itself noisy. The right tool is partial correlation: compute each signal's correlation with forward returns AFTER regressing both the signal and the forward return on the shared factor (here, beta exposure) and taking residuals from each regression. If the partial correlation between the two signals' RESIDUAL predictive content collapses toward each signal's correlation with the factor itself, most of what looked like two alpha sources was actually one shared factor bet counted twice.`,
    answer: `Low correlation between two signals' day-to-day IC time series only shows their skill varies somewhat independently over time -- it doesn't test whether the underlying return prediction is independent of a shared factor. Compute partial correlation instead: regress both the signal and the forward return on the shared factor (beta), take residuals from each, and correlate the residuals. If that partial correlation is much smaller than each signal's raw correlation with beta, you're mostly looking at one common factor bet counted as two separate sources of alpha.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(5)
n = 2000

beta_exposure = rng.normal(0, 1, n)
forward_return = 0.3 * beta_exposure + rng.normal(0, 1, n)          # mostly a factor bet
signal_a = 0.5 * beta_exposure + rng.normal(0, 1, n)                # loads on the SAME factor
signal_b = 0.5 * beta_exposure + rng.normal(0, 1, n)                # so does this one

df = pd.DataFrame({"beta": beta_exposure, "ret": forward_return, "a": signal_a, "b": signal_b})

print("raw corr(a, ret):", df["a"].corr(df["ret"]).round(3))
print("raw corr(b, ret):", df["b"].corr(df["ret"]).round(3))

def residualize(y: pd.Series, x: pd.Series) -> pd.Series:
    slope = y.cov(x) / x.var()
    return y - slope * x   # residual after removing the shared-factor component

resid_a = residualize(df["a"], df["beta"])
resid_ret = residualize(df["ret"], df["beta"])

partial_corr = resid_a.corr(resid_ret)
print("partial corr(a, ret | beta):", partial_corr.round(3))
# much smaller than the raw correlation -- most of signal A's apparent edge WAS the factor`,
    trap: `Treating "the two signals' IC time series aren't correlated with each other" as equivalent to "the two signals aren't both just proxying the same factor." Those are different claims -- the first is about timing of skill, the second is about the source of the predictive content itself, and only partial correlation (or an explicit factor regression) actually tests the second.`,
    followUp: `Suppose the partial correlation comes back near zero for both signals against beta specifically, but they're still highly correlated with EACH OTHER after removing beta. What would that suggest about a second, unmodeled common factor?`,
  },
  {
    id: "qr-stats-20261006-block-bootstrap-autocorrelated-returns",
    module: "stats",
    title: "Bootstrapping a Sharpe ratio confidence interval: why i.i.d. resampling understates uncertainty for autocorrelated returns",
    difficulty: "hard",
    question: `You bootstrap a 95% confidence interval for a strategy's Sharpe ratio by resampling daily returns independently with replacement, 10,000 times, and recomputing Sharpe each time. The strategy's daily returns have meaningful positive autocorrelation (today's return predicts a chunk of tomorrow's, from slow-moving signal decay). Why does ordinary i.i.d. resampling give you a confidence interval that's too narrow, and what should you do instead?`,
    thinking: `The standard bootstrap's core assumption is that resampling individual observations independently preserves the data-generating process -- true for i.i.d. data, but broken the moment there's serial dependence, because shuffling individual days with replacement destroys the actual autocorrelation structure and replaces it with an artificial i.i.d. one. Autocorrelated returns effectively have fewer independent pieces of information than their raw count suggests (an "effective sample size" below the nominal n), so the TRUE sampling variability of the Sharpe estimator is larger than what i.i.d. resampling of the same n observations will show you -- the bootstrap distribution looks falsely tight because it's implicitly assuming more independent information than actually exists. The fix is a block bootstrap: resample contiguous BLOCKS of consecutive days (long enough to span the autocorrelation's decay) with replacement instead of individual days, which preserves the within-block serial structure and gives a bootstrap distribution whose spread actually reflects the extra uncertainty that dependence introduces.`,
    answer: `I.i.d. resampling shuffles away the autocorrelation entirely, which implicitly treats the sample as having more independent information than it actually does -- autocorrelated data has a smaller effective sample size than its raw count, so the true sampling variability of Sharpe is larger than individually-resampled bootstrap draws will show, making the resulting CI too narrow. Use a block bootstrap instead: resample contiguous blocks of consecutive days (sized to span the autocorrelation's decay) with replacement, which preserves the short-run dependence structure and produces a CI whose width actually reflects it.`,
    python: `import numpy as np

rng = np.random.default_rng(4)
n = 500

# build daily returns with real positive autocorrelation via an AR(1) process
true_mean, phi, noise_std = 0.0005, 0.4, 0.01
returns = np.zeros(n)
returns[0] = rng.normal(true_mean, noise_std)
for t in range(1, n):
    returns[t] = true_mean + phi * (returns[t - 1] - true_mean) + rng.normal(0, noise_std)

def sharpe(r: np.ndarray) -> float:
    return r.mean() / r.std() * np.sqrt(252)

n_boot = 2000

# WRONG: i.i.d. resampling destroys the autocorrelation, understating uncertainty
iid_boot = [sharpe(rng.choice(returns, size=n, replace=True)) for _ in range(n_boot)]

# RIGHT: block bootstrap -- resample contiguous blocks, preserving short-run structure
block_len = 20
n_blocks = n // block_len
def block_resample() -> np.ndarray:
    starts = rng.integers(0, n - block_len, size=n_blocks)
    return np.concatenate([returns[s:s + block_len] for s in starts])
block_boot = [sharpe(block_resample()) for _ in range(n_boot)]

print(f"i.i.d.  95% CI width:  {np.percentile(iid_boot, 97.5) - np.percentile(iid_boot, 2.5):.3f}")
print(f"block   95% CI width:  {np.percentile(block_boot, 97.5) - np.percentile(block_boot, 2.5):.3f}")
# the block bootstrap's CI is meaningfully wider -- it's not understating uncertainty`,
    trap: `Running a bootstrap at all and treating "it's a bootstrap, so it's distribution-free and robust" as sufficient justification, without checking whether the i.i.d. resampling assumption actually holds for the data. A bootstrap is only as good as its resampling scheme's match to the true dependence structure.`,
    followUp: `How would you choose the block length in a block bootstrap -- what goes wrong if it's too short (comparable to or shorter than the autocorrelation's decay), and what goes wrong if it's too long (a large fraction of the whole sample)?`,
  },
  {
    id: "qr-stats-20261007-variance-ratio-test",
    module: "stats",
    title: "Variance ratio test: mean reversion or trending beyond lag-1 autocorrelation",
    difficulty: "hard",
    question: `You've checked lag-1 autocorrelation of daily returns and it's near zero, so you conclude the series is a random walk. A colleague says that's not enough -- you need a variance ratio test. What does the variance ratio test check that lag-1 autocorrelation misses, and how do you compute it?`,
    thinking: `A random walk has one property beyond zero lag-1 autocorrelation: variance must scale LINEARLY with horizon, since a k-day return is just the sum of k independent 1-day increments. The variance ratio VR(k) = Var(k-day return) / (k * Var(1-day return)) should equal 1 under that null. Lag-1 autocorrelation can be exactly zero while lag-2, lag-3, ... are nonzero and interact in a way that still bends variance scaling away from linear -- a case invisible to a single-lag check but immediately visible in VR(k) for some k, because VR sums the effect of EVERY lag's autocorrelation, weighted by how often it appears in a k-day sum. VR(k) > 1 signals trending (autocorrelation accumulating positively across lags); VR(k) < 1 signals mean reversion. Lag-1 is a special case of a much broader test; passing it proves far less than it feels like it does.`,
    answer: `Lag-1 autocorrelation only checks one lag; a random walk requires the whole autocorrelation structure to vanish in aggregate, which shows up as variance scaling linearly with horizon. The variance ratio VR(k) = Var(k-day return) / (k * Var(1-day return)) should equal 1 under a true random walk; VR(k) > 1 signals trending (positive autocorrelation compounding across lags), VR(k) < 1 signals mean reversion -- and a series can pass a lag-1 test while clearly failing VR(k) if deeper lags are nonzero but individually small.`,
    python: `import numpy as np
import pandas as pd

def variance_ratio(returns: pd.Series, k: int) -> float:
    # k-day (overlapping-sum) returns
    k_day = returns.rolling(k).sum().dropna()
    var_k = k_day.var(ddof=1)
    var_1 = returns.var(ddof=1)
    return var_k / (k * var_1)   # == 1 under a true random walk

rng = np.random.default_rng(0)
n = 2000
noise = rng.normal(scale=0.01, size=n)
# inject a mild mean-reverting component invisible to lag-1 autocorr alone:
# alternate-sign autocorrelation across lags 2 and 3, roughly cancels at lag 1
mean_rev = -0.03 * np.roll(noise, 2) + 0.03 * np.roll(noise, 3)
rets = pd.Series(noise + mean_rev)

print("lag-1 autocorr:", rets.autocorr(lag=1))   # close to zero -- looks clean
for k in (2, 5, 10):
    print(f"VR({k}):", variance_ratio(rets, k))  # drifts below 1 -- mean reversion`,
    trap: `Stopping at lag-1 autocorrelation because it's the cheapest, most familiar check, and treating "approximately zero" as "random walk confirmed." A series can have small, individually-insignificant autocorrelations at several different lags that nonetheless combine to materially bend the variance-scaling relationship -- exactly what VR(k) is built to catch and a single-lag check structurally cannot.`,
    followUp: `The Lo-MacKinlay variance ratio test has a well-known asymptotic variance formula for VR(k) under the null, but it assumes homoskedastic returns. What goes wrong with that standard error when returns are heteroskedastic (as real return volatility clusters), and what's the usual fix?`,
  },
  {
    id: "qr-stats-20261008-benjamini-yekutieli-dependence",
    module: "stats",
    title: "Benjamini-Hochberg assumes independence your signal tests probably violate",
    difficulty: "hard",
    question: `You ran 200 candidate signals through Benjamini-Hochberg to control the false discovery rate at 5%. Many are variants of the same idea (different lookback windows on one underlying signal), so their p-values are highly correlated, not independent. Does BH's 5% FDR guarantee still hold, and what's the fix?`,
    thinking: `BH's FDR-control proof relies on independence, or at worst a weaker condition called PRDS (positive regression dependency). Correlated p-values from near-duplicate signals -- five lookback variants of the same momentum idea -- violate strict independence, but POSITIVE correlation among true nulls is exactly the case PRDS already covers, so BH typically stays conservative rather than breaking under that common structure. The guarantee is only unproven for arbitrary or adversarial (including some negative) dependence, which correlated signal variants don't typically produce. The fully-robust fix regardless of dependence structure is Benjamini-Yekutieli, which divides the BH threshold by an extra harmonic-number factor (sum of 1/i for i=1..m), guaranteeing FDR control under ANY dependence at the real cost of being noticeably more conservative -- fewer discoveries for the same nominal level. The judgment call is whether your correlation structure is the benign PRDS case BH already handles, or genuinely needs BY's airtight guarantee.`,
    answer: `BH's proof assumes independence or the weaker PRDS condition; under PRDS -- the common case for positively correlated near-duplicate signals -- BH tends to remain conservative, not broken, but its guarantee isn't proven for arbitrary dependence. Benjamini-Yekutieli fixes that by dividing the BH threshold by an extra harmonic-number factor (sum of 1/i for i=1 to m), guaranteeing FDR control under any dependence structure, at the cost of being substantially more conservative and rejecting fewer signals for the same nominal level.`,
    python: `import numpy as np

def benjamini_hochberg(pvals: np.ndarray, q: float) -> np.ndarray:
    m = len(pvals)
    order = np.argsort(pvals)
    ranked = pvals[order]
    thresh = (np.arange(1, m + 1) / m) * q
    passing = ranked <= thresh
    cutoff_idx = np.where(passing)[0].max() if passing.any() else -1
    rejected = np.zeros(m, dtype=bool)
    if cutoff_idx >= 0:
        rejected[order[: cutoff_idx + 1]] = True
    return rejected

def benjamini_yekutieli(pvals: np.ndarray, q: float) -> np.ndarray:
    m = len(pvals)
    harmonic = np.sum(1.0 / np.arange(1, m + 1))   # extra correction for ARBITRARY dependence
    order = np.argsort(pvals)
    ranked = pvals[order]
    thresh = (np.arange(1, m + 1) / (m * harmonic)) * q
    passing = ranked <= thresh
    cutoff_idx = np.where(passing)[0].max() if passing.any() else -1
    rejected = np.zeros(m, dtype=bool)
    if cutoff_idx >= 0:
        rejected[order[: cutoff_idx + 1]] = True
    return rejected

rng = np.random.default_rng(0)
pvals = np.concatenate([rng.uniform(0, 0.01, 10), rng.uniform(0, 1, 190)])

print("BH rejects:", benjamini_hochberg(pvals, 0.05).sum())
print("BY rejects:", benjamini_yekutieli(pvals, 0.05).sum())
# BY's harmonic-number correction makes it meaningfully more conservative`,
    trap: `Treating "many of my p-values are correlated" as automatically disqualifying BH, when positively-correlated nulls (the typical case for lookback-window variants of one idea) usually keep BH conservative rather than invalid -- reaching for BY's extra conservatism everywhere, even when unnecessary, just throws away real discoveries for no real safety gain.`,
    followUp: `How would you empirically check whether your 200 signals' null p-values look like the benign positively-correlated case BH tolerates, versus a genuinely adversarial dependence structure, before deciding BY's extra conservatism is actually necessary?`,
  },
  {
    id: "qr-stats-20261009-markov-regime-signal-decay",
    module: "stats",
    title: "Is the signal dead, or did the market switch regimes? A Markov regime-switching model tells them apart",
    difficulty: "hard",
    question: `A signal's rolling 1-year IC has dropped from 0.04 to near zero over the trailing six months. One PM says the signal has decayed and should be retired; another says the market is simply in a "regime" where this type of signal doesn't work, and it will come back. How would you actually distinguish decay from regime-switching, rather than debating priors?`,
    thinking: `Reframe the question as a hidden-state inference problem instead of a single trend you're staring at. A genuine, permanent decay implies the TRUE underlying IC has drifted smoothly toward zero and stays there -- a one-way, roughly monotonic process. A regime-switching story implies there are (at least) two distinct, recurring hidden states -- a "signal works" state with IC near 0.04 and a "signal doesn't work" state with IC near zero -- and the market stochastically transitions between them, meaning the current low-IC period is one visit to a state the signal has plausibly visited and recovered from before. A two-state Markov-switching model, fit to the historical IC or return series, estimates exactly this: the mean of each hidden state and the transition probabilities between them. If the model finds strong evidence for two recurring states with a realistic switching probability back to the "working" state, and the signal's full history shows at least one earlier excursion into the low-IC state followed by recovery, that favors regime-switching. If instead the best fit is essentially one state with a slowly drifting mean, or the "low" state shows near-zero probability of ever transitioning back historically, that favors genuine decay. The test doesn't eliminate the judgment call, but it replaces "my prior says X" with an explicit, falsifiable structure fit to the actual data.`,
    answer: `Fit a two-state Markov regime-switching model to the signal's historical IC (or return) series, estimating each state's mean IC and the transition probabilities between states. If the data supports two recurring states -- a "working" state near the historical average and a "not working" state near zero -- with a meaningful transition probability back to the working state, and history shows at least one prior excursion into the low state followed by recovery, that favors the regime-switching story. If the best fit looks like one slowly drifting state instead, or the low state has shown no historical recovery, that favors genuine decay. It turns a debate about priors into a specific, checkable claim about the data's hidden-state structure.`,
    python: `import numpy as np
import pandas as pd
from statsmodels.tsa.regime_switching.markov_regression import MarkovRegression

rng = np.random.default_rng(7)
# simulate: mostly a "working" IC regime, with two past excursions to "not working"
true_state = np.array([0] * 120 + [1] * 30 + [0] * 150 + [1] * 40 + [0] * 60)
ic_series = np.where(
    true_state == 0,
    rng.normal(0.04, 0.03, len(true_state)),
    rng.normal(0.00, 0.03, len(true_state)),
)
ic = pd.Series(ic_series)

mod = MarkovRegression(ic, k_regimes=2, switching_variance=True)
res = mod.fit()

print(res.params.filter(like="const"))   # per-regime mean IC estimates
# res.params also holds the fitted transition probabilities, named
# "p[0->0]" and "p[1->0]" -- a meaningful p[1->0] (return FROM the
# low-IC regime 1 back TO the working regime 0) supports "regime";
# a p[1->0] near zero means the low state is nearly absorbing, which
# supports genuine decay instead
print(res.params.filter(like="p["))`,
    trap: `Treating a visually obvious "two humps" in the rolling IC chart as proof of regime-switching without actually fitting the transition probabilities. A slow one-way decay can produce a chart that LOOKS like it dipped and partially recovered just from noise around a declining trend -- the eyeball test can't distinguish a real recurring state from noisy wiggles around genuine decay, which is exactly why the formal transition-probability estimate, not the chart shape, is what should move the decision.`,
    followUp: `Suppose the model fits two states well, but the "not working" regime's estimated duration has been getting progressively longer each time the signal enters it. Does that undermine the regime-switching interpretation, even though the two-state structure itself still fits?`,
  },
  {
    id: "qr-stats-20261010-wilcoxon-signed-rank",
    module: "stats",
    title: "Wilcoxon signed-rank test: a nonparametric check when daily returns aren't normal",
    difficulty: "core",
    question: `You want to test whether a strategy's daily returns are centered above zero, but a histogram shows them visibly skewed and fat-tailed, and a paired t-test's normality assumption feels shaky with only 150 observations. What's a nonparametric alternative, and what exactly does it test?`,
    thinking: `A one-sample t-test on the mean is sensitive to a few extreme outliers inflating or deflating both the sample mean and standard deviation, and its p-value relies on the sampling distribution of the mean being approximately normal, which 150 fat-tailed observations may not deliver. The Wilcoxon signed-rank test sidesteps distributional shape by working on RANKS of absolute deviations from zero rather than raw values: it computes each return's sign and the rank of its absolute size, then checks whether the sum of ranks for positive returns is implausibly larger than for negative ones under the null that returns are symmetric around zero. Because it operates on ranks, a handful of extreme days contribute large rank values but can't single-handedly dominate the test statistic the way they'd dominate a mean and variance. The tradeoff: it's testing whether the MEDIAN is centered at zero under a symmetry assumption, not literally the mean, so it answers a related but not identical question to the t-test.`,
    answer: `Use the Wilcoxon signed-rank test (scipy.stats.wilcoxon). It converts each return's deviation from zero into a sign and a rank of its absolute size, and tests whether the positive-rank sum and negative-rank sum are balanced under the null of a distribution symmetric around zero -- so it doesn't need normality, and a few extreme days can't dominate it the way they dominate a mean-based t-test. The tradeoff: it's really testing for a zero median under symmetry, not the mean directly, so report it alongside the t-test rather than as a strict replacement.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
# fat-tailed, skewed daily returns: mostly small, a few large days
rets = np.concatenate([rng.normal(0.001, 0.01, 145), rng.normal(0.05, 0.02, 5)])

# standard one-sample t-test: mean and its standard error drive everything,
# so the 5 extreme days have outsized leverage on BOTH numerator and denominator
t_stat, t_p = stats.ttest_1samp(rets, 0)

# Wilcoxon signed-rank: works on SIGNS and RANKS of |returns|, not raw values,
# so an extreme day contributes a large rank but not a squared, dominant term
w_stat, w_p = stats.wilcoxon(rets)

print("t-test p-value:  ", round(t_p, 4))
print("Wilcoxon p-value:", round(w_p, 4))
# compare them -- Wilcoxon tests "distribution symmetric around zero median",
# not literally "mean is zero", so a difference here isn't a contradiction`,
    trap: `Running Wilcoxon on returns that are themselves asymmetric, like strong positive skew from occasional large winners -- the test's symmetry assumption is violated too, and the p-value ends up answering a subtly different, less interpretable question than intended.`,
    followUp: `Your strategy's returns are serially autocorrelated day to day, not i.i.d. Does Wilcoxon's p-value account for that, and if not, what do you need to do before trusting it?`,
  },
  {
    id: "qr-stats-20261011-block-bootstrap-sharpe-ci",
    module: "stats",
    title: "Block bootstrap vs IID bootstrap for a Sharpe ratio confidence interval under autocorrelated returns",
    difficulty: "hard",
    question: `You want a 95% confidence interval on a strategy's annualized Sharpe ratio using the bootstrap -- resample the daily return series with replacement, recompute Sharpe each time, take the 2.5th/97.5th percentiles. The strategy's returns show meaningful day-to-day autocorrelation (slow signal, overlapping holding periods). Does a standard IID bootstrap give you a valid interval here, and if not, what's the fix?`,
    thinking: `The IID bootstrap's validity rests entirely on one assumption: that each resampled observation is exchangeable with every other, which is exactly what autocorrelation violates -- resampling single days with replacement shuffles out whatever dependence linked consecutive days together, so the resampled series behaves like an IID sequence even though the original data never was one. This tends to UNDERSTATE the true sampling uncertainty of the Sharpe estimate, since the real world can and does deliver long strings of correlated losses that a shuffled-IID resample is far less likely to reproduce. The fix is a block bootstrap: resample contiguous BLOCKS of consecutive days with replacement rather than individual days, so within each block the original autocorrelation structure survives intact, and only the block boundaries introduce new randomness. The remaining judgment call is block length -- too short and you're back to approximating IID; too long and you have too few independent blocks to resample meaningfully.`,
    answer: `No -- an IID bootstrap resamples individual days, which destroys the autocorrelation structure and tends to understate the Sharpe estimate's true sampling uncertainty, since it can't reproduce the correlated streaks of over- and under-performance that autocorrelated returns actually produce. Use a block bootstrap instead: resample contiguous blocks of consecutive days with replacement, so each block preserves the real within-block dependence, and only block boundaries introduce new randomness. Pick block length as a small multiple of the series' autocorrelation decay horizon -- long enough to preserve dependence, short enough to leave multiple independent blocks to resample from.`,
    python: `import numpy as np

rng = np.random.default_rng(5)
n = 1000
# simulate autocorrelated daily returns: an AR(1)-flavored process
noise = rng.normal(0, 0.01, n)
rets = np.zeros(n)
for t in range(1, n):
    rets[t] = 0.3 * rets[t - 1] + noise[t]   # positive autocorrelation

def sharpe(r):
    return r.mean() / r.std(ddof=1) * np.sqrt(252)

def iid_bootstrap_ci(r, n_boot=2000):
    boots = [sharpe(rng.choice(r, size=len(r), replace=True)) for _ in range(n_boot)]
    return np.percentile(boots, [2.5, 97.5])

def block_bootstrap_ci(r, block=20, n_boot=2000):
    n_blocks = len(r) // block
    boots = []
    for _ in range(n_boot):
        starts = rng.integers(0, len(r) - block, size=n_blocks)
        sample = np.concatenate([r[s:s + block] for s in starts])
        boots.append(sharpe(sample))
    return np.percentile(boots, [2.5, 97.5])

print("IID bootstrap 95% CI:  ", iid_bootstrap_ci(rets).round(3))
print("Block bootstrap 95% CI:", block_bootstrap_ci(rets).round(3))
# the block bootstrap's interval is visibly WIDER -- it's not a bug,
# it's correctly reflecting the extra uncertainty IID resampling hid`,
    trap: `Seeing that the block bootstrap produces a WIDER confidence interval and treating that as evidence something is wrong with the block method. The wider interval is the entire point -- it's correctly reflecting real sampling uncertainty that the IID bootstrap artificially suppressed by breaking the autocorrelation structure, not a sign the block method is somehow less precise.`,
    followUp: `How would you choose the block length empirically rather than guessing, and what goes wrong if you pick a block length much shorter than the strategy's true signal decay horizon?`,
  },
  {
    id: "qr-stats-20261012-one-sided-vs-two-sided-ttest",
    module: "stats",
    title: "One-sided vs two-sided t-test when you have a genuine directional prior",
    difficulty: "warmup",
    question: `You backtested a new momentum signal and want to test whether its IC is significantly positive. A teammate uses scipy's default two-sided t-test and gets a p-value of 0.08 -- "not significant at 5%." You had a strong directional prior going in that momentum should be positive, not negative, before you ever ran the test. Does that change which test you should have used, and does it change the conclusion?`,
    thinking: `A two-sided test splits your 5% significance budget across BOTH tails, asking "is this IC significantly different from zero in EITHER direction," which wastes half your power on a direction you never believed possible. A one-sided test puts the entire 5% budget on the one tail you actually care about, which roughly halves the p-value for a result that already points the way your prior said it would -- an IC that's "not significant" two-sided at p=0.08 can cross the 5% line one-sided at roughly p=0.04. The catch is you have to commit to the direction BEFORE seeing the data, from genuine theory or prior evidence, not after peeking at which way the result happened to go -- choosing one-sided after seeing a positive result is p-hacking with extra steps, and reviewers will ask exactly that question.`,
    answer: `A one-sided test puts your whole significance budget on the direction you have a genuine prior about, roughly halving the p-value relative to a two-sided test -- so a p=0.08 two-sided result can become roughly p=0.04 one-sided and cross the 5% threshold. It's only valid if the direction was committed to BEFORE seeing the data; choosing one-sided after seeing a positive result is p-hacking, and that's the first question a skeptical reviewer will ask.`,
    python: `import numpy as np
from scipy import stats

ic_series = np.array([0.03, 0.01, -0.02, 0.04, 0.02, 0.01, -0.01, 0.05, 0.02, 0.00])

t_stat, p_two_sided = stats.ttest_1samp(ic_series, popmean=0.0)

# one-sided: valid ONLY because "momentum IC > 0" was the prior going in,
# decided before this test was ever run -- halve the two-sided p-value
# when the sample mean actually points the predicted direction
p_one_sided = p_two_sided / 2 if t_stat > 0 else 1 - p_two_sided / 2

print(round(p_two_sided, 4), round(p_one_sided, 4))`,
    trap: `Deciding to go one-sided only after seeing that the result came out positive. That's indistinguishable, after the fact, from picking whichever test gives the smaller p-value -- the direction has to be nailed down by theory or prior evidence BEFORE the test is run, or the "significance" is manufactured.`,
    followUp: `Your teammate now wants to run the same one-sided logic across 20 different candidate signals, keeping a directional prior for each. What goes wrong with repeating this 20 times?`,
  },
  {
    id: "qr-stats-20261013-meta-analysis-random-effects",
    module: "stats",
    title: "Combining multiple independent backtests' Sharpe estimates with a random-effects meta-analysis instead of simple averaging",
    difficulty: "hard",
    question: `You've run the same strategy idea on five independent, non-overlapping historical regimes (different market periods) and gotten Sharpe estimates of 1.8, 0.4, 2.1, 0.9, and 1.5, each with its own standard error from the regime's length. Your boss wants one combined estimate with a confidence interval. Why is a plain average across the five numbers the wrong tool here?`,
    thinking: `A plain average treats all five estimates as equally precise and as draws from the exact same true Sharpe, which ignores two things a meta-analysis is built to handle: estimates from longer, more stable regimes carry smaller standard errors and deserve more weight (a fixed-effects weighted average handles that part, weighting each estimate by 1/variance), and the five regimes plausibly have genuinely DIFFERENT true Sharpes -- not just noisy estimates of one universal number -- because market regimes differ. A random-effects model adds a between-regime variance term on top of each estimate's own sampling variance, which both widens the combined standard error appropriately and down-weights the influence of any one tiny-sample, high-variance regime relative to what a naive inverse-variance weighting alone would give it. The practical tell that you need random- rather than fixed-effects is a high heterogeneity statistic (I-squared) among the five estimates relative to what their individual standard errors alone would predict.`,
    answer: `A plain average ignores that each regime's Sharpe estimate has a different precision (shorter regimes are noisier) and that the five true Sharpes may genuinely differ across regimes, not just be noisy measurements of one number. Fixed-effects inverse-variance weighting fixes the first problem; a random-effects model adds a between-regime variance term to also account for the second, giving an appropriately wider, more honest combined confidence interval instead of an overconfident point estimate.`,
    python: `import numpy as np

sharpes = np.array([1.8, 0.4, 2.1, 0.9, 1.5])
se = np.array([0.6, 0.3, 0.7, 0.4, 0.5])  # standard error per regime, from its own sample length

# fixed-effects: inverse-variance weighted mean, assumes one shared true Sharpe
w_fixed = 1 / se**2
fe_mean = np.sum(w_fixed * sharpes) / np.sum(w_fixed)

# DerSimonian-Laird estimate of between-regime variance (tau squared)
q_stat = np.sum(w_fixed * (sharpes - fe_mean) ** 2)
deg_f = len(sharpes) - 1
c = np.sum(w_fixed) - np.sum(w_fixed**2) / np.sum(w_fixed)
tau2 = max(0.0, (q_stat - deg_f) / c)

# random-effects: re-weight with (sampling variance + between-regime variance)
w_random = 1 / (se**2 + tau2)
re_mean = np.sum(w_random * sharpes) / np.sum(w_random)
re_se = np.sqrt(1 / np.sum(w_random))
print(fe_mean, re_mean, re_se, tau2)  # re_se is wider than the fixed-effects SE whenever tau2 > 0`,
    trap: `Reporting the fixed-effects (inverse-variance only) combined standard error when there is genuine heterogeneity across regimes. It looks precise and is systematically too narrow, since it assumes away real between-regime variation that a random-effects tau-squared term is specifically designed to capture.`,
    followUp: `Four of the five regimes come from the same underlying market (just different years) while the fifth is a different country entirely. Does that change whether random-effects is still the right model, or does it suggest a different structure?`,
  },
  {
    id: "qr-stats-20261014-adf-test-pairs-hedge-ratio",
    module: "stats",
    title: "ADF test for stationarity before trusting a pairs-trade hedge ratio",
    difficulty: "hard",
    question: `You've regressed stock A's price on stock B's price to get a hedge ratio for a pairs trade, and the spread (A minus beta times B) looks mean-reverting on a chart. Before you trust that and size the trade, what test should you run, and what exactly does a low p-value tell you that eyeballing the chart doesn't?`,
    thinking: `Eyeballing a spread chart is unreliable because trending series can produce a chart that LOOKS like it wanders back toward a level purely by chance -- that's the spurious regression problem, where two non-stationary (unit-root) series can show a high R-squared and a "mean-reverting-looking" residual even with zero true economic relationship. The Augmented Dickey-Fuller (ADF) test formally checks the null hypothesis that the spread has a unit root (is a random walk, non-stationary) against the alternative that it's stationary -- a low p-value lets you reject the unit-root null and gives you actual statistical grounds, not a visual impression, for believing the spread reverts rather than wanders. It matters doubly here because the hedge ratio itself came from an OLS regression of two potentially non-stationary series, which is exactly the setup where a naive regression's standard errors and R-squared are unreliable -- you need the RESIDUAL (the spread) to test clean, not the regression's fit statistics, to have any confidence the relationship is real and not spurious.`,
    answer: `Run an Augmented Dickey-Fuller test on the spread itself, testing the null that it has a unit root (is non-stationary, a random walk) against the alternative that it's stationary. A low p-value lets you reject that null with actual statistical backing, rather than trusting a chart that can look mean-reverting purely by chance when built from two trending, non-stationary price series -- the classic spurious-regression trap. The regression's R-squared and standard errors aren't a substitute for this, because they're themselves unreliable when the underlying series are non-stationary.`,
    python: `import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import adfuller

rng = np.random.default_rng(1)
# B is a random walk; A tracks B closely plus mean-reverting noise -- a GENUINE cointegrated pair
b = np.cumsum(rng.normal(0, 1, 1000)) + 100
noise = np.zeros(1000)
for t in range(1, 1000):
    noise[t] = 0.9 * noise[t - 1] + rng.normal(0, 0.5)  # mean-reverting (AR(1), |phi|<1)
a = 1.5 * b + noise

hedge_ratio = np.polyfit(b, a, 1)[0]  # OLS slope -- the "beta" in A - beta*B
spread = a - hedge_ratio * b

adf_stat, p_value, *_ = adfuller(spread)
print(hedge_ratio, adf_stat, p_value)  # low p-value -- reject unit root, spread is stationary

# contrast: two INDEPENDENT random walks regressed against each other
b2 = np.cumsum(rng.normal(0, 1, 1000))
a2 = np.cumsum(rng.normal(0, 1, 1000))  # no real relationship to b2 at all
spurious_hr = np.polyfit(b2, a2, 1)[0]
spurious_spread = a2 - spurious_hr * b2
_, spurious_p, *_ = adfuller(spurious_spread)
print(spurious_p)  # often NOT small -- correctly fails to find a stationary spread`,
    trap: `Looking at the regression's R-squared from the A-on-B fit as evidence the pair is tradeable. Two completely unrelated non-stationary (unit-root) series regressed on each other routinely produce a deceptively high R-squared -- Granger and Newbold's classic spurious regression result -- so a high R-squared from that first-stage regression is close to meaningless on its own without separately testing the residual spread for stationarity.`,
    followUp: `The ADF test on your spread comes back with a p-value of 0.06 -- not quite significant at the usual 0.05 cutoff, but close. Is that a "the pair doesn't cointegrate, walk away" result, or is there a different, more standard test for cointegration specifically (rather than testing an already-fixed hedge ratio's residual) that you should run instead?`,
  },
  {
    id: "qr-stats-20261015-shapiro-jarque-bera-underpowered",
    module: "stats",
    title: "Shapiro-Wilk and Jarque-Bera both miss the threat that actually matters",
    difficulty: "core",
    question: `You want to check whether your strategy's daily returns are normal before trusting a plain t-test's p-value on the Sharpe ratio. You run both a Shapiro-Wilk test and a Jarque-Bera test on 500 days of returns; neither rejects normality. Should you now trust the t-test?`,
    thinking: `Not automatically. First, "failed to reject normality" is not "proved normal" -- it just means these particular tests didn't find enough evidence against it, and both are checking the UNCONDITIONAL shape of the distribution (skewness and kurtosis, roughly). Neither test looks at serial correlation at all, and autocorrelated daily returns are exactly what inflates a naive Sharpe t-stat's apparent significance -- a series can be nearly symmetric and only mildly fat-tailed (passing both tests comfortably) while still being strongly autocorrelated, which a normality test was never designed to catch. Second, Jarque-Bera relies on an asymptotic chi-square approximation that's known to behave poorly in finite samples, so even its own verdict on skew/kurtosis is less trustworthy at n=500 than it looks. The real move is to check autocorrelation directly (an ACF, a Ljung-Box test) and lean on Newey-West or a block bootstrap for the Sharpe's standard error regardless of what the normality tests say.`,
    answer: `No, not just from that. Both tests only check the unconditional shape of the return distribution; neither one looks at serial correlation, which is the much bigger threat to a naive Sharpe t-stat's validity. A series can pass both normality tests comfortably while still being autocorrelated enough to make the plain t-test badly overstate significance. Check the autocorrelation directly and use Newey-West or a block bootstrap for the Sharpe's standard error regardless of the normality verdict.`,
    python: `import numpy as np
import pandas as pd
from scipy import stats

rng = np.random.default_rng(7)
# roughly symmetric but fat-tailed AND with day-to-day dependence --
# the shape real strategy returns often take
base = stats.t.rvs(df=5, size=500, random_state=rng) * 0.004
returns = pd.Series(base).rolling(2).mean().bfill()   # injects mild serial correlation

sw_stat, sw_p = stats.shapiro(returns)
jb_stat, jb_p = stats.jarque_bera(returns)
print(sw_p, jb_p)
# both p-values can come back well above 0.05 even though the series has fat
# tails AND autocorrelation -- neither test looks at the autocorrelation at
# all, only the unconditional shape of the distribution

# the autocorrelation that actually inflates a naive Sharpe t-stat is invisible
# to both normality tests -- check it directly instead of inferring it from a p-value
acf1 = returns.autocorr(lag=1)
print(acf1)`,
    trap: `Treating "failed to reject normality" from either test as proof the returns ARE normal, and using that as license to skip Newey-West or a block bootstrap. Both tests only check distribution shape; neither tests for the serial correlation that's the actual, much larger threat to a naive Sharpe t-stat.`,
    followUp: `With only 500 observations, Jarque-Bera's asymptotic chi-square approximation is known to be unreliable in finite samples. What would you do instead to get a p-value you actually trust at this sample size?`,
  },
  {
    id: "qr-stats-20261016-lo-sharpe-standard-error-autocorrelation",
    module: "stats",
    title: "Lo (2002)'s analytic Sharpe ratio standard error under autocorrelated returns, instead of assuming i.i.d.",
    difficulty: "hard",
    question: `You report an annualized Sharpe ratio and want a standard error for its t-stat, without running a full bootstrap. The strategy's daily returns have a known, meaningfully positive first-lag autocorrelation. Is there a closed-form adjustment for this, and what does skipping it do to your t-stat?`,
    thinking: `The naive i.i.d. standard error for a Sharpe ratio, roughly sqrt((1 + 0.5*SR^2) / T), implicitly assumes each of your T days is an independent draw of information. Positive serial correlation breaks that assumption directly: a string of similarly-performing days carries less genuinely NEW information than T independent days would, so the effective sample size is smaller than T even though the row count isn't. Lo (2002) derives a closed-form SE that explicitly incorporates the return series' own autocorrelations across lags, inflating the naive SE roughly in proportion to how much serial correlation is present. Skipping that adjustment and plugging the raw row count into the naive formula systematically understates SE(SR), which inflates the resulting t-stat and makes a slow, autocorrelated signal look more statistically significant than the data actually supports.`,
    answer: `Yes -- Lo (2002) gives a closed-form SE for the Sharpe ratio that incorporates the return series' own autocorrelation structure instead of assuming i.i.d. draws. Positive serial correlation means your T days carry less independent information than T would suggest, so the naive i.i.d. formula understates SE(SR) and inflates the t-stat. The Lo-adjusted SE widens roughly in proportion to the sum of the return series' autocorrelations across lags, and skipping it systematically over-trusts the apparent significance of any slow, autocorrelated signal.`,
    python: `import numpy as np
import pandas as pd

def naive_se_sharpe(sr, T):
    # i.i.d. assumption -- ignores any serial correlation in the return series
    return np.sqrt((1 + 0.5 * sr**2) / T)

def lo_se_sharpe(sr, T, returns, max_lag=5):
    # Lo (2002): inflate the naive SE using the return series' own autocorrelations
    acfs = [pd.Series(returns).autocorr(lag=k) for k in range(1, max_lag + 1)]
    correction = 1 + 2 * sum((1 - k / max_lag) * rho for k, rho in enumerate(acfs, start=1))
    return naive_se_sharpe(sr, T) * np.sqrt(correction)

rng = np.random.default_rng(1)
n = 500
noise = rng.normal(0, 0.01, n)
rets = np.zeros(n)
for t in range(1, n):
    rets[t] = 0.25 * rets[t - 1] + noise[t]   # meaningful positive autocorrelation

sr = rets.mean() / rets.std(ddof=1) * np.sqrt(252)
print("naive SE(SR):      ", round(naive_se_sharpe(sr, n), 4))
print("Lo-adjusted SE(SR):", round(lo_se_sharpe(sr, n, rets), 4))
# Lo's SE comes out visibly wider -- the naive formula was overstating confidence`,
    trap: `Checking returns for normality and, finding no violation, concluding the naive Sharpe SE formula is therefore safe to use -- normality and independence are separate assumptions, and the naive formula's real vulnerability here is serial correlation, which a normality test says nothing about.`,
    followUp: `Your max_lag choice of 5 was arbitrary. How would you pick it in a way that's defensible, rather than just scanning until the correction factor stops changing much?`,
  },
  {
    id: "qr-stats-20261017-deflated-sharpe-ratio-multiple-trials",
    module: "stats",
    title: "Deflated Sharpe ratio: correcting for having tried many strategy configurations before picking the best one",
    difficulty: "hard",
    question: `You backtested 200 variants of a signal (different lookback windows, different universes) and the best one has a Sharpe ratio of 1.8. How do you adjust your confidence in that 1.8 for the fact that you tried 200 things and only reported the winner?`,
    thinking: `This is multiple testing applied specifically to Sharpe ratios, and it's the quant-specific version of "if you flip enough coins, one of them looks rigged." Under pure noise, the MAXIMUM Sharpe ratio you'd expect to see across N independent random trials grows with N -- roughly proportional to the square root of ln(N) in the right units -- so with 200 trials, you should EXPECT to see a nontrivially high best-of-200 Sharpe purely by luck, even if every single variant has a true Sharpe of zero. The deflated Sharpe ratio (Bailey and Lopez de Prado) formalizes this: it computes the probability that your observed best Sharpe is actually above that expected-maximum-under-noise benchmark, given N trials, the variance across the trials' Sharpe estimates, and the sample length, which affects the Sharpe estimator's own standard error. A DSR close to 1 means the result clears the multiple-testing bar; a DSR well below that means your 1.8 is indistinguishable from what pure data-mining luck would produce with that many attempts. The number of trials you plug in has to be the HONEST count, including every variant you tried and discarded, not just the ones you kept -- undercounting trials is the most common way this gets gamed, even unintentionally.`,
    answer: `Testing 200 configurations and reporting only the best one means you need to compare that 1.8 against the Sharpe ratio you'd expect from pure noise maximized over 200 draws, not against zero. The deflated Sharpe ratio formalizes this using the expected maximum of N independent noise trials, which grows with the square root of ln(N), combined with the Sharpe estimator's own standard error, giving a probability that your 1.8 beats what luck alone would produce. The honest trial count must include every variant tried, not just the survivors, or the correction understates how much you're overfitting.`,
    python: `import numpy as np
from scipy import stats

def expected_max_sharpe_under_noise(n_trials: int, trial_variance: float) -> float:
    # expected maximum of N iid standard-normal-ish draws, scaled by the
    # cross-trial standard deviation of Sharpe estimates (captures dispersion)
    euler_gamma = 0.5772
    z = (1 - euler_gamma) * stats.norm.ppf(1 - 1 / n_trials)
    z += euler_gamma * stats.norm.ppf(1 - 1 / (n_trials * np.e))
    return z * np.sqrt(trial_variance)

def deflated_sharpe_ratio(observed_sharpe, n_trials, trial_sharpe_std, n_obs,
                           skew=0.0, kurt=3.0) -> float:
    sr0 = expected_max_sharpe_under_noise(n_trials, trial_sharpe_std ** 2)
    # standard error of the Sharpe estimator itself, adjusted for skew/kurtosis
    se_sr = np.sqrt((1 - skew * observed_sharpe + (kurt - 1) / 4 * observed_sharpe ** 2) / (n_obs - 1))
    return stats.norm.cdf((observed_sharpe - sr0) / se_sr)

dsr = deflated_sharpe_ratio(observed_sharpe=1.8, n_trials=200, trial_sharpe_std=0.4, n_obs=750)
print(round(dsr, 3))
# a DSR well below ~0.95 here says the 1.8 isn't clearly distinguishable from the
# best-of-200 luck a pure noise process would produce at this sample length`,
    trap: `Reporting the single best Sharpe from a grid search without disclosing N, and without counting every configuration quietly dropped along the way rather than just the ones that made the final table, is the single most common way an overfit backtest survives review -- the deflated Sharpe ratio is only honest if the trial count going into it is the true number attempted.`,
    followUp: `Two of your 200 trials are nearly identical (a lookback of 20 vs 21 days) and highly correlated with each other. Does that correlation make the effective number of independent trials smaller than 200, and if so, in which direction does that push the deflated Sharpe ratio?`,
  },
  {
    id: "qr-stats-20261018-jackknife-sharpe-standard-error",
    module: "stats",
    title: "The jackknife as a cheaper alternative to the bootstrap for a Sharpe ratio's standard error",
    difficulty: "hard",
    question: `A teammate bootstraps 10,000 resamples to get a confidence interval on a strategy's Sharpe ratio. You only have time to run a much cheaper check before a meeting. What does the jackknife give you instead, and when is it an acceptable substitute for the bootstrap here?`,
    thinking: `The jackknife estimates a statistic's standard error by leaving out ONE observation at a time -- recomputing the Sharpe ratio n times, each time on all-but-one of your n return observations, instead of resampling thousands of times with replacement. For a smooth statistic like a Sharpe ratio under roughly i.i.d. returns, the jackknife standard error is a good, much cheaper approximation to what a full bootstrap would give you, because it only needs n recomputations instead of thousands. Where it breaks down is exactly where your actual Sharpe-ratio inference usually breaks down too: autocorrelated returns. Leave-one-out jackknife silently assumes removing one observation doesn't disturb the dependence structure between the REMAINING observations, which is false when returns are serially correlated -- removing day 50 out of a trending, autocorrelated series changes the effective information content of its neighbors in a way leave-one-out doesn't capture. So the jackknife is a fine quick-and-dirty substitute for a rough standard error on roughly independent daily returns, but it's not a substitute for a block bootstrap once you know your returns are autocorrelated, which for most real strategies, they are.`,
    answer: `The jackknife recomputes the Sharpe ratio n times, leaving out one observation each time, and uses the spread across those n estimates to approximate the standard error -- far cheaper than thousands of bootstrap resamples. It's an acceptable quick substitute when returns are close to i.i.d., but it assumes removing one point doesn't disturb dependence between the rest, which fails under autocorrelation -- exactly where a block bootstrap, not the jackknife, is the right tool.`,
    python: `import numpy as np

rng = np.random.default_rng(7)
returns = rng.normal(0.0004, 0.01, 250)

def sharpe(r: np.ndarray) -> float:
    return r.mean() / r.std(ddof=1) * np.sqrt(252)

n = len(returns)
full_sharpe = sharpe(returns)

# leave-one-out: recompute Sharpe n times, each time dropping exactly one day
jackknife_estimates = np.array([
    sharpe(np.delete(returns, i)) for i in range(n)
])

# standard jackknife standard-error formula for a statistic estimated this way
jk_mean = jackknife_estimates.mean()
jackknife_se = np.sqrt((n - 1) / n * np.sum((jackknife_estimates - jk_mean) ** 2))

print(round(full_sharpe, 3), round(jackknife_se, 4))`,
    trap: `Running the jackknife on an autocorrelated return series and trusting its standard error at face value -- leave-one-out resampling doesn't account for dependence between neighboring observations, so it understates uncertainty in exactly the same direction, and for the same underlying reason, as an i.i.d. bootstrap would on autocorrelated data.`,
    followUp: `Your jackknife standard error and a full i.i.d. bootstrap's standard error come out nearly identical on this series. Does that agreement tell you the returns are safely close to independent, or could both methods be wrong in the same direction for the same reason?`,
  },
  {
    id: "qr-stats-20261019-benjamini-hochberg-fdr-vs-bonferroni",
    module: "stats",
    title: "Benjamini-Hochberg false discovery rate vs Bonferroni when screening hundreds of signals",
    difficulty: "hard",
    question: `You've screened 200 candidate signals and want to flag which ones have a statistically significant IC without being so conservative that you throw out everything. A teammate suggests Bonferroni correction; another suggests Benjamini-Hochberg. What's the actual difference in what each one controls, and why does it matter which one you pick at this scale?`,
    thinking: `Bonferroni controls the family-wise error rate: the probability of making even ONE false-positive mistake across all 200 tests, achieved by dividing your significance threshold by the number of tests -- an extremely conservative bar, because it's guaranteeing essentially zero false positives rather than a reasonable proportion of them. Benjamini-Hochberg instead controls the false discovery rate: the expected PROPORTION of your flagged signals that are false positives, a fundamentally more useful question when screening a large candidate pool you plan to investigate further anyway -- you're fine tolerating, say, 5% of flagged signals being noise, as long as you know that going in, rather than demanding that almost none of the 200 individual tests ever falsely trips. For quant signal screening specifically, where the downstream step is "investigate what gets flagged," BH's FDR control is almost always the better match, and Bonferroni's family-wise guarantee ends up rejecting almost everything, including real signals, once the candidate count reaches the hundreds.`,
    answer: `Bonferroni controls the family-wise error rate -- the chance of even one false positive across all 200 tests -- by dividing alpha by 200, which gets extremely conservative as the candidate count grows. Benjamini-Hochberg controls the false discovery rate instead -- the expected proportion of flagged signals that are false positives -- which is the more useful target when screening many candidates you'll vet further anyway. At this scale BH typically flags more real signals at the same tolerable error rate; Bonferroni tends to reject almost everything once the candidate count is in the hundreds.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(11)
n_signals = 200
# 20 signals carry a real small IC; the other 180 are pure noise
true_ic = np.where(np.arange(n_signals) < 20, 0.05, 0.0)
se = 0.04  # standard error of each IC estimate, same for all for simplicity
sample_ic = true_ic + rng.normal(0, se, n_signals)

z_scores = sample_ic / se
p_values = 2 * (1 - stats.norm.cdf(np.abs(z_scores)))

alpha = 0.05
bonferroni_flags = (p_values <= alpha / n_signals).sum()

# Benjamini-Hochberg: sort p-values, find the largest rank k where
# p(k) <= (k / n_signals) * alpha, then flag everything up to that rank
sorted_p = np.sort(p_values)
ranks = np.arange(1, n_signals + 1)
below_bh_line = sorted_p <= (ranks / n_signals) * alpha
bh_flags = below_bh_line.nonzero()[0].max() + 1 if below_bh_line.any() else 0

print(bonferroni_flags, bh_flags)
# Bonferroni typically flags noticeably fewer signals than BH at this pool size`,
    trap: `Applying either correction only to the handful of signals that already looked promising in a first pass, rather than to the full original candidate count you actually screened -- if you tried 200 and only correct across the 15 that survived an initial eyeball filter, you've thrown away the true multiple-testing burden and both corrections will understate it.`,
    followUp: `Many of your 200 candidate signals are variations on the same underlying idea (slightly different lookback windows on a similar momentum formula) and are highly correlated with each other. Does that correlation make Bonferroni's correction too conservative, too liberal, or does it not change which correction is more appropriate?`,
  },
  {
    id: "qr-stats-20261020-fama-macbeth-two-pass-averaging",
    module: "stats",
    title: "Fama-MacBeth two-pass regression: why averaging monthly coefficients fixes the standard error, not just running them monthly",
    difficulty: "hard",
    question: `You want to estimate the premium the market pays for a characteristic (say, a value factor) across your universe over a 10-year panel. A teammate suggests just pooling every (stock, month) observation into one giant cross-sectional regression. You suggest Fama-MacBeth instead -- running a separate cross-sectional regression each month, then averaging the monthly coefficients. Why does the averaging approach matter here, not just the running of monthly regressions?`,
    thinking: `Pooling every (stock, month) observation into a single regression implicitly treats each row as independent, but residuals for different stocks in the SAME month are usually correlated with each other -- they all share that month's macro or market-wide shock. A pooled OLS standard error computed under the i.i.d. assumption badly understates the truth because of this within-month correlation, inflating t-stats on the factor premium. Fama-MacBeth's second pass -- averaging the monthly premium estimates and computing the standard error from the across-month VARIATION of those estimates -- converts the hard problem (within-month cross-sectional correlation) into an easier one (across-month variation), because each month contributes exactly ONE data point to the final average, not one per stock. It's the averaging step, not merely running separate monthly regressions, that does this conversion.`,
    answer: `Pooling treats every stock-month as an independent observation, but stocks in the same month share a common macro shock, so pooled OLS standard errors understate the truth and inflate the premium's t-stat. Fama-MacBeth's second pass -- averaging the monthly cross-sectional coefficients and computing the standard error from how much those monthly estimates vary across months -- converts the hard problem (within-month cross-sectional correlation) into an easier one (across-month variation, where each month contributes exactly one estimate to the average, not one per stock), which is a legitimate fix only because of how the averaging treats each month as a single unit of information.`,
    python: `import numpy as np

rng = np.random.default_rng(4)
n_months, n_stocks = 120, 200

true_premium = 0.003
monthly_premiums = []

for month in range(n_months):
    characteristic = rng.normal(0, 1, n_stocks)
    # a shared monthly shock hits every stock's return THIS month --
    # the thing pooled OLS's i.i.d. assumption ignores
    monthly_shock = rng.normal(0, 0.02)
    idio = rng.normal(0, 0.03, n_stocks)
    ret = true_premium * characteristic + monthly_shock + idio

    # pass 1: one cross-sectional regression for THIS month only
    beta = np.polyfit(characteristic, ret, 1)[0]
    monthly_premiums.append(beta)

monthly_premiums = np.array(monthly_premiums)

# pass 2: average the monthly estimates, get SE from their ACROSS-MONTH spread --
# each month contributes exactly one number here, not one per stock
fm_premium = monthly_premiums.mean()
fm_se = monthly_premiums.std(ddof=1) / np.sqrt(n_months)

print(round(fm_premium, 5), round(fm_se, 5))
print("t-stat:", round(fm_premium / fm_se, 2))`,
    trap: `Running the monthly regressions correctly but then computing the final standard error from the POOLED residuals across all stock-months combined, rather than from the across-month variation of the monthly coefficient estimates themselves -- that mistake throws away the entire point of the two-pass procedure and reintroduces the same understated-SE problem Fama-MacBeth was built to fix.`,
    followUp: `Your characteristic itself is highly persistent -- a stock's value score this month is very similar to last month's. Does that make the monthly premium ESTIMATES (the time series you're averaging in pass two) autocorrelated, and if so, does the simple std(ddof=1)/sqrt(n_months) standard error above still hold up?`,
  },
  {
    id: "qr-stats-20261021-paired-vs-unpaired-execution-comparison",
    module: "stats",
    title: "Comparing a new execution algo against the old one: a paired same-day test has far more power than a before/after comparison",
    difficulty: "core",
    question: `You ran the old execution algorithm for three months, then switched to a new one for the next three months, and want to know if the new algo's average slippage is really lower. A two-sample t-test on the two periods' daily slippage comes back insignificant. Before concluding there's no improvement, what's wrong with the setup itself?`,
    thinking: `Comparing two different TIME PERIODS confounds the algo change with everything else that also changed between those months -- volatility regime, which names got traded, overall market liquidity -- and all of that adds variance to BOTH samples that has nothing to do with the algo, diluting the test's power to detect a real but modest improvement. The much stronger design is PAIRED: run both algos under the same conditions, whether via true randomized A/B splitting of orders on the same day or by replaying the same historical order flow through both in simulation, then test the PAIRED DIFFERENCES rather than the two raw samples independently. Pairing cancels the shared day-to-day noise, since today's volatility affects both algos' slippage roughly the same way, leaving a much tighter signal on the actual algo-to-algo gap -- the same logic behind a paired t-test or common-random-numbers variance reduction. A sequential before/after rollout with no paired or randomized structure is nearly the weakest design available for detecting a real but modest effect.`,
    answer: `A before/after comparison across two calendar periods confounds the algo switch with everything else that changed in the market meanwhile, inflating variance in both samples and burying a real but modest improvement. A paired design -- same days, same orders, split or simulated under both algos -- cancels the shared day-to-day noise and tests only the paired differences, which is a far more powerful comparison for the same amount of data.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
n = 60

# shared daily noise (volatility regime) affects both algos' slippage the same way
daily_noise = rng.normal(0, 5, n)
old_algo = 10 + daily_noise + rng.normal(0, 1, n)
new_algo = 9 + daily_noise + rng.normal(0, 1, n)   # genuine 1bp improvement

# unpaired: treats them as two independent samples, loses the shared-noise cancellation
t_unpaired, p_unpaired = stats.ttest_ind(old_algo, new_algo)
# paired: tests the day-by-day differences directly
t_paired, p_paired = stats.ttest_rel(old_algo, new_algo)

print(round(p_unpaired, 4), round(p_paired, 4))
# the paired test's p-value is dramatically smaller for the identical underlying effect`,
    trap: `Concluding from an insignificant unpaired test that the new algo "doesn't actually help," when the test design itself had very little power to detect anything but a huge effect -- a null result from a low-power unpaired comparison is not evidence of no effect.`,
    followUp: `True random A/B splitting of order flow between the two algos, live, isn't always operationally possible. If you instead replay the SAME historical order flow through a simulator under both algos, what new assumption does that introduce that a live randomized split wouldn't have had?`,
  },
  {
    id: "qr-stats-20261022-leave-one-out-ic-stability",
    module: "stats",
    title: "Leave-one-out stability check: is your IC driven by the whole cross-section, or by one or two extreme names?",
    difficulty: "core",
    question: `Your signal posts a monthly cross-sectional IC of 0.08 across 50 names, which looks solid. Before you believe it, what's a quick diagnostic to check whether that number is genuinely broad-based, and what would make you distrust it?`,
    thinking: `An IC (information coefficient -- the correlation between a signal and the forward return it's trying to predict, across names at a point in time) is a single summary statistic computed over the whole cross-section, and a single summary statistic can be quietly dominated by a small number of extreme observations, especially with only 50 names and fat-tailed returns. The cheap diagnostic is a leave-one-out sweep: recompute the IC 50 times, each time dropping exactly one name, and look at how much the number moves. If the IC barely budges no matter which single name you remove, the signal's predictive power is broad-based across the cross-section, which is what you want to see. If dropping one particular name collapses the IC from 0.08 to something near zero, your headline number was never really about 50 names having a shared relationship -- it was one name with an extreme return and a large signal value acting like a single influential outlier dragging a correlation coefficient around, the same failure mode as an outlier dominating an OLS slope. This is a five-minute check worth running before reporting any cross-sectional IC on a modest-sized universe.`,
    answer: `Recompute the IC 50 times, leaving out one name each time, and look at the spread of the resulting 50 values. A healthy, broad-based signal barely moves regardless of which name you drop. If removing one specific name collapses the IC toward zero, the headline 0.08 was being driven by a single extreme observation, not a genuine cross-sectional relationship, and shouldn't be trusted at face value.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 50
signal = rng.normal(0, 1, n)
fwd_return = 0.05 * signal + rng.normal(0, 1, n)

# inject one extreme name that will dominate the correlation on its own
signal[0], fwd_return[0] = 5.0, 4.5

full_ic = np.corrcoef(signal, fwd_return)[0, 1]

# leave-one-out: drop each name once, recompute IC each time
loo_ics = []
for i in range(n):
    mask = np.arange(n) != i
    loo_ics.append(np.corrcoef(signal[mask], fwd_return[mask])[0, 1])

loo_ics = pd.Series(loo_ics)
print(round(full_ic, 3))              # looks solid including the extreme name
print(round(loo_ics.iloc[0], 3))      # IC once name 0 (the outlier) is dropped
print(round(loo_ics.drop(0).std(), 4))  # how stable the IC is across every OTHER drop`,
    trap: `Looking only at the full-sample IC and the Newey-West t-stat and concluding the signal is significant -- a standard error correction fixes autocorrelation across TIME, it says nothing about a single cross-sectional observation dominating the result at any ONE point in time.`,
    followUp: `If the leave-one-out sweep shows the IC is stable across every single-name drop, but collapses when you drop a specific PAIR of names together, what would that tell you that single-name leave-one-out couldn't catch?`,
  },
  {
    id: "qr-stats-20261023-sequential-retesting-single-signal-inflates-false-positive",
    module: "stats",
    title: "Re-running the same single signal's IC test every month as new data arrives inflates the false-positive rate just like testing many different signals does",
    difficulty: "hard",
    question: `You have one candidate signal. Instead of testing its IC once on a fixed historical sample, you re-run the significance test every month as new data rolls in, and you plan to greenlight the signal the first month its p-value crosses 0.05. Six months in, it crosses. Is that a valid discovery? Why does testing the SAME signal repeatedly over time create the same statistical problem as testing many DIFFERENT signals once?`,
    thinking: `Both situations share the same underlying mechanism: you're giving chance MANY opportunities to produce a false positive and keeping the result only if one of them does. Testing 20 unrelated signals once each and testing 1 signal on 20 successive monthly looks are both "20 chances for a 5%-probability event to happen at least once" -- and under the null, the probability that AT LEAST ONE of several looks crosses a 0.05 threshold is much higher than 5%, climbing toward 1 minus (0.95)^looks for independent looks, and staying elevated even when the looks are correlated (as monthly re-tests on overlapping, growing samples are). The fact that it's "the same signal" doesn't protect you -- what inflates the false-positive rate is the number of independent chances the null gets to fool you, and stopping the moment you see a crossing (optional stopping) is exactly that mechanism in its most tempting form. The fix is to either pre-register a single evaluation date and test once, or use a sequential-testing framework (alpha-spending boundaries like O'Brien-Fleming or Pocock) that explicitly budgets significance across the planned number of looks so the overall false-positive rate stays at 5%, not something far higher.`,
    answer: `No -- stopping at the first crossing is optional stopping, and it inflates the false-positive rate the same way testing many independent signals does: each monthly look is another chance for noise alone to cross 0.05, so the probability that SOME look crosses it is well above 5% even though each individual look used a correctly-sized 5% test. The fix is to pre-register one evaluation date and test once, or use a sequential testing procedure (an alpha-spending boundary) that budgets significance across the planned number of looks so the total false-positive rate stays at the intended level.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(7)
n_sims = 5000
n_months = 6
base_n = 60   # observations in the first look; each later look adds more

false_positive_single_look = 0
false_positive_any_look = 0

for _ in range(n_sims):
    # under the null: signal and forward return are genuinely unrelated
    signal = rng.normal(size=base_n + n_months * 10)
    fwd_ret = rng.normal(size=base_n + n_months * 10)

    crossed_at_some_point = False
    for month in range(n_months):
        n = base_n + month * 10   # growing sample as "new data" accumulates
        ic, _ = stats.pearsonr(signal[:n], fwd_ret[:n])
        t_stat = ic * np.sqrt(n - 2) / np.sqrt(1 - ic**2)
        p_value = 2 * (1 - stats.t.cdf(abs(t_stat), df=n - 2))
        if month == n_months - 1 and p_value < 0.05:
            false_positive_single_look += 1   # testing ONLY the final month, once
        if p_value < 0.05:
            crossed_at_some_point = True
    if crossed_at_some_point:
        false_positive_any_look += 1          # stopping at the FIRST crossing

print(false_positive_single_look / n_sims)   # close to 0.05, as designed
print(false_positive_any_look / n_sims)      # noticeably higher than 0.05`,
    trap: `Treating "I only ever looked at ONE signal" as proof you're immune to multiple-comparisons inflation -- the relevant count isn't how many signals you tested, it's how many independent chances the null got to produce a false positive, and repeated looks over time at one signal supply exactly that.`,
    followUp: `If your six monthly samples all heavily overlap (month 6's data contains month 1's data as a subset), does that make the inflation better or worse than if each month's test used a fresh, non-overlapping sample?`,
  },
  {
    id: "qr-stats-20261024-preregistered-vs-datamined-hypothesis-correction",
    module: "stats",
    title: "A hypothesis you formed BEFORE looking at the data needs no multiple-testing correction; one you found BY looking at the data always does -- the distinction matters more than which test you run",
    difficulty: "hard",
    question: `A colleague tests a single signal's IC, gets a t-stat that clears the usual 2.0 bar, and argues no multiple-testing correction is needed because they "only tested one thing." Is that defensible?`,
    thinking: `Whether a correction is owed depends on the search process that produced the hypothesis being tested, not on how many hypotheses happen to appear in the final writeup. If the signal was specified in advance -- from theory, from a prior published result, from a different, unrelated dataset -- and tested exactly once against fresh data, a single test genuinely has a 5% false-positive rate and no correction is owed. But if that signal is the survivor of browsing dozens of candidate transformations, lookback windows, or universes and reporting only the one that looked best, the fact that the writeup shows just one t-stat is irrelevant -- the effective number of trials is however many were actually tried, seen or unseen, and the correction has to account for all of them, not just the one that got written up. The honest test isn't "how many numbers are in this slide," it's "could I have ended up testing a different signal instead, and would I have reported it the same way if it had failed."`,
    answer: `It's defensible only if the signal was genuinely specified before any data snooping -- from theory or a prior independent result -- and tested exactly once. If it instead survived informal screening of several candidate variants (different windows, transforms, universes) with only the winner written up, the real number of trials is however many were tried, and a correction (Bonferroni, Benjamini-Hochberg, or a deflated Sharpe/IC adjustment) is owed regardless of how clean the final single-number writeup looks.`,
    trap: `Equating "the final report only shows one test" with "only one test was performed" -- the correction is owed for the number of hypotheses actually explored during development, including every discarded variant, not for the number that survive into the slide deck.`,
    followUp: `If you can't reconstruct exactly how many variants were tried because the search was informal and undocumented, how would you estimate a reasonable multiple-testing penalty rather than defaulting to either extreme -- none, or an unknowably large number?`,
  },
  {
    id: "qr-stats-20261025-adf-stationarity-before-regression",
    module: "stats",
    title: "Augmented Dickey-Fuller test: checking stationarity before trusting a regression between two price levels",
    difficulty: "hard",
    question: `Before running a linear regression of one stock's price level on another's to estimate a hedge ratio for a pairs trade, a colleague suggests running an ADF test on each price series first. Why does that matter, and what exactly does a failure to reject the ADF null tell you?`,
    thinking: `Two independent non-stationary (unit-root) series -- e.g. random walks -- will very often show a spuriously high R^2 and significant-looking regression coefficient purely because both series trend, even with zero true economic relationship. This is the classic spurious-regression result (Granger-Newbold): running OLS on two I(1) series in LEVELS without first checking for cointegration can manufacture an arbitrarily "significant" relationship out of pure noise. The ADF test's null hypothesis is that a series has a unit root (is non-stationary); failing to reject it (a large p-value) means you can't rule out that the series is a random walk, which is exactly the setup where a naive levels-on-levels regression is dangerous. The right sequence for a pairs trade: confirm each price series individually looks non-stationary (expected for prices), then test whether the RESIDUAL of the regression is stationary (Engle-Granger) -- that residual being stationary, not the regression's R^2 or t-stat, is what actually certifies a genuine cointegrating relationship rather than a coincidence.`,
    answer: `Two non-stationary (unit-root) price series regressed in levels can produce a spuriously significant relationship -- high R^2 and tight t-stats -- purely because both trend, with no real economic link (Granger-Newbold's spurious regression result). Failing to reject the ADF null means you can't rule out a unit root, which is the setup where that danger applies. The actual fix for a pairs trade is Engle-Granger: run the regression anyway, then ADF-test the RESIDUAL -- if the residual is stationary, the levels regression is a genuine cointegrating relationship, not a coincidence.`,
    python: `import numpy as np
from statsmodels.tsa.stattools import adfuller
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 1000

# two INDEPENDENT random walks -- no real relationship between them whatsoever
walk_a = np.cumsum(rng.normal(size=n))
walk_b = np.cumsum(rng.normal(size=n))

# ADF on each: a large p-value means "fail to reject unit root" -- consistent with a random walk
p_value_a = adfuller(walk_a)[1]
p_value_b = adfuller(walk_b)[1]
print(round(p_value_a, 3), round(p_value_b, 3))   # both typically well above 0.05

# naive levels-on-levels OLS between two unrelated random walks still often looks "significant"
model = sm.OLS(walk_a, sm.add_constant(walk_b)).fit()
print(round(model.rsquared, 3), round(model.pvalues[1], 4))   # can look convincing -- it's spurious

# Engle-Granger step 2: the test that actually matters -- is the RESIDUAL stationary?
residual = walk_a - model.predict(sm.add_constant(walk_b))
residual_p_value = adfuller(residual)[1]
print(round(residual_p_value, 3))   # also large here -- correctly flags NO genuine cointegration`,
    trap: `Treating a high R^2 and a significant t-stat on the levels regression itself as evidence of a real relationship -- those statistics are exactly what spurious regression between two unrelated unit-root series produces, and only the residual's own stationarity test actually discriminates a genuine cointegrating pair from pure coincidence.`,
    followUp: `If the ADF test on each individual price series rejects the unit-root null (looks stationary on its own), does that change which test you'd run next, and why might that itself be suspicious for a raw, un-adjusted equity price series?`,
  },
  {
    id: "qr-stats-20261026-overlapping-ci-fallacy",
    module: "stats",
    title: "Overlapping confidence intervals don't mean two signals' ICs aren't significantly different",
    difficulty: "hard",
    question: `Signal A has a mean daily IC of 0.030 with a 95% confidence interval of [0.010, 0.050]. Signal B has a mean daily IC of 0.045 with a 95% CI of [0.025, 0.065]. The intervals overlap. Can you conclude the two signals' true ICs are not significantly different?`,
    thinking: `This is one of the most common statistical traps in applied work: whether two individual confidence intervals overlap is NOT equivalent to a hypothesis test on their difference, and the gap between the two gets wider the more correlated the two underlying series are. Signal A and Signal B's daily IC series are computed on the same dates and often the same underlying returns, so they're highly correlated day to day -- when A has a good week, B typically does too, since both are reacting to the same market. That positive correlation means the variance of (IC_B minus IC_A) is much smaller than the sum of each one's individual variance would suggest, because their noise partially cancels out. The overlap-of-individual-CIs heuristic implicitly assumes independence and ignores that cancellation, so it is systematically too conservative here -- it will say "not significant" far more often than a proper paired test on the actual day-by-day differences would. Always test the difference series directly when the two things being compared share the same sampling dates.`,
    answer: `No -- overlapping individual confidence intervals do not imply the difference is insignificant, and that heuristic is especially misleading here because both ICs are computed on the same dates and are therefore correlated, not independent. Compute the day-by-day difference series (IC_B minus IC_A) and run a one-sample test on THAT series directly. Because the two signals' noise is correlated and partially cancels in the difference, a paired test is usually far more powerful than the overlapping-CI check suggests, and can find significance even when the two individual intervals overlap substantially.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
n_days = 500

# simulate two signals' daily IC series sharing a common market-wide noise component --
# this is what makes them correlated, not independent, day to day
common_noise = rng.normal(0, 0.05, n_days)
ic_a = 0.030 + common_noise + rng.normal(0, 0.02, n_days)
ic_b = 0.045 + common_noise + rng.normal(0, 0.02, n_days)

# WRONG mental model: eyeballing whether each signal's own 95% CI overlaps the other's
ci_a = stats.t.interval(0.95, n_days - 1, loc=ic_a.mean(), scale=stats.sem(ic_a))
ci_b = stats.t.interval(0.95, n_days - 1, loc=ic_b.mean(), scale=stats.sem(ic_b))
print(ci_a, ci_b)   # these can overlap even when the paired test below is highly significant

# RIGHT: test the paired difference series directly -- correlated noise cancels here,
# which is exactly why this test has far more power than the overlap heuristic suggests
diff = ic_b - ic_a
t_stat, p_value = stats.ttest_1samp(diff, popmean=0.0)
print(round(diff.mean(), 4), round(p_value, 6))`,
    trap: `Using the overlapping-CI heuristic as a shortcut to avoid computing the paired difference series -- it isn't a valid substitute for a real hypothesis test even under independence, and it becomes actively misleading in the correlated case that is the norm, not the exception, for two signals evaluated on the same market history.`,
    followUp: `If Signal A and Signal B are evaluated on partially different date ranges (B's history starts two years later), does the paired-difference approach still apply directly, or do you need to restrict to the overlapping window first?`,
  },
  {
    id: "qr-stats-20261027-whites-reality-check-max-sharpe-null",
    module: "stats",
    title: "White's Reality Check: bootstrapping the MAX Sharpe ratio across many candidate strategies, not testing the winner in isolation",
    difficulty: "hard",
    question: `You backtested 200 variants of a signal (different lookback windows, different universes) and the best one has a Sharpe of 1.8 with a p-value of 0.01 against the usual null of zero mean return. Your manager asks: is that p-value actually meaningful, given you tried 200 things? What test accounts for this correctly, and how does it differ from just Bonferroni-correcting the single best p-value?`,
    thinking: `The naive p-value answers the wrong question -- it's the probability of seeing that Sharpe if that ONE strategy had zero true alpha, but you didn't pick that strategy in advance, you picked the best of 200 after seeing all of them. The right null concerns the MAXIMUM of 200 correlated test statistics, not any single one. Bonferroni (multiplying the p-value by 200) is a conservative fix, but it assumes the 200 tests are independent, which they almost never are -- adjacent lookback windows on the same underlying signal are highly correlated, so Bonferroni overcorrects and throws away real power. White's Reality Check (and Hansen's refinement, the SPA test) instead bootstraps the actual joint distribution of all 200 strategies' returns together, preserving their correlation structure, and asks how often the bootstrapped maximum Sharpe across the whole family exceeds what you observed.`,
    answer: `The naive p-value tests one strategy against a null where you picked it before looking at any data; you didn't -- you picked the best of 200 after seeing all of them, so the relevant null concerns the maximum of 200 correlated test statistics. White's Reality Check (or Hansen's SPA test) handles this correctly by block-bootstrapping all 200 strategies' return series together, preserving their correlation, and checking how often the bootstrapped maximum Sharpe exceeds the one you observed. Bonferroni is a cruder substitute that assumes independence across trials, which overcorrects for signals built on correlated variants of the same idea.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_days, n_strategies = 1000, 200

# simulate 200 candidate strategies' daily returns -- true alpha is zero for
# all of them, but variants of the same signal are correlated with each other
base_noise = rng.normal(0, 0.01, n_days)
returns = np.array([
    0.6 * base_noise + 0.4 * rng.normal(0, 0.01, n_days)
    for _ in range(n_strategies)
])

def sharpe(r: np.ndarray) -> float:
    return r.mean() / r.std(ddof=1) * np.sqrt(252)

observed_best = max(sharpe(r) for r in returns)

# block bootstrap: resample BLOCKS of days (preserves autocorrelation within a
# strategy) using the SAME resampled day-indices for every strategy at once
# (preserves the cross-strategy correlation structure)
n_boot, block = 500, 20
boot_max_sharpes = []
for _ in range(n_boot):
    starts = rng.integers(0, n_days - block, size=n_days // block)
    idx = np.concatenate([np.arange(s, s + block) for s in starts])
    boot_max_sharpes.append(max(sharpe(r[idx]) for r in returns))

p_value = np.mean(np.array(boot_max_sharpes) >= observed_best)
print(round(p_value, 3))  # the Reality-Check-adjusted p-value for the BEST strategy`,
    trap: `Reporting the single best strategy's naive p-value (or even a Bonferroni-corrected one) to a PM without disclosing how many variants were tried -- Bonferroni with the WRONG trial count (e.g., only counting "final candidates" and not every variant actually run) still understates the true multiple-testing burden.`,
    followUp: `How does Hansen's SPA test improve on White's original Reality Check, and why does it matter that SPA only bootstraps under strategies that are "close to the boundary" of zero alpha?`,
  },
  {
    id: "qr-stats-20261028-minimum-detectable-ic-power-given-backtest-length",
    module: "stats",
    title:
      "A backtest that fails to reach significance isn't necessarily evidence the signal has no edge -- it might just be underpowered for the true IC size and sample length you have",
    difficulty: "hard",
    question: `Your signal's daily IC over a 2-year backtest averages 0.015 with a Newey-West t-stat of 1.3 -- not significant at the usual 2.0 bar. Your manager asks whether this signal is dead, or whether the test just didn't have enough data to tell. How do you answer that with a number, not a gut feel?`,
    thinking: `A non-significant result answers "is the IC detectably different from zero at THIS sample size," not "is the true IC zero" -- those are different questions, and conflating them is one of the most common statistical mistakes in applied research. The right tool is a power calculation: given the observed day-to-day volatility of the IC series and the sample length you have, what's the smallest true IC you'd have had, say, 80% power to detect at your significance threshold? If that minimum detectable IC turns out to be, say, 0.025, then an observed IC of 0.015 sitting below it tells you almost nothing -- you were never going to reliably detect an IC that small with this little data, regardless of whether the true edge is 0, 0.01, or 0.02. Conversely, if the minimum detectable IC is 0.008, well below your observed 0.015, then the backtest genuinely had the statistical power to find this signal if it were real, and the non-significant result is more informative -- closer to actual evidence against a meaningful edge, not just an underpowered shrug. The practical lever a quant actually has here is sample length, since minimum detectable effect shrinks roughly with the square root of the effective number of independent observations.`,
    answer: `Run a power calculation rather than just reading the t-stat: given the IC series's day-to-day standard deviation and the number of observations, compute the smallest true IC you'd have had 80% power to detect at your significance bar. If that minimum detectable IC is well above the observed 0.015, the test was underpowered and the non-result is uninformative -- you'd need more data before concluding anything. If the minimum detectable IC is well below 0.015, the backtest had real power and the non-significant result is actual evidence against a meaningful edge.`,
    python: `import numpy as np
from scipy import stats

ic_daily_std = 0.16       # typical day-to-day volatility of a daily IC series
n_days = 504               # 2 years of trading days
alpha = 0.05
power_target = 0.80

# standard error of the mean IC under the usual sqrt(n) scaling
se = ic_daily_std / np.sqrt(n_days)

# minimum detectable effect for a two-sided test at the given alpha and power:
# the true mean needs to clear BOTH the critical value under the null AND leave
# enough room for the power quantile under the alternative
z_alpha = stats.norm.ppf(1 - alpha / 2)
z_power = stats.norm.ppf(power_target)
min_detectable_ic = (z_alpha + z_power) * se

print(round(min_detectable_ic, 4))
# e.g. ~0.025 -- if this exceeds the observed 0.015, the backtest never had enough
# power to reliably find an IC this small, whether or not a real (small) edge exists

print(round(0.015 / se, 2))
# the actual observed t-stat for comparison -- 1.3ish, consistent with the prompt`,
    trap: `Reporting "not significant, therefore no edge" to a PM without ever computing what size of edge the test COULD have detected -- a true answer of "we don't have enough data to tell yet" gets mistakenly reported as "there's nothing here."`,
    followUp: `If the minimum detectable IC calculation says you'd need 4 more years of data to reliably detect an IC this size, and you don't have 4 more years, what's the actual decision-relevant alternative -- widen the cross-section, find a correlated proxy signal with a longer history, or just accept the uncertainty and size the position accordingly?`,
  },
  {
    id: "qr-stats-20261029-multiple-testing-over-lookback-window-grid-search",
    module: "stats",
    title:
      "Trying a signal at ten different lookback windows and reporting the best one's t-stat is the same multiple-testing problem as trying ten different signals -- the window is a trial, not a free dial",
    difficulty: "hard",
    question: `You're not sure whether a mean-reversion signal works best over a 5-day, 10-day, or 20-day lookback, so you backtest it at ten different windows from 5 to 50 days and report the best-performing one's t-stat of 2.6. Your manager points out that's basically the same mistake as testing ten unrelated signals and reporting only the best. Is that fair, and what should you report instead?`,
    thinking: `Window choice is literally another free parameter you searched over -- no different in kind from searching over ten candidate signals. The search itself inflates the chance that SOME window clears a given significance bar purely from noise, even if the true signal has zero edge at every window, because you're implicitly taking a max over ten noisy estimates and reporting only the winner -- exactly the setup White's Reality Check is built for. A naive Bonferroni correction (divide alpha by 10) is directionally right but overly conservative here, because neighboring windows are HIGHLY correlated with each other -- a 5-day and 10-day mean-reversion window are overlapping measurements of basically the same underlying pattern, not ten independent trials, so the true number of independent tests is well below 10. The better tool is to bootstrap the distribution of the MAX statistic across all ten windows jointly, which correctly accounts for the correlation between windows rather than treating them as independent.`,
    answer: `Yes, it's fair -- searching over ten lookback windows and reporting only the best t-stat is exactly the same inflation problem as searching over ten unrelated signals, since you're taking a max over multiple noisy trials either way. A naive Bonferroni correction is directionally right but too conservative here, because neighboring windows are highly correlated (a 5-day and 10-day mean-reversion window measure overlapping, related effects, not ten independent things). The better fix is to bootstrap the distribution of the best t-stat across all ten windows jointly -- the same logic as White's Reality Check for multiple strategies -- and compare the observed best against that, rather than against a single-test critical value.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_days = 1000
windows = range(5, 55, 5)   # ten candidate lookback windows, 5 to 50 days

def best_window_tstat(returns: np.ndarray) -> float:
    tstats = []
    for w in windows:
        # toy mean-reversion signal: negative of the trailing window return
        signal = -np.convolve(returns, np.ones(w) / w, mode="valid")
        pnl = signal[:-1] * returns[w:]
        tstats.append(pnl.mean() / pnl.std(ddof=1) * np.sqrt(252))
    return max(tstats)

# PURE NOISE returns -- the true signal has zero edge at every window, by
# construction, so any apparent significance below is a false positive
real_returns = rng.normal(0, 0.01, n_days)
observed_best = best_window_tstat(real_returns)
print(round(observed_best, 2))
# often clears a naive 2.0 bar purely from searching ten windows on pure noise

# bootstrap the null distribution of the BEST t-stat across all ten windows,
# which correctly captures how correlated neighboring windows are with each other
boot_best = [best_window_tstat(rng.normal(0, 0.01, n_days)) for _ in range(500)]
p_value = np.mean(np.array(boot_best) >= observed_best)
print(round(p_value, 3))
# the correctly multiple-testing-adjusted p-value for the best of ten windows`,
    trap: `Applying a naive Bonferroni correction (alpha / 10) and treating that as rigorous enough -- it's conservative in the wrong direction when windows are highly correlated, and it still isn't the methodologically correct tool for this specific joint-search problem.`,
    followUp: `If instead of ten lookback windows you tried ten different ENTRY signals but kept the window fixed, does the correlation structure between trials typically look more or less correlated than the window-search case, and how would that change how conservative Bonferroni ends up being?`,
  },
  {
    id: "qr-stats-20261031-garden-of-forking-paths-preprocessing-choices",
    module: "stats",
    title: "Choosing a winsorization threshold AFTER seeing its effect on the t-stat is multiple testing, even with no explicit grid search",
    difficulty: "hard",
    question: `A researcher builds one signal, runs it through one backtest, and reports one t-stat of 2.8 -- no explicit search over multiple signals or lookback windows. But along the way they tried winsorizing at the 1st/99th percentile, then at the 2nd/98th, then dropped winsorization entirely for a hard clip instead, picking whichever preprocessing choice gave the cleanest-looking result before finalizing the writeup. Is this still a multiple-testing problem, even though only one "final" signal and one t-stat ever got reported?`,
    thinking: `The core issue with multiple testing isn't "did you report more than one number" -- it's "how many independent chances did the universe get to produce a false positive before you locked in the one you kept." Every preprocessing decision made AFTER seeing how it affects the result -- which winsorization threshold, which outlier rule, which NaN-handling convention -- is a fork in a decision tree, and picking the branch that looks best is mathematically the same operation as picking the best of several explicit signal variants, even though it feels more like "cleaning the data properly" than "searching for significance." This is the "garden of forking paths" framing: the researcher degrees of freedom that inflate false-positive rates aren't just the ones you'd list in a methods section as "signals tested," they're every analytic choice that could plausibly have gone another way and didn't, because you peeked at the outcome first. The honest fix isn't abandoning preprocessing -- it's locking preprocessing choices BEFORE looking at the result (pre-registration), or correcting for the effective number of forks actually taken if you can't avoid peeking.`,
    answer: `Yes -- this is still multiple testing, just hidden inside preprocessing rather than an explicit signal grid. What inflates the false-positive rate is the number of researcher degrees of freedom exercised AFTER seeing the outcome, and "which winsorization or outlier rule gives the best-looking result" is exactly such a choice, even though only one final number got reported. The fix is to lock preprocessing decisions before looking at results (pre-registration) whenever possible, or to explicitly account for how many such choices were actually tried if some amount of peeking already happened.`,
    trap: `Believing multiple-testing corrections only apply when you can point to an explicit list of "signals tried" or "parameters searched" -- a methods section that says "n=1 signal tested" can still hide a garden of forking paths in the data-cleaning steps that happened before that signal was ever run.`,
    followUp: `If a researcher genuinely can't remember how many preprocessing variants they informally tried before settling on one, is there any way to estimate the effective multiple-testing penalty after the fact, or is that information just lost?`,
  },
  {
    id: "qr-stats-20261030-omitted-confound-cross-sectional-regression",
    module: "stats",
    title:
      "A single-factor cross-sectional regression of forward returns on your signal overstates alpha when an obvious confound (market beta) is omitted",
    difficulty: "core",
    question: `You regress next-month return on your value signal, cross-sectionally, across 500 names, and get a significant positive coefficient. Your PM asks: "did you control for beta?" You hadn't. Why does that matter, and what exactly changes if you add it?`,
    thinking: `If your value signal happens to be correlated with beta (cheap stocks often skew toward higher-beta, more cyclical names, or the reverse depending on the period), then in a univariate regression, the signal's coefficient is absorbing BOTH its own true relationship with returns AND whatever the return-beta relationship contributes, in proportion to how correlated signal and beta are. That's textbook omitted variable bias: the univariate coefficient equals the true multivariate coefficient PLUS a bias term that depends on (a) the omitted variable's own effect on returns and (b) the correlation between the omitted variable and your included one. Adding beta as a control doesn't just "clean up" the regression cosmetically -- it can shrink your signal's coefficient toward zero, flip its sign, or leave it basically unchanged, and ALL THREE are informative: a coefficient that survives controlling for beta is a much stronger claim that you've found something beyond "this signal is secretly a leveraged bet on market direction." The deeper point for an interview is recognizing that any single-factor cross-sectional regression is implicitly claiming "no other priced factor is correlated with my signal," and a good quant always asks which obvious confound to control for before trusting the coefficient.`,
    answer: `Omitting beta biases the univariate coefficient by an amount proportional to (beta's own effect on returns) times (the correlation between your signal and beta) -- if value and beta are correlated, part of what you're measuring as "value's alpha" is actually beta's own return relationship leaking through. Adding beta as a control isolates the signal's effect net of market exposure; the coefficient can shrink, flip sign, or barely move, and each outcome tells you something different about whether you found real alpha or a disguised factor bet.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
beta = rng.normal(1.0, 0.3, 500)
value_signal = -0.4 * beta + rng.normal(0, 1, 500)  # cheap names skew higher-beta here
true_alpha_effect = 0.15
fwd_return = true_alpha_effect * value_signal + 0.08 * beta + rng.normal(0, 1, 500)

# univariate: signal's coefficient absorbs part of beta's effect too
X_uni = sm.add_constant(value_signal)
coef_uni = sm.OLS(fwd_return, X_uni).fit().params[1]

# multivariate: net of beta, closer to the TRUE 0.15 effect
X_multi = sm.add_constant(np.column_stack([value_signal, beta]))
coef_multi = sm.OLS(fwd_return, X_multi).fit().params[1]

print(round(coef_uni, 3), round(coef_multi, 3))
# univariate coefficient is inflated relative to the multivariate one`,
    trap: `Treating "the coefficient is still significant after adding beta" as the only thing worth checking -- the MAGNITUDE change matters just as much; a coefficient that drops by half while staying significant is a very different finding from one that's completely unchanged.`,
    followUp: `If instead of controlling for beta in the same regression you neutralized your signal against beta BEFORE computing it (cross-sectionally demeaning within beta buckets), would that give you the same answer as the multivariate regression coefficient, or a subtly different one?`,
  },
  {
    id: "qr-stats-20261101-breusch-pagan-before-robust-se",
    module: "stats",
    title: "Breusch-Pagan: checking you actually need robust standard errors before defaulting to HC3",
    difficulty: "core",
    question: `You're running a cross-sectional regression of forward returns on several factor exposures, and you've gotten in the habit of always requesting HC3 robust standard errors "just to be safe." A colleague asks: how would you actually know, for a given regression, whether that's doing anything versus being cargo-culted boilerplate? What test would you run, and what does it tell you?`,
    thinking: `Robust standard errors exist to fix a specific, testable problem -- heteroskedasticity, meaning the regression residuals' variance isn't constant across observations -- so reaching for HC3 unconditionally skips the step of checking whether that problem is even present for THIS regression. The Breusch-Pagan test formalizes the check: regress the squared residuals from your OLS fit on your regressors, and test whether that auxiliary regression's explanatory power is significantly different from zero via a chi-squared statistic. A significant result means residual variance is systematically related to your regressors -- classic in cross-sectional finance, where large-cap names often have tighter return dispersion than small-caps -- and robust SEs are doing real, necessary work. A non-significant result means OLS's plain SEs were already fine, and HC3 isn't wrong to use, it's just not DOING anything; the interview point is knowing why you're using a tool, not reflexively defaulting to the most conservative one every time.`,
    answer: `Run the Breusch-Pagan test: regress the squared OLS residuals on your regressors and test whether that auxiliary regression explains a significant share of variance. A significant result confirms heteroskedasticity is present and robust SEs are correcting something real, common in cross-sectional return regressions where dispersion differs by market cap. A non-significant result means your plain OLS SEs were already fine, and HC3 was harmless boilerplate rather than a necessary correction -- know which case you're in rather than defaulting blindly.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.api as sm
from statsmodels.stats.diagnostic import het_breuschpagan

np.random.seed(0)
n = 2000
market_cap = np.random.lognormal(mean=8, sigma=1.5, size=n)
beta = np.random.normal(0, 1, n)

# construct residual variance that DEPENDS on market cap -- small caps noisier
noise = np.random.normal(0, 1, n) * (1 / np.log(market_cap))
fwd_return = 0.01 * beta + noise

X = sm.add_constant(pd.DataFrame({"beta": beta, "log_mcap": np.log(market_cap)}))
ols_fit = sm.OLS(fwd_return, X).fit()

lm_stat, lm_pvalue, f_stat, f_pvalue = het_breuschpagan(ols_fit.resid, X)
print(round(lm_pvalue, 4))   # small p-value -- heteroskedasticity confirmed, robust SEs matter here

robust_fit = sm.OLS(fwd_return, X).fit(cov_type="HC3")
print(round(ols_fit.bse["beta"], 4), round(robust_fit.bse["beta"], 4))  # the two SEs now meaningfully differ`,
    trap: `Treating "I used HC3" as inherently more rigorous regardless of context -- when residuals are actually homoskedastic, HC3 SEs converge to roughly the same answer as OLS's own SEs anyway, so the habit isn't wrong, it's just not informative about whether you understood what problem you were solving.`,
    followUp: `Breusch-Pagan assumes the form of heteroskedasticity is linear in the regressors you supply it. If the true variance structure depends on something NOT in your regression, say a sector you didn't include, would the test reliably catch it?`,
  },
  {
    id: "qr-stats-20261102-block-bootstrap-autocorrelated-returns",
    module: "stats",
    title:
      "An IID bootstrap of autocorrelated daily returns understates uncertainty in a Sharpe ratio confidence interval; a block bootstrap fixes it",
    difficulty: "core",
    question: `You want a confidence interval on a strategy's Sharpe ratio, so you bootstrap it: resample daily returns with replacement 10,000 times, recompute Sharpe each time, and take the 2.5th/97.5th percentiles. Your strategy's returns have meaningful day-to-day autocorrelation (a mean-reverting book, slow fills, or overlapping signals). Why does the standard IID bootstrap give you a confidence interval that's too narrow, and what should you do instead?`,
    thinking: `An IID bootstrap's validity rests on the assumption that each resampled observation is exchangeable with every other one independently -- shuffle them in any order and the resample's statistical properties are unchanged. Autocorrelated returns violate that outright: the real data-generating process has memory, so a down day is more likely to be followed by another day with related sign than an IID resample would ever produce, because resampling with replacement one day at a time destroys that dependence structure completely every draw. The practical consequence is that the resampled Sharpe ratios end up LESS variable across the 10,000 draws than the true sampling distribution actually is, because the resampling implicitly assumes more independent pieces of information than the autocorrelated series actually contains -- so the confidence interval comes out too narrow, overstating how precisely you know the Sharpe. The fix is a block bootstrap: resample contiguous BLOCKS of consecutive days, long enough to span the autocorrelation's effective memory, with replacement instead of individual days, preserving the within-block dependence and giving a correctly wider, more honest interval.`,
    answer: `An IID bootstrap resamples one day at a time, which destroys the real autocorrelation structure on every draw and implicitly treats the series as containing more independent information than it actually does -- so the resampled Sharpe ratios vary less across draws than the true sampling distribution does, making the confidence interval too narrow. A block bootstrap, resampling contiguous multi-day blocks with replacement instead of single days, preserves the within-block dependence and gives an honestly wider interval.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1000

# build returns with real autocorrelation (an AR(1) process, not IID noise)
true_returns = np.zeros(n)
for t in range(1, n):
    true_returns[t] = 0.3 * true_returns[t - 1] + rng.normal(0, 0.01)

def sharpe(x):
    return x.mean() / x.std(ddof=1) * np.sqrt(252)

def iid_bootstrap_ci(returns, n_boot=2000):
    boots = [sharpe(rng.choice(returns, size=len(returns), replace=True)) for _ in range(n_boot)]
    return np.percentile(boots, [2.5, 97.5])

def block_bootstrap_ci(returns, block_size=20, n_boot=2000):
    n_blocks = len(returns) // block_size
    boots = []
    for _ in range(n_boot):
        starts = rng.integers(0, len(returns) - block_size, n_blocks)
        resampled = np.concatenate([returns[s:s + block_size] for s in starts])
        boots.append(sharpe(resampled))
    return np.percentile(boots, [2.5, 97.5])

print(iid_bootstrap_ci(true_returns))     # noticeably narrower
print(block_bootstrap_ci(true_returns))   # wider -- honestly reflects the autocorrelation`,
    trap: `Checking only that the bootstrap "runs and gives a reasonable-looking interval" as validation -- a too-narrow interval looks perfectly plausible on its own and only reveals itself as wrong when compared against a method that actually respects the data's dependence structure.`,
    followUp: `How would you choose the block length in a block bootstrap -- too short and it collapses back toward the IID case, too long and you have too few independent blocks to resample from. What diagnostic on the original return series would guide that choice?`,
  },
  {
    id: "qr-stats-20261103-levene-variance-equality",
    module: "stats",
    title:
      "Pooling two strategies' daily returns into one combined volatility estimate assumes they have equal variance -- Levene's test checks that before you average, a t-test for means doesn't",
    difficulty: "hard",
    question: `You want one blended volatility estimate for two sub-strategies that you're about to combine into a single book, so you pool both return series together and take the sample standard deviation of the pooled data. A teammate objects that this implicitly assumes the two strategies have the same variance, and asks how you'd actually check that assumption before pooling. What test would you reach for, and why doesn't a t-test tell you anything about it?`,
    thinking: `A two-sample t-test (even Welch's version) is built to test whether two groups have the same MEAN, and it either assumes equal variances (Student's) or explicitly works around unequal variances without ever stating a conclusion about them (Welch's) -- neither version answers the actual question here, which is about the variances themselves, not the means. Levene's test (or its more robust cousin, Brown-Forsythe, which uses medians instead of means as the center and is less sensitive to non-normality) is specifically built to test equality of variance across groups, by essentially running an ANOVA on the absolute deviations from each group's center rather than on the raw values. If Levene's test rejects equal variance, pooling the raw returns into one combined standard deviation is statistically unjustified -- the pooled number is neither strategy's true volatility, it's some weighted blend that depends on the (arbitrary) relative sample sizes, and a volatility-based sizing decision built on it inherits that error. The fix if variances differ meaningfully is either volatility-scaling each strategy to a common target before combining, or reporting volatilities separately rather than pooling.`,
    answer: `A t-test (even Welch's) tests equality of MEANS, not variances, and doesn't tell you anything about whether pooling is statistically justified for a variance estimate. Levene's test (or Brown-Forsythe, which is more robust to non-normal returns) specifically tests equality of variance across the two groups. If it rejects, the two strategies don't share a common variance, and a single pooled standard deviation is an arbitrary blend that depends on relative sample sizes, not either strategy's true vol -- vol-scale each separately instead of pooling.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)

# two strategies with GENUINELY different volatility (one is twice as vol as the other)
strat_a = rng.normal(0.0005, 0.01, 500)
strat_b = rng.normal(0.0003, 0.02, 500)

# a t-test answers a DIFFERENT question: are the MEANS equal? (not what we care about here)
t_stat, t_pvalue = stats.ttest_ind(strat_a, strat_b, equal_var=False)
print(round(t_pvalue, 4))   # says nothing about variance equality either way

# Levene's test: are the VARIANCES equal? -- the actual question for pooling
levene_stat, levene_pvalue = stats.levene(strat_a, strat_b)
print(round(levene_pvalue, 6))   # tiny p-value -- strongly rejects equal variance here

# pooling anyway gives a number that's neither strategy's true vol
pooled_vol = np.std(np.concatenate([strat_a, strat_b]), ddof=1)
print(round(pooled_vol, 4), round(strat_a.std(ddof=1), 4), round(strat_b.std(ddof=1), 4))`,
    trap: `Running a t-test, seeing it come back with some p-value, and treating "the test passed" as validation for pooling -- a t-test can have any p-value at all while telling you precisely nothing about whether the variances you're about to pool are actually equal.`,
    followUp: `If Levene's test does reject equal variances, and you decide to vol-scale each strategy to a common target before combining, does that fully resolve the issue, or could the two strategies still have meaningfully different return distribution SHAPES (skew, kurtosis) that equal-variance scaling doesn't address?`,
  },
  {
    id: "qr-stats-20261104-lookback-grid-search-multiple-testing",
    module: "stats",
    title: "Grid-searching a lookback window is multiple testing, even with one signal",
    difficulty: "hard",
    question: `You have one momentum signal idea and you're not sure whether to use a 20-day, 60-day, or 120-day lookback, so you backtest everything from 20 to 180 days in steps of 10 and report the Sharpe ratio of whichever lookback did best. Your PM asks whether this counts as "testing multiple signals" and needs a multiple-testing correction, even though you only ever had one signal idea. What do you tell them?`,
    thinking: `Multiple-testing correction cares about how many independent chances you gave yourself to find a good-looking result by luck, not about how many distinct "signal ideas" you can name -- sweeping 17 lookback values and keeping the best Sharpe is exactly as much of a search as backtesting 17 unrelated signals and keeping the best one; both let the maximum of several noisy estimates masquerade as a single clean estimate. The fact that it "feels like one signal" is a framing trick, not a statistical exemption -- the data doesn't know or care that you conceptually think of 20-day and 120-day momentum as "the same idea with a dial turned." The correction doesn't need the full number of distinct hypotheses to be as naive as Bonferroni's n=17, though; because adjacent lookbacks (20-day vs 30-day momentum) are highly correlated with each other, the EFFECTIVE number of independent trials is much smaller than 17, which is exactly the problem deflated-Sharpe-style corrections and White's Reality Check are built to handle properly rather than either ignoring the search entirely or wildly over-penalizing it with a naive Bonferroni count.`,
    answer: `Yes -- the correction is about how many chances you gave yourself to get lucky, not how many conceptually distinct signals you can name. Sweeping 17 correlated lookback values and reporting the best Sharpe is a search just like testing 17 unrelated signals, and needs a multiple-testing correction (deflated Sharpe, White's Reality Check, or similar) rather than a naive "it's one signal so no correction needed." Because adjacent lookbacks are highly correlated, though, a plain Bonferroni count of 17 independent trials would over-penalize it -- the effective number of independent trials is smaller, which is what the more careful correction methods are designed to estimate rather than assume.`,
    python: `import numpy as np

rng = np.random.default_rng(7)
n_days = 1000
daily_vol = 0.01

# simulate a market with NO real momentum signal: pure noise returns
returns = rng.normal(0, daily_vol, n_days)

def sharpe_of_lookback(lookback: int) -> float:
    # a toy "momentum" signal: trade the sign of the trailing lookback-day return
    signal = np.sign(np.convolve(returns, np.ones(lookback), mode="valid"))
    strat_returns = signal * returns[lookback:]
    return strat_returns.mean() / strat_returns.std(ddof=1) * np.sqrt(252)

lookbacks = range(20, 190, 10)
sharpes = {lb: sharpe_of_lookback(lb) for lb in lookbacks}
best_lb = max(sharpes, key=sharpes.get)
print(best_lb, round(sharpes[best_lb], 2))
# a surprisingly large Sharpe out of PURE NOISE, purely from searching 17 correlated lookbacks`,
    trap: `Treating "I only had one signal IDEA" as proof no correction is needed -- the correction tracks degrees of freedom you actually exploited in the search, not how you'd verbally describe the idea afterward.`,
    followUp: `If you'd picked the lookback via a rule decided BEFORE ever touching the data (say, "60 days, because that's roughly one quarter"), would that still need a multiple-testing correction?`,
  },
  {
    id: "qr-stats-20261105-probabilistic-sharpe-ratio-skew-kurtosis",
    module: "stats",
    title: "The Probabilistic Sharpe Ratio: testing whether an observed Sharpe is statistically meaningful without assuming normal returns",
    difficulty: "hard",
    question: `A strategy backtests at a Sharpe ratio of 1.3 over 3 years of daily data. A naive t-stat on the Sharpe, assuming normality, says it's highly significant. But the return distribution has visible negative skew and fat tails -- occasional sharp drawdowns, frequent small gains -- exactly the shape that makes a normal-theory standard error for a Sharpe ratio unreliable. What does the Probabilistic Sharpe Ratio (PSR) framework do differently, and how does it change the conclusion?`,
    thinking: `The textbook standard error of a Sharpe estimate assumes i.i.d. normal returns, but the TRUE variance of that estimator also depends on the distribution's skew and excess kurtosis -- a standard result gives the Sharpe ratio's standard error as a function of n, sample skewness, and kurtosis together, not n alone. Negative skew specifically INFLATES the true standard error relative to the naive normal-theory formula, because a thin-but-long left tail makes the Sharpe estimator noisier than a symmetric distribution with the same mean and variance would -- so the naive t-stat systematically overstates significance exactly for the strategy shape (frequent small gains, occasional large losses) most likely to be dangerously overfit or quietly short volatility in disguise. PSR plugs the sample skew and kurtosis into the corrected standard error and asks "what's the probability the TRUE Sharpe exceeds some benchmark threshold," rather than reporting a point estimate next to an overconfident error bar -- it demands noticeably more data, or a smaller measured edge, before declaring significance for exactly the negatively-skewed strategies that deserve the most skepticism.`,
    answer: `The naive Sharpe t-stat assumes normal returns, but the true standard error of a Sharpe estimate depends on skew and kurtosis too, and negative skew makes the naive standard error too small -- understating uncertainty exactly for strategies with frequent small gains and rare large losses, the pattern most associated with hidden tail risk or overfitting. PSR corrects the standard error using the sample's actual skew and kurtosis and reports the probability the true Sharpe exceeds a chosen benchmark, which for a negatively-skewed 1.3 Sharpe can come out meaningfully less confident than the naive t-stat implied.`,
    python: `import numpy as np
from scipy.stats import norm

def probabilistic_sharpe_ratio(sharpe_hat, skew, kurtosis, n, benchmark=0.0):
    # Lo (2002)-style corrected standard error of the Sharpe estimator,
    # accounting for skew and excess kurtosis rather than assuming normality
    se = np.sqrt(
        (1 - skew * sharpe_hat + (kurtosis - 1) / 4 * sharpe_hat ** 2) / (n - 1)
    )
    z = (sharpe_hat - benchmark) / se
    return norm.cdf(z)

n_days = 756   # 3 years of daily data
sharpe_hat = 1.3 / np.sqrt(252)   # daily Sharpe, before the usual annualization

# a strategy with visible negative skew and fat tails
skew_neg = -1.1
kurtosis_fat = 6.0   # excess kurtosis well above the normal distribution's baseline of 3.0

psr_normal_assumption = probabilistic_sharpe_ratio(sharpe_hat, 0.0, 3.0, n_days)
psr_corrected = probabilistic_sharpe_ratio(sharpe_hat, skew_neg, kurtosis_fat, n_days)

print(round(psr_normal_assumption, 4), round(psr_corrected, 4))
# the skew/kurtosis-corrected probability of a genuinely positive true Sharpe is noticeably lower`,
    trap: `Reporting PSR against a benchmark of zero and treating "PSR above 0.95" as a universal bar for going live -- the right benchmark is whatever minimum Sharpe actually matters for the decision (a capital allocation hurdle, cost of capital), and testing against zero only answers "is this different from doing nothing," a much weaker claim than "is this good enough to fund."`,
    followUp: `If you ran this exact PSR calculation on a strategy with POSITIVE skew instead (rare large gains, frequent small losses -- the opposite shape), would the corrected standard error be larger or smaller than the naive normal-theory one, and what kind of strategy typically has that shape?`,
  },
  {
    id: "qr-stats-20261106-ic-vs-hit-rate-two-skill-summaries",
    module: "stats",
    title: "Information coefficient and hit rate measure different things, and a factor can look great on one and mediocre on the other",
    difficulty: "warmup",
    question: `Your factor has a monthly information coefficient (IC), the Spearman rank correlation between the factor and next-month returns, of 0.05 -- a solid number for a single cross-sectional factor. But when you check the SIMPLE hit rate (fraction of stocks where the factor correctly predicted the sign of next month's return), it's only 51%, barely better than a coin flip. Is the IC number misleading, is the hit rate number misleading, or are they just answering different questions?`,
    thinking: `Both numbers are built from the same predictions but summarize them differently, and the gap is expected, not a bug. The information coefficient measures how well your factor ranks the full cross-section relative to forward returns, rewarding the relative ordering, so even a small, consistently-repeated ranking edge compounds into meaningful correlation over many stocks and months. Hit rate collapses each prediction to a binary right or wrong on sign alone, discarding the ranking and magnitude information: a stock correctly ranked as likely to do relatively well can still post a negative absolute return in a down month, scoring as a miss despite the factor doing its job. A small information coefficient on thousands of stock-months is, by design, a statistically weak but reliable small edge, not a confident sign-prediction tool, so expecting it to also yield a high hit rate applies the wrong yardstick.`,
    answer: `Both numbers are correct, they measure different things. The information coefficient rewards getting the cross-sectional ordering right, and a small, consistent ranking edge compounds into meaningful correlation across many stock-months. Hit rate collapses each prediction to a binary sign call, so a correctly-ranked stock with a negative absolute return in a down month scores as a miss even though the factor worked. Judge a ranking factor on the information coefficient and its stability, not hit rate, which fits a directional signal, not a relative-ranking one.`,
    python: `import numpy as np
from scipy.stats import spearmanr

rng = np.random.default_rng(0)
n = 2000

# simulate a weak but genuine ranking factor: forward return has a small
# positive correlation with the factor, but is dominated by market-wide noise
factor = rng.normal(size=n)
market_move = rng.normal(loc=-0.01, scale=0.05)            # a down month for everyone
idiosyncratic_noise = rng.normal(scale=0.08, size=n)
forward_return = market_move + 0.005 * factor + idiosyncratic_noise

ic, _ = spearmanr(factor, forward_return)
hit_rate = (np.sign(factor) == np.sign(forward_return)).mean()

print("IC:", round(ic, 3))               # ~0.05 -- modest but real ranking skill
print("hit rate:", round(hit_rate, 3))    # ~0.51 -- most stocks are negative this month
# the factor correctly RANKS stocks even though most absolute returns are
# negative, so sign-matching looks weak while the ranking is genuinely working`,
    trap: `Concluding a factor is "broken" because its hit rate is barely above 50%, and deprioritizing a factor that actually has a perfectly reasonable, real IC -- hit rate is the wrong metric to judge a cross-sectional ranking factor by, especially in a month where almost everything moved the same direction.`,
    followUp: `If you computed hit rate not on absolute sign but on whether each stock beat the CROSS-SECTIONAL MEDIAN return that month, would you expect it to track IC more closely than the plain sign-based hit rate does? Why?`,
  },
  {
    id: "qr-stats-20261107-entry-timing-permutation",
    module: "stats",
    title: "Testing whether a strategy's edge comes from entry timing skill or just from being in the market during an uptrend: permuting entry labels, not returns",
    difficulty: "core",
    question: `Your long-only strategy enters and exits a single asset based on a timing signal, and its total return beats buy-and-hold over the backtest period. Before concluding the entry signal has skill, how would you design a permutation test that isolates timing skill specifically, separate from the simple fact that the asset trended up over the period?`,
    thinking: `The usual IC-style permutation test shuffles the SIGNAL values against a fixed set of forward returns, which is the right design when you're testing a cross-sectional ranking signal, but a single-asset market-timing strategy's edge is really a claim about WHEN you were in versus out of the market, not about ranking many names on one date -- so the thing you want to randomize is the set of IN/OUT labels across time, holding the actual realized return path fixed, and compare your strategy's realized return against the distribution of returns from many RANDOM in/out label sequences with the same total time-in-market. If the asset simply trended up all period, most random in/out sequences with similar exposure will also look good, and your strategy's percentile rank among them -- not its raw outperformance over buy-and-hold -- tells you whether the specific TIMING of your entries and exits, as opposed to just being exposed to the asset at all, is doing any real work.`,
    answer: `Generate many synthetic strategies by randomly permuting WHICH days are "in" vs "out", constrained to match your real strategy's total time-in-market, and apply each random in/out path to the same realized price series. Compare your actual strategy's total return against that distribution's percentile rank, not against buy-and-hold directly -- if a strategy with similar market exposure but randomly chosen timing does just as well most of the time, the asset's uptrend is doing the work, not your signal's timing.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(2)
n_days = 500
daily_ret = pd.Series(rng.normal(0.0006, 0.012, n_days))  # asset trending up overall

# your actual strategy's in/out schedule (1 = in market that day)
in_market = pd.Series((rng.random(n_days) < 0.5).astype(int))
strategy_total_ret = (1 + daily_ret * in_market).prod() - 1
time_in_market = int(in_market.sum())

# RIGHT: permute WHICH days are "in", holding total days-in-market fixed,
# to isolate timing skill from simple market exposure
n_perm = 2000
perm_returns = np.empty(n_perm)
days = np.arange(n_days)
for i in range(n_perm):
    chosen = rng.choice(days, size=time_in_market, replace=False)
    mask = np.zeros(n_days)
    mask[chosen] = 1
    perm_returns[i] = (1 + daily_ret * mask).prod() - 1

percentile = (perm_returns < strategy_total_ret).mean()
print("strategy return:", round(strategy_total_ret, 4))
print("percentile among random-timing strategies with same exposure:", round(percentile, 3))
# a percentile near 0.5 means random timing with the same exposure does
# just as well -- the uptrend, not the signal, explains the return`,
    trap: `Comparing the strategy's total return only to buy-and-hold (100% time in market) as the benchmark -- that conflates two different things, how MUCH time you were exposed and WHEN you chose to be exposed, and a strategy with less time in market than buy-and-hold can beat it by pure luck in the timing shuffle even with zero genuine skill.`,
    followUp: `If the asset's daily returns are autocorrelated rather than i.i.d. (a real trending market tends to keep trending day to day), does the simple random permutation above still generate a fair null distribution, or does it need to preserve blocks of consecutive days rather than shuffling individual days independently?`,
  },
  {
    id: "qr-stats-20261108-block-bootstrap-autocorrelated-returns",
    module: "stats",
    title: "Bootstrapping a Sharpe ratio confidence interval by resampling individual daily returns with replacement understates the true uncertainty when returns are autocorrelated",
    difficulty: "hard",
    question: `You bootstrap a 95% confidence interval for a strategy's Sharpe ratio by resampling individual days with replacement 10,000 times and taking percentiles of the resulting Sharpe distribution. Your returns have mild but real day-to-day autocorrelation (partial fills bleeding into the next day, a slow-moving signal). Why does the ordinary i.i.d. bootstrap give you a confidence interval that's too narrow here, and what do you do instead?`,
    thinking: `The i.i.d. bootstrap's validity rests on each resampled unit being exchangeable and independent of its neighbors -- shuffling individual days with replacement destroys any day-to-day dependence in the ORIGINAL series, so every bootstrap replicate looks like a genuinely independent sequence even though the real data isn't, which understates the true sampling variance of anything computed from the dependent series (including an annualized Sharpe, which already assumes i.i.d. daily returns to justify its sqrt(252) scaling) and produces overconfident, too-narrow intervals. The fix is a block bootstrap: resample contiguous BLOCKS of consecutive days with replacement instead of single days, which preserves the local autocorrelation structure within each block while still allowing resampling across time, giving a CI that reflects the extra uncertainty the dependence actually introduces.`,
    answer: `Autocorrelation means consecutive days carry overlapping information, so resampling individual days destroys that dependence and produces replicates that understate how much a dependent series can actually wander, giving a falsely tight CI. Use a block bootstrap (resampling contiguous chunks of days, or the stationary bootstrap's random block lengths) instead of single days to preserve the local dependence structure and get a more honest, wider interval.`,
    python: `import numpy as np

rng = np.random.default_rng(7)
n = 1000
noise = rng.normal(0, 0.01, n)
# inject mild autocorrelation: each day's return partly echoes yesterday's
returns = np.empty(n)
returns[0] = noise[0]
for t in range(1, n):
    returns[t] = 0.3 * returns[t - 1] + noise[t]

def sharpe(x):
    return x.mean() / x.std(ddof=1) * np.sqrt(252)

# WRONG: i.i.d. bootstrap resamples individual days, destroying the autocorrelation
iid_boot = np.array([
    sharpe(rng.choice(returns, size=n, replace=True)) for _ in range(2000)
])

# RIGHT: block bootstrap resamples contiguous 20-day chunks, preserving
# the local day-to-day dependence that the i.i.d. version erases
block = 20
n_blocks = n // block
block_boot = np.empty(2000)
for i in range(2000):
    starts = rng.integers(0, n - block, size=n_blocks)
    sample = np.concatenate([returns[s:s + block] for s in starts])
    block_boot[i] = sharpe(sample)

print("iid 95% CI width:  ", np.percentile(iid_boot, 97.5) - np.percentile(iid_boot, 2.5))
print("block 95% CI width:", np.percentile(block_boot, 97.5) - np.percentile(block_boot, 2.5))
# the block bootstrap's interval comes out wider, reflecting the real
# extra uncertainty the autocorrelation introduces`,
    trap: `Thinking the fix is just "use more bootstrap samples" or "use a longer lookback" -- the problem isn't sample count or sample size, it's that the RESAMPLING UNIT itself needs to be large enough to preserve the dependence structure; no amount of extra i.i.d.-style replicates fixes a resampling unit that's too short.`,
    followUp: `How would you choose the block length in practice, and what goes wrong if you pick one much shorter than the data's actual autocorrelation decay length versus much longer?`,
  },
  {
    id: "qr-stats-20261109-spearman-ci-not-fisher-z",
    module: "stats",
    title: "Confidence interval for a rank-IC: Spearman's own standard error, not Pearson's Fisher z-transform plugged in unmodified",
    difficulty: "hard",
    question: `You measured a rank-IC (Spearman correlation between a factor's cross-sectional rank and forward return rank) of 0.05 over 400 independent dates and want a 95% confidence interval. A teammate plugs 0.05 straight into the standard Fisher z-transform formula built for Pearson correlation. What's wrong with that, and what should change?`,
    thinking: `The Fisher z-transform's variance formula, 1/(n-3), is derived assuming the underlying data is bivariate NORMAL and the correlation being transformed is Pearson's -- under that assumption z = atanh(r) is asymptotically normal with exactly that variance. Spearman's rank correlation is itself a Pearson correlation, but computed on RANKS, and ranks are uniformly distributed, not normal, so the asymptotic variance of atanh(rank-IC) isn't 1/(n-3) -- it's closer to 1.06/(n-3) under the usual large-sample approximation, reliably larger than the Pearson case, never equal to it. Using the Pearson formula on a Spearman statistic understates the true standard error and produces a confidence interval that's falsely narrow -- small in absolute terms at these sample sizes, but a real, systematic distortion that compounds if you're chaining it into a trials correction or a significance claim.`,
    answer: `The Fisher z-transform's standard 1/sqrt(n-3) standard error assumes bivariate-normal data and a Pearson correlation; Spearman's rank correlation is computed on ranks (uniformly, not normally distributed), so its asymptotic standard error under the z-transform is larger, roughly 1.06/sqrt(n-3) rather than 1/sqrt(n-3). Plugging a rank-IC straight into the Pearson formula understates the standard error and gives a falsely narrow confidence interval -- use the rank-correlation-adjusted variance (or bootstrap the rank-IC directly) instead.`,
    python: `import numpy as np

rank_ic = 0.05
n = 400
z = np.arctanh(rank_ic)  # Fisher z-transform of the correlation

# WRONG: Pearson's asymptotic standard error, applied to a Spearman statistic
se_pearson_formula = 1 / np.sqrt(n - 3)

# RIGHT: Spearman's asymptotic standard error carries an extra ~1.06 factor
# versus Pearson's, because ranks aren't normally distributed
se_spearman_formula = 1.06 / np.sqrt(n - 3)

ci_pearson = (np.tanh(z - 1.96 * se_pearson_formula), np.tanh(z + 1.96 * se_pearson_formula))
ci_spearman = (np.tanh(z - 1.96 * se_spearman_formula), np.tanh(z + 1.96 * se_spearman_formula))
print("CI using Pearson's SE (too narrow):", np.round(ci_pearson, 4))
print("CI using Spearman's adjusted SE:   ", np.round(ci_spearman, 4))`,
    trap: `Thinking the correction only matters for small samples -- the gap between 1/sqrt(n-3) and 1.06/sqrt(n-3) shrinks in RELATIVE terms as n grows, but never vanishes, and when chained into a trials correction or stacked across many signals, even a small, consistent understatement compounds into materially overstated significance.`,
    followUp: `If instead of the analytic z-transform correction you bootstrapped the rank-IC directly (resampling dates with replacement and recomputing Spearman's correlation each time), would that sidestep the normality assumption entirely, and would you still need a block structure given the dates are stated to be independent here?`,
  },
  {
    id: "qr-stats-20261110-years-needed-halve-ic-ci",
    module: "stats",
    title: "Your IC's 95% confidence interval is twice as wide as you'd like -- how many MORE years of data does halving it actually require",
    difficulty: "core",
    question: `You've measured a factor's IC over 5 years of daily data and its 95% confidence interval comes out wider than you'd like -- specifically, twice as wide. Your PM asks how long you'd need to wait to cut that interval's width in half. What's the actual answer, and why is it not "wait 5 more years"?`,
    thinking: `A confidence interval's width for a mean-like statistic (the IC is essentially an average of daily cross-sectional correlations) scales with the standard error, and standard error scales as 1 over the square root of the effective sample size -- so width is proportional to 1/sqrt(n), not to 1/n. Halving the width means you need the standard error to be half as large, which means you need n to be 4 TIMES as large, not 2 times -- so if 5 years currently gives you n observations, you don't need 10 years (2x), you need roughly 20 years total (4x), which is 15 MORE years beyond what you already have, not 5. This square-root law is exactly why "just collect a bit more data" is deceptively expensive for tightening a noisy IC estimate -- the payoff from additional data shrinks fast, and quadrupling your effective sample size (whether via more calendar time, a broader universe, or a higher-frequency signal) is the real price of halving an interval, which is a useful gut-check number to have ready before promising a PM "a bit more data will clean this up."`,
    answer: `Confidence interval width scales as 1/sqrt(n), not 1/n, so halving the width requires QUADRUPLING the effective sample size, not doubling it. If 5 years currently gives you n observations, you need roughly 4n, i.e. about 20 years total -- 15 more years, not 5. This square-root law is why "just wait a bit longer" rarely delivers the precision gain people expect, and it's worth having that factor-of-4 rule ready before promising a PM that more data alone will tighten a noisy estimate.`,
    python: `import numpy as np

years_current = 5
n_current = years_current * 252  # daily observations, roughly
ci_width_current = 1.0  # normalized -- treat current width as "1 unit"

# width scales as 1/sqrt(n), so to HALVE the width you need 4x the n
n_required = n_current * 4
years_required = n_required / 252

print("current years of data:   ", years_current)
print("years required for half-width:", round(years_required, 1))
print("additional years needed:       ", round(years_required - years_current, 1))

# sanity check the scaling relationship directly
ci_width_at_4x_n = ci_width_current / np.sqrt(4)
print("CI width at 4x the sample size (should be 0.5):", round(ci_width_at_4x_n, 3))`,
    trap: `Answering "10 years" by doubling the calendar time to match the desired 2x reduction in width -- that confuses the scaling of WIDTH (which you want to halve) with the scaling of SAMPLE SIZE (which the width depends on via a square root); the correct quadrupling, not doubling, is the entire point of the question.`,
    followUp: `If instead of waiting for more calendar time you doubled your universe size (covering twice as many tickers each day) while keeping the same number of years, would that quadruple your effective sample size the same way more years would, or does cross-sectional correlation between tickers on the same day limit how much it actually helps?`,
  },
  {
    id: "qr-stats-20261111-bonferroni-vs-fdr-many-factors",
    module: "stats",
    title: "Backtesting 200 candidate factors and picking the best Sharpe: Bonferroni is far more conservative than you want, and Benjamini-Hochberg FDR control is the practical middle ground",
    difficulty: "hard",
    question: `You backtest 200 candidate factors and get a p-value for each one's Sharpe ratio being nonzero. Using the usual alpha=0.05 cutoff on each p-value separately would call about 10 of them "significant" by chance alone. A teammate suggests Bonferroni correction: divide alpha by 200, so only p < 0.00025 counts. What's wrong with reaching for Bonferroni by default here, and what would you use instead?`,
    thinking: `Bonferroni controls the FAMILYWISE error rate -- the probability of even ONE false positive anywhere in the whole batch of 200 tests -- which is an extremely strict standard, and it gets strict proportionally to how many tests you ran, not to how many are actually likely to be real. With 200 genuinely weak candidate factors, Bonferroni can end up rejecting signals that are real but not spuriously strong, because it's defending against the worst case of zero tolerance for any false positive. What you usually actually want when screening a large batch of candidates is to control the FALSE DISCOVERY RATE instead -- the expected fraction of your "significant" calls that are false positives, not the probability of having any false positive at all. Benjamini-Hochberg achieves that by sorting p-values and using a sliding threshold that scales with rank, which is much less conservative than Bonferroni while still giving you a principled, pre-committed rule instead of eyeballing the p-value list.`,
    answer: `Bonferroni controls the probability of ANY false positive across all 200 tests, which makes it extremely conservative and prone to missing real-but-modest factors -- it's the right tool when a single false positive is unacceptable, not when screening a large candidate pool. Benjamini-Hochberg instead controls the expected FALSE DISCOVERY RATE (the fraction of your "significant" calls that are false positives), using a rank-dependent threshold that's much less punishing as the number of tests grows, which is the more practical standard for factor screening.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
# simulate 200 p-values: 20 factors with real (small) signal, 180 pure noise
p_values = np.concatenate([
    rng.beta(0.5, 5, size=20),      # real signal: p-values skew low
    rng.uniform(0, 1, size=180),    # pure noise: p-values uniform
])

alpha = 0.05
bonferroni_cutoff = alpha / len(p_values)
bonferroni_hits = (p_values < bonferroni_cutoff).sum()

# Benjamini-Hochberg: sort ascending, find largest k where p_(k) <= (k/m)*alpha
order = np.argsort(p_values)
sorted_p = p_values[order]
m = len(p_values)
bh_thresholds = (np.arange(1, m + 1) / m) * alpha
below = sorted_p <= bh_thresholds
bh_k = np.max(np.where(below)[0]) + 1 if below.any() else 0  # largest passing rank

print("Bonferroni significant count:", bonferroni_hits)
print("Benjamini-Hochberg significant count:", bh_k)
# BH typically recovers several real factors that Bonferroni's flat, rank-independent cutoff misses`,
    trap: `Treating "FDR control" as simply "a looser version of Bonferroni" and picking it just because it finds more hits -- the two control genuinely different quantities (probability of any false positive vs. expected proportion of false positives among your discoveries), and the right choice depends on how costly a single false positive is to your downstream process, not just on which gives a bigger number.`,
    followUp: `If 20 of your 200 "factors" are actually the same underlying signal computed with slightly different lookback windows, does that violate an assumption either correction method relies on, and which one degrades more gracefully when tests are correlated rather than independent?`,
  },
  {
    id: "qr-stats-20261112-pvalue-misinterpretation",
    module: "stats",
    title: "What a p-value of 0.03 actually means",
    difficulty: "warmup",
    question: `Your backtest gives a factor a p-value of 0.03 on its Sharpe ratio. Walk me through, in plain language, exactly what that 0.03 means -- and what it does NOT mean.`,
    thinking: `Pin down the conditional direction first, because this is where almost everyone slips. A p-value is the probability of seeing data at least this extreme GIVEN the null hypothesis is true -- here, the probability of a Sharpe ratio at least this large purely by luck, if the factor actually has zero true edge. It is NOT the probability the null is true given what you saw, which is a completely different quantity, and conflating the two is one of the most common statistics errors in finance. Getting from the p-value to "how likely is this factor actually real" requires Bayes' theorem, which also needs a PRIOR -- your base-rate belief, before seeing this result, about what fraction of the ideas you test turn out to be genuine. If you test hundreds of mostly-mediocre ideas and only a small fraction are ever real, a lot of your 0.03's are false positives even though each one individually looks convincing on its own -- which is exactly why the base rate matters as much as the threshold.`,
    answer: `A p-value of 0.03 means: IF the factor truly has zero edge, there is only a 3% chance you would see a Sharpe ratio this large (or larger) by luck alone. It does NOT mean there is a 97% chance the factor is real -- that would be a posterior probability, a different quantity that also depends on your prior belief about how often the ideas you test actually turn out to be genuine. With a low prior (most tested ideas are duds), even a p-value of 0.03 can correspond to a false-positive rate well above 3%.`,
    python: `import numpy as np

# Suppose you test many "ideas"; only some fraction are genuinely real signals.
prior_real = 0.10   # base rate: 10% of ideas you try turn out to be real
alpha = 0.05         # false-positive rate: P(flagged significant | idea is noise)
power = 0.50         # P(flagged significant | idea is real) -- often this low

# Law of total probability: overall chance a random idea comes back "significant"
p_significant = power * prior_real + alpha * (1 - prior_real)

# Bayes' theorem: P(real | significant) = P(significant | real) * P(real) / P(significant)
posterior_real_given_significant = (power * prior_real) / p_significant

print("P(a random idea tests significant):", round(p_significant, 3))
print("P(idea is actually real | it tested significant):", round(posterior_real_given_significant, 3))
# even at the standard 5% significance threshold, a low base rate of real ideas
# means well under half of your "significant" results are genuinely real signals`,
    trap: `Reporting a p-value of 0.03 as "there's a 97% chance this factor is real" -- that inverts the conditional (treats the probability of the data given the null as if it were the probability of the null given the data), and it also silently assumes a prior where any factor you happen to test is equally likely to be real, which is never true once you've screened through many candidate ideas to land on this one.`,
    followUp: `If you ran 50 similar factor variants before landing on this one with p=0.03, how would that change your actual confidence that it's a real signal, even though the p-value itself didn't change?`,
  },
  {
    id: "qr-stats-20261113-quantile-regression-tail-effects",
    module: "stats",
    title: "Quantile regression: does a factor matter more for the WORST days than the average day?",
    difficulty: "hard",
    question: `You've run an OLS regression of next-day portfolio return on a stress indicator and found a small, barely significant average effect. The desk suspects the indicator matters a lot more on the worst days specifically, not on average. How would you actually test that?`,
    thinking: `OLS estimates the conditional MEAN of the response given the predictor -- it's built to answer "on average, how much does Y move per unit of X," and a small average effect can hide a much larger effect concentrated in one tail of the distribution, which OLS has no mechanism to reveal. Quantile regression generalizes this by estimating the conditional relationship at a CHOSEN quantile of the response -- fit it at, say, the 5th percentile of next-day return, and the coefficient tells you specifically how the stress indicator moves the bad tail, which can be far larger in magnitude (and different in sign, in principle) than the OLS mean coefficient. The practical read: if the 5th-percentile coefficient on the stress indicator is much larger in magnitude than the OLS mean coefficient, that's direct evidence the variable is a TAIL-risk driver that an average-effect regression is structurally blind to, not just a weak, noisy signal.`,
    answer: `Fit a quantile regression at a low quantile (e.g., the 5th percentile) of next-day return against the stress indicator, rather than relying on OLS, which only estimates the conditional mean. If that tail-quantile coefficient is substantially larger in magnitude than the OLS mean coefficient, that's direct evidence the indicator specifically drives downside tail risk rather than having a uniform average effect -- exactly the pattern a mean regression is structurally unable to detect.`,
    python: `import numpy as np
import statsmodels.formula.api as smf
import pandas as pd

rng = np.random.default_rng(0)
n = 2000
stress = rng.normal(size=n)
# effect is concentrated in the LEFT tail: a strong stress day adds extra
# downside, but barely moves the typical day's return
noise = rng.normal(size=n)
tail_kick = np.where(stress > 1.5, -0.04 * stress, 0.0)
ret = 0.001 * stress + tail_kick + 0.01 * noise

df = pd.DataFrame({"ret": ret, "stress": stress})

ols = smf.ols("ret ~ stress", data=df).fit()
q05 = smf.quantreg("ret ~ stress", data=df).fit(q=0.05)

print("OLS mean coefficient on stress:", round(ols.params["stress"], 5))
print("5th-percentile coefficient on stress:", round(q05.params["stress"], 5))
# the tail coefficient is far larger in magnitude -- OLS's small average
# effect was hiding a real, concentrated tail relationship`,
    trap: `Concluding the stress indicator "doesn't matter much" because the OLS coefficient is small and barely significant -- a weak average effect and a strong tail-specific effect are not mutually exclusive, and OLS's mean-based estimate cannot distinguish "uniformly weak" from "irrelevant most days, dominant on the worst days."`,
    followUp: `How would you build a confidence interval for the quantile regression coefficient, given that its standard asymptotic theory behaves differently from OLS's?`,
  },
  {
    id: "qr-stats-20261114-ic-stability-size-deciles",
    module: "stats",
    title: "A factor's pooled IC looks solid, but splitting the test by market-cap decile shows it only works in micro-caps",
    difficulty: "hard",
    question: `A value factor shows a pooled rank-IC of 0.04 across your full universe, comfortably significant. When you split the cross-section into market-cap deciles and compute IC within each decile separately, the signal is 0.09 in the smallest decile and statistically indistinguishable from zero in the top five deciles. How do you interpret this, and does it change how you'd size or deploy the factor?`,
    thinking: `A pooled statistic can be a weighted average hiding complete heterogeneity underneath -- this is the same shape of issue as Simpson's paradox, where an aggregate relationship doesn't describe any of the subgroups well. Here the subgroup is market cap, and the honest read is that you don't have one factor with IC 0.04, you have a factor that is real and strong in micro-caps and essentially absent everywhere else, with the pooled number inflated by how the cross-section is weighted. Before concluding anything, check two things: whether this decile split is itself a form of post-hoc slicing that needs its own multiple-testing correction (you looked at ten cuts, not one), and whether the micro-cap effect is actually tradeable once you account for the capacity and transaction-cost constraints micro-caps impose -- a 0.09 IC you can't size meaningfully is less valuable than it sounds, and a pooled 0.04 that's secretly a size effect in disguise means your "universe-wide" factor is really a backdoor small-cap tilt.`,
    answer: `The pooled IC is misleading -- the factor's real edge lives almost entirely in micro-caps, which is closer to a disguised size tilt than a universe-wide signal. Before trusting the decile split itself, correct for having tested ten subgroups, not one. Then size the strategy to reflect where the signal actually lives: either restrict deployment to small/micro caps where it's real, or heavily discount the pooled number, since it overstates what the factor will do in the liquid, large-cap part of the book where most capital usually needs to go.`,
    python: `import numpy as np
import pandas as pd
from scipy.stats import spearmanr

np.random.seed(0)
n = 2000
df = pd.DataFrame({
    "mcap_decile": np.random.randint(1, 11, n),
    "value_signal": np.random.randn(n),
})
# bake in a real effect ONLY in the smallest decile, pure noise elsewhere
df["fwd_return"] = np.where(
    df["mcap_decile"] == 1,
    0.3 * df["value_signal"] + np.random.randn(n) * 0.5,
    np.random.randn(n),
)

pooled_ic, _ = spearmanr(df["value_signal"], df["fwd_return"])
print("pooled IC:", round(pooled_ic, 3))

# the same calculation, but WITHIN each market-cap decile separately
by_decile = df.groupby("mcap_decile").apply(
    lambda g: spearmanr(g["value_signal"], g["fwd_return"])[0]
)
print(by_decile.round(3))
# decile 1 stands out sharply from the rest -- the pooled number was
# mostly riding on that one subgroup, not a universe-wide effect`,
    trap: `Treating the decile with the best-looking IC as "the real signal" and reporting only that number going forward -- scanning ten deciles and keeping the best one is the exact same multiple-testing problem as scanning ten unrelated signals and keeping the best, and it needs the same correction before you trust it.`,
    followUp: `How would you adapt Benjamini-Hochberg or a simple Bonferroni correction to this specific situation of testing IC across ten market-cap deciles?`,
  },
  {
    id: "qr-stats-20261115-paired-vs-unpaired-ttest",
    module: "stats",
    title: "Comparing a new signal to an old one on the same stock-days needs a paired t-test, not an unpaired one -- the shared market noise doesn't cancel otherwise",
    difficulty: "core",
    question: `You want to know if a new version of a signal beats the old one. Both are evaluated on the exact same set of stock-days, giving you two paired return series. Your colleague runs an unpaired (independent two-sample) t-test comparing the two return distributions. What's wrong with that, and what should they run instead?`,
    thinking: `The giveaway is "same stock-days" -- that single fact means the two return series aren't independent samples at all, they're two measurements taken under the exact same market conditions on each day. An unpaired test throws that shared structure away: it estimates variance from each series separately and pools them, which includes all the common day-to-day market noise both signals experienced identically. That noise is real variance in each series on its own, but it's not variance in the DIFFERENCE between them, which is the thing you actually care about. The paired test instead looks at one number per day -- new minus old -- so whatever moved the market that day cancels out of the comparison entirely, leaving a sharper, much less noisy test of whether the new signal is actually better.`,
    answer: `Run a paired t-test on the daily difference (new return minus old return), not an unpaired test on the two raw series. Because both are measured on identical stock-days, common market variance is shared between them and cancels out in the difference, which is why the paired test is far more powerful here -- an unpaired test pools in all that shared noise as if it were independent, understating significance of a real edge.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
n_days = 250
market_noise = rng.standard_normal(n_days) * 0.01  # shared across both signals

old_signal_ret = market_noise + rng.standard_normal(n_days) * 0.002
new_signal_ret = market_noise + 0.0015 + rng.standard_normal(n_days) * 0.002  # small real edge

# WRONG: unpaired test treats the two series as independent samples,
# so the shared market_noise term inflates the pooled variance estimate
t_unpaired, p_unpaired = stats.ttest_ind(new_signal_ret, old_signal_ret)
print("unpaired p-value:", round(p_unpaired, 4))

# RIGHT: paired test on the day-by-day difference -- market_noise
# cancels out exactly because it's identical on both sides each day
t_paired, p_paired = stats.ttest_rel(new_signal_ret, old_signal_ret)
print("paired p-value:", round(p_paired, 4))
# paired p-value comes out far smaller -- same true effect, much
# less noise once the shared market variance is removed`,
    trap: `Running the unpaired test and concluding "not statistically significant, the new signal isn't better" -- the unpaired test can genuinely fail to detect a real, meaningful improvement here purely because it's the wrong test for paired data, not because the improvement doesn't exist.`,
    followUp: `If the two signals were evaluated on overlapping but not identical stock-days, would the paired test still be straightforwardly correct?`,
  },
  {
    id: "qr-stats-20261116-tied-ranks-spearman-ic-correction",
    module: "stats",
    title: "Tied ranks from a coarse/discretized signal bias a naive Spearman rank-IC unless you use the tie-corrected formula",
    difficulty: "hard",
    question: `Your signal is a discrete analyst-rating score (five buckets: Strong Buy, Buy, Hold, Sell, Strong Sell) rather than a continuous number, so on any given day hundreds of names tie at the same rating. You compute the rank-IC between this score and forward returns using the simplified textbook Spearman formula, which assumes no ties. Does that formula still give you the right answer, and what's the mechanism if not?`,
    thinking: `The classic simplified Spearman correlation formula is a shortcut derived under the assumption that every observation gets a unique rank, and the shortcut's constant terms are baked in assuming exactly that. Once there are massive ties -- hundreds of names all sharing the same rank value within a rating bucket -- that assumption breaks, and the simplified formula can give a noticeably biased correlation estimate relative to computing a plain Pearson correlation on the actual tie-averaged ranks, which is the tie-robust way to get the same quantity Spearman is trying to measure. The fix isn't a different statistical concept, it's using the right computational tool: assign tie-averaged ranks to both variables (which most libraries already do by default) and compute Pearson correlation on those ranks, rather than relying on a simplified formula that silently assumes a tie-free world.`,
    answer: `The simplified textbook Spearman formula assumes no ties, so with a coarse signal (a handful of discrete buckets, many names tied) it can give a biased estimate. The fix is computational, not conceptual: assign tie-averaged ranks to both the signal and the forward return, then compute a plain Pearson correlation on those ranks -- that's what a tie-aware rank-IC actually is, and it's what scipy's spearmanr already does correctly under the hood.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(0)
n = 500

# a coarse 5-bucket signal -- massive ties within each bucket
rating_score = rng.integers(1, 6, size=n)
forward_return = 0.01 * rating_score + rng.normal(0, 0.05, size=n)

# scipy's spearmanr already handles ties correctly (tie-averaged ranks,
# then Pearson correlation on the ranks) -- this is the safe default
rho, _ = stats.spearmanr(rating_score, forward_return)
print("tie-aware rank-IC:", round(rho, 4))

# illustrating the mechanism: manually averaging ranks, then Pearson,
# reproduces scipy's answer -- this is what "tie-corrected" means in practice
ranked_score = stats.rankdata(rating_score)   # ties get the AVERAGE rank
ranked_return = stats.rankdata(forward_return)
rho_manual = np.corrcoef(ranked_score, ranked_return)[0, 1]
print("manual tie-averaged Pearson-on-ranks:", round(rho_manual, 4))`,
    trap: `Assuming any library function labeled "Spearman" is automatically safe regardless of how many ties are in the data -- the safe implementations handle ties correctly by default, but hand-rolling the simplified textbook formula, or using a tool that doesn't document its tie-handling, can silently reproduce the biased version.`,
    followUp: `If you switched from the 5-bucket rating to a continuous analyst price-target-implied-return signal, would you expect the rank-IC estimate to change even if the underlying predictive relationship stayed exactly the same?`,
  },
  {
    id: "qr-stats-20261117-pooled-vs-per-day-ic",
    module: "stats",
    title: "Pooling all (date, IC) pairs into one correlation vs averaging per-day ICs: these are not the same number",
    difficulty: "core",
    question: `You can compute a signal's IC two ways: stack every (signal, forward_return) pair across all dates and names into one long vector and take a single correlation, or compute a separate cross-sectional correlation for each date and average those. Why do these two numbers usually differ, and which one do practitioners actually report as "the IC"?`,
    thinking: `The per-day average treats each trading day as one independent observation, no matter how many names happened to have valid data that day. The single pooled correlation instead treats every (name, date) ROW as one observation, so a day with an unusually large cross-section -- more names covered, or just a day where dispersion happens to be very high -- implicitly gets more weight in the pooled number simply by contributing more rows, even though it's still only one date's worth of independent market information. This is the Fama-MacBeth insight applied to IC instead of regression coefficients: you want one observation per date, not one per row, because rows within a date are correlated through the shared market factor and aren't really independent draws.`,
    answer: `The per-day-then-average IC gives every trading day equal weight regardless of how many names it covers, while the single pooled correlation implicitly gives more weight to days with bigger cross-sections just by having more rows -- and those rows within a day aren't independent, they share the same market-wide noise. Practitioners report the per-day average (the Fama-MacBeth-style average) because it matches the actual number of independent time periods in the sample, which is also what you'd use to compute the IC's own standard error.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2026-01-01", periods=60, freq="B")
rows = []
for d in dates:
    n = rng.integers(20, 200)  # cross-section size varies day to day
    signal = rng.normal(size=n)
    fwd_ret = 0.03 * signal + rng.normal(size=n)
    rows.append(pd.DataFrame({"date": d, "signal": signal, "fwd_ret": fwd_ret}))
panel = pd.concat(rows, ignore_index=True)

# pooled: one correlation across every row -- big days dominate
pooled_ic = panel["signal"].corr(panel["fwd_ret"])

# per-day then average: each date counts once, regardless of its size
per_day_ic = panel.groupby("date").apply(lambda g: g["signal"].corr(g["fwd_ret"]))
print(round(pooled_ic, 4), round(per_day_ic.mean(), 4))`,
    trap: `Reporting the pooled correlation because it "uses more data" -- more rows isn't more independent information when those rows share the same date's market-wide shock, and the pooled number's apparent precision is an illusion from treating correlated rows as if they were independent.`,
    followUp: `How would you compute a standard error for the per-day-average IC that correctly accounts for day-to-day autocorrelation in the IC series itself?`,
  },
  {
    id: "qr-stats-20261118-bayesian-shrinkage-live-ic",
    module: "stats",
    title: "Updating a prior belief about a signal's true IC with three months of live data, instead of trusting either number on its own",
    difficulty: "hard",
    question: `Your backtested signal had an IC of 0.04 over eight years. Three months live, it's showing an IC of 0.01 -- noticeably worse. A PM asks "so is the true IC 0.01 now?" How do you combine the long backtested prior with the short live sample into a single honest estimate, instead of either ignoring the live data or overreacting to it?`,
    thinking: `Frame this explicitly as a Bayesian updating problem instead of an either/or. You have a prior belief about the true IC -- not a point certainty, but a distribution, centered at 0.04 with some uncertainty reflecting how noisy even an 8-year estimate still is. You then observe new evidence -- three months of live IC averaging 0.01 -- which is itself a noisy estimate with its OWN, much larger uncertainty, since three months is a small sample. For a normal-normal conjugate setup, the posterior mean is a precision-weighted average of the prior mean and the new data's mean: weight each one by one over its own variance, not just by how recent it is. Because the live sample is short, its estimate is individually unreliable and gets relatively little weight even though it's the most recent data -- the posterior pulls only modestly toward 0.01, landing well above it but below 0.04. This gives a principled middle number instead of a debate about whether to trust the backtest or trust production, and the same framework tells you exactly how much more live data would be needed to meaningfully move the estimate.`,
    answer: `Treat the backtested IC as a prior (mean 0.04, with a variance reflecting 8 years of estimation uncertainty) and the live IC as new evidence (mean 0.01, with a much larger variance from only 3 months of data). The Bayesian posterior mean is a precision-weighted average of the two -- each weighted by the inverse of its own variance -- so the short, noisy live sample pulls the estimate down from 0.04 but only modestly, landing well above 0.01 rather than at it. This replaces "is it 0.04 or 0.01" with a single defensible number and makes explicit how much weight three months of data should actually carry against eight years of history.`,
    python: `import numpy as np

# prior: backtested IC over 8 years of daily observations
prior_mean, n_prior = 0.04, 8 * 252
ic_vol = 0.10  # typical day-to-day IC volatility, assumed roughly stable
prior_var = ic_vol**2 / n_prior

# likelihood: 3 months of live data
live_mean, n_live = 0.01, 63
live_var = ic_vol**2 / n_live

# normal-normal conjugate update: precision-weighted average
prior_precision = 1 / prior_var
live_precision = 1 / live_var
posterior_mean = (prior_precision * prior_mean + live_precision * live_mean) / (
    prior_precision + live_precision
)
posterior_var = 1 / (prior_precision + live_precision)

print(f"posterior mean IC: {posterior_mean:.4f}")   # pulled down, not to 0.01
print(f"posterior std:      {posterior_var**0.5:.4f}")`,
    trap: `Resolving this debate by picking a side -- either "the backtest is 8 years of evidence, ignore 3 months of noise" or "production is what matters, the signal is broken." Both throw away real information the other side has; the precision-weighted update is the version of "it's probably somewhere in between" that actually tells you exactly where, and why.`,
    followUp: `How many more months of live data at the same IC and volatility would it take before the posterior mean moves closer to 0.01 than to 0.04?`,
  },
  {
    id: "qr-stats-20261119-newey-west-autocorrelation",
    module: "stats",
    title: "Naive OLS standard errors on a regression of autocorrelated daily returns understate true uncertainty -- Newey-West corrects for the serial correlation",
    difficulty: "hard",
    question: `You regress a strategy's daily returns on a factor's daily returns to estimate alpha and beta, and the OLS standard error on alpha looks tiny, suggesting a highly significant positive alpha. You're told to re-run it with Newey-West standard errors before trusting that result. Why would the plain OLS standard error be wrong here, and what is Newey-West actually fixing?`,
    thinking: `OLS's standard formula for coefficient standard errors assumes residuals are i.i.d. across observations -- no serial correlation. Daily strategy-return residuals are routinely autocorrelated: overlapping signal construction windows, slow-moving liquidity effects, or a factor model that doesn't fully capture momentum or mean reversion. When residuals are positively autocorrelated, the EFFECTIVE number of independent observations is smaller than the raw day count, but plain OLS computes standard errors as if every day were an independent draw -- understating the alpha estimate's true sampling variability and making a mediocre alpha look highly significant. Newey-West ("HAC") standard errors fix this by estimating the residual's long-run variance from a weighted sum of its autocovariances across several lags, instead of assuming every autocovariance beyond lag zero is exactly zero. The practical effect is almost always a wider standard error and p-value once genuine autocorrelation is present -- exactly why it's a reflex check before trusting any time-series alpha regression.`,
    answer: `Plain OLS standard errors assume the residuals are uncorrelated across time; daily strategy-return residuals usually aren't, because of overlapping construction windows or factor-model misspecification, so the effective number of independent observations is smaller than the day count, and naive standard errors understate the alpha estimate's true sampling variability -- making it look far more significant than it is. Newey-West standard errors fix this by estimating the residual's long-run variance from a weighted sum of its autocovariances across several lags instead of assuming they're all zero beyond lag 0, which almost always widens the standard error and p-value once real autocorrelation is present.`,
    python: `import numpy as np
import statsmodels.api as sm

# daily strategy returns regressed on a factor's daily returns
rng = np.random.default_rng(0)
factor_ret = rng.normal(0, 0.01, 1000)
noise = rng.normal(0, 0.01, 1000)

# inject positive autocorrelation into the residual on purpose
autocorrelated_noise = np.zeros(1000)
for t in range(1, 1000):
    autocorrelated_noise[t] = 0.6 * autocorrelated_noise[t - 1] + noise[t]
strategy_ret = 0.0002 + 0.8 * factor_ret + autocorrelated_noise  # true small alpha

X = sm.add_constant(factor_ret)
ols_fit = sm.OLS(strategy_ret, X).fit()                                  # naive i.i.d. SEs
hac_fit = sm.OLS(strategy_ret, X).fit(cov_type="HAC", cov_kwds={"maxlags": 10})

print("OLS alpha SE:  ", round(ols_fit.bse[0], 6))
print("Newey-West SE: ", round(hac_fit.bse[0], 6))   # noticeably wider
# same point estimate for alpha, much less confident once the
# residual's autocorrelation is accounted for`,
    trap: `Assuming Newey-West only matters for "long-horizon" or monthly overlapping returns. Daily-frequency residual autocorrelation from factor misspecification or microstructure effects is common enough that HAC errors should be closer to a default reflex than a special case reserved for low-frequency data.`,
    followUp: `How would you choose the number of lags (maxlags) for the Newey-West estimator, and what goes wrong with the resulting standard error if you pick too few lags versus far too many relative to the sample size?`,
  },
  {
    id: "qr-stats-20261120-ks-test-live-vs-backtest-pnl",
    module: "stats",
    title: "A two-sample Kolmogorov-Smirnov test for whether live P&L and backtested P&L come from the same distribution, not just whether their means match",
    difficulty: "core",
    question: `Three months of live daily P&L for a strategy has roughly the same mean and standard deviation as the matching backtested period, so the desk head is satisfied it's performing "as expected." You're less sure, since mean and std only describe two moments. How would you actually test whether live and backtested P&L look like they come from the same distribution, and what might matching means still be hiding?`,
    thinking: `Mean and standard deviation are a two-number summary of an entire distribution, and two distributions can match on both while disagreeing sharply on shape -- skew, tail thickness, the frequency of small gains versus the size of rare large losses. A Kolmogorov-Smirnov two-sample test compares the whole empirical cumulative distribution function of live P&L against backtested P&L and returns a p-value for the null hypothesis that both samples were drawn from the same underlying distribution, without needing to pick which moment to check. It's not a magic fix, though: with only three months of daily live data you have maybe 60 to 90 points, so the test has limited power to detect anything but a fairly large shape difference, and KS specifically is more sensitive to differences near the middle of the distribution than way out in the tails -- exactly where execution degradation or a widening of real-world slippage would first show up as extra small losses, but exactly where it's least sensitive to the rare big-loss tail event that often matters most economically.`,
    answer: `Use scipy.stats.ks_2samp on live daily P&L versus backtested daily P&L -- it compares the full empirical distributions, not just two summary moments, and a small p-value says the two samples likely didn't come from the same distribution. Matching means and stds can still hide a shape difference: live P&L could have more small losing days offset by a few larger wins (different skew), or thinner/fatter tails than the backtest, all while landing on nearly the same mean and std. Caveat: with only a few months of daily data the test has limited power, and KS is more sensitive to differences near the bulk of the distribution than in the extreme tails, so a clean KS result doesn't rule out a live-only tail risk the backtest never showed.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(11)
backtest_pnl = rng.normal(0.0004, 0.01, 750)        # ~3 years, daily

# live P&L: same mean and std by construction, but fatter left tail --
# more frequent small losses than the backtest's clean normal shape
live_small_losses = rng.normal(-0.002, 0.004, 55)
live_offsetting = rng.normal(0.0012, 0.009, 25)
live_pnl = np.concatenate([live_small_losses, live_offsetting])

print("means:", round(backtest_pnl.mean(), 5), round(live_pnl.mean(), 5))
print("stds: ", round(backtest_pnl.std(), 5), round(live_pnl.std(), 5))
# both pairs look reassuringly close on just these two numbers

ks_stat, ks_pvalue = stats.ks_2samp(backtest_pnl, live_pnl)
print("KS stat:", round(ks_stat, 3), " p-value:", round(ks_pvalue, 4))
# a low p-value flags a real shape difference the mean/std comparison missed`,
    trap: `Treating a KS test that fails to reject as proof the strategy is behaving identically live and in backtest. Failing to reject with a small live sample mostly means the test lacked the power to detect anything short of a large shape difference -- it's weak evidence of similarity, not strong evidence, especially for rare tail behavior the test is least sensitive to in the first place.`,
    followUp: `Instead of comparing raw daily P&L distributions, would comparing the distribution of live FILL PRICES minus backtested ASSUMED fill prices (the execution slippage distribution specifically) be a more diagnostic use of the same KS test, and why might isolating that one piece be more informative than comparing P&L as a whole?`,
  },
  {
    id: "qr-stats-20261121-regressor-autocorrelation-effective-n",
    module: "stats",
    title: "Regressing P&L on a slow-moving regime indicator can have far fewer effective observations than trading days, even with IID P&L",
    difficulty: "core",
    question: `You regress five years of daily strategy P&L on a macro regime dummy -- "risk-off" vs "risk-on", each regime persisting for weeks at a time -- to test whether the strategy performs differently by regime. The daily P&L itself shows almost no autocorrelation. Is the regression's naive t-stat on the regime coefficient trustworthy?`,
    thinking: `Newey-West style corrections exist for autocorrelation in the RESIDUAL. Here the residual is fine -- the problem lives in the REGRESSOR instead. The regime dummy only switches value a handful of times over five years, so across roughly 1250 trading days there might only be, say, 10 or 15 genuinely distinct regime episodes. Ordinary least squares standard errors implicitly treat every day as an independent draw of the regime variable, but it isn't: within one episode, the regime value is the same observation repeated for weeks. The real information content about "does performance differ by regime" is bounded by the number of independent episodes you've actually observed, not the number of days -- and 10-15 episodes is a small sample for drawing any confident conclusion, however many days of P&L sit inside them.`,
    answer: `No -- even with IID daily P&L, the regime variable itself only switches a handful of times over five years, so the effective sample size for this coefficient is closer to the number of regime episodes than the number of trading days. The naive t-stat, computed as if each day were an independent draw of the regime variable, is badly overstated. Cluster standard errors by regime episode (or bootstrap at the episode level) instead of trusting day-level inference.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 1250   # roughly 5 years of trading days
# regime persists for weeks: switches only every ~60 days on average
regime = np.repeat(rng.integers(0, 2, size=n // 60 + 1), 60)[:n]
episode_id = (pd.Series(regime).diff().fillna(0) != 0).cumsum()

pnl = rng.normal(0, 1, n) + 0.3 * regime   # IID-ish residual, small true regime effect

naive_se = pnl.std() / np.sqrt(n)   # treats all 1250 days as independent draws

# cluster by episode: effective n is the number of (few) episodes, not days
episode_means = pd.Series(pnl).groupby(episode_id).mean()
clustered_se = episode_means.std() / np.sqrt(episode_means.nunique())

print("naive SE:", round(naive_se, 4))
print("episodes:", episode_means.nunique())
print("clustered SE:", round(clustered_se, 4))
# clustered_se is typically several times wider than naive_se`,
    trap: `Applying a Newey-West correction to the residual autocorrelation and declaring the inference problem solved, when the autocorrelation that actually matters here lives in the regressor, not the residual.`,
    followUp: `If there were only 4 distinct regime episodes in the whole sample, what does that say about whether this test can ever be statistically convincing, regardless of which correction method you apply?`,
  },
  {
    id: "qr-stats-20261122-ci-interpretation",
    module: "stats",
    title: "What a 95% confidence interval for an IC estimate actually means, and the interpretation almost everyone gets wrong",
    difficulty: "warmup",
    question: `You estimate a signal's information coefficient and report a 95% confidence interval of [0.01, 0.05]. A colleague says "there's a 95% chance the true IC is between 0.01 and 0.05." Is that correct?`,
    thinking: `No, and this is one of the most commonly blurred distinctions in applied stats interviews specifically because the informal phrasing sounds so natural. In the standard frequentist framework being used here, the true IC is a fixed, unknown constant -- it either is or isn't inside any particular interval you computed, with no probability involved once the interval is already calculated. The 95% refers to the PROCEDURE: if you repeated this whole sampling-and-estimation process many times, 95% of the resulting intervals would contain the true value. Your one specific interval is one draw from that procedure; it's either a hit or a miss, you just don't know which. This matters in practice because it changes what kind of claim you're entitled to make -- you can say this estimation procedure is reliable 95% of the time, you can't say you are 95% sure about this specific number, and conflating the two leads to overconfident claims about one particular backtest's one particular IC estimate.`,
    answer: `No -- that's the Bayesian-sounding interpretation of a frequentist object, and it's wrong. The true IC is a fixed unknown number; it's either in [0.01, 0.05] or it isn't, with no probability attached once the interval is computed. The 95% describes the reliability of the procedure across repeated sampling: if you reran this estimation many times, about 95% of the resulting intervals would contain the true value. You can trust the method, not assign a probability to this one specific interval.`,
    trap: `Saying "95% chance the true value is in this interval" out loud in an interview -- it's a near-automatic flag that you're pattern-matching the phrase without having internalized what a confidence interval actually guarantees.`,
    followUp: `How does a Bayesian credible interval differ from this, and under what circumstances would a quant actually prefer reporting one over the other for an IC estimate?`,
  },
  {
    id: "qr-stats-20261123-repeated-peeking-optional-stopping",
    module: "stats",
    title: "Checking a backtest's p-value after every added month of data and stopping as soon as it crosses 0.05 inflates your false-positive rate far above 5%",
    difficulty: "hard",
    question: `You're backtesting a new signal. Every month you add more data and re-run the significance test on cumulative history, planning to "lock in" the strategy the first time the p-value dips below 0.05. Your boss says this procedure doesn't actually control your false-positive rate at 5%, even though each individual test is a valid 5% test. Why is a sequence of valid single tests not a valid overall procedure?`,
    thinking: `A p-value threshold of 0.05 guarantees a 5% false-positive rate for ONE test performed at ONE pre-specified sample size -- it says nothing about the rate at which a running sequence of p-values, recomputed as data accumulates, will dip below 0.05 at least once somewhere along the way. Under the null (no real signal), the running p-value fluctuates up and down, and simply by checking it repeatedly you give pure noise many chances to cross the threshold at some point purely by luck -- this is the same mechanism as multiple testing across many strategies, except here it's one strategy tested many times against itself as data accrues. This is called optional stopping or "peeking," and it can inflate your effective false-positive rate to well above 50% if you check often enough and are willing to wait. The fix is to pre-commit to a single, fixed evaluation date/sample size chosen in advance, or use a sequential testing procedure (e.g. an alpha-spending function) explicitly designed to control the overall error rate under repeated looks.`,
    answer: `A 5% threshold controls the false-positive rate for one test at one fixed sample size -- it says nothing about repeatedly re-testing as data accumulates and stopping at the first crossing. That procedure (optional stopping / peeking) gives pure noise many independent chances to dip below 0.05 somewhere along the path, which can push the true false-positive rate far above 5%. Fix it by pre-committing to a single evaluation point in advance, or using a sequential-testing procedure designed to control the error rate under repeated looks.`,
    python: `import numpy as np

rng = np.random.default_rng(7)

def simulate_optional_stopping(n_months=36, n_sims=5000, alpha=0.05):
    false_positives = 0
    for _ in range(n_sims):
        # pure noise: true IC is exactly zero every month
        monthly_ic = rng.normal(0, 1, n_months)
        cumulative = np.cumsum(monthly_ic) / np.sqrt(np.arange(1, n_months + 1))
        # a running z-score; "significant" once it crosses the usual 1.96 cutoff
        if np.any(np.abs(cumulative) > 1.96):
            false_positives += 1  # stopped early purely by luck
    return false_positives / n_sims

print(simulate_optional_stopping())  # well above 0.05, even though the signal is pure noise`,
    trap: `Defending a strategy by pointing out "the p-value was below 0.05 when we locked it in," without disclosing that the decision to lock in came from watching the p-value evolve and stopping at a favorable moment.`,
    followUp: `How does an alpha-spending function let you check interim results multiple times while still controlling the overall false-positive rate at exactly 5% by the final look?`,
  },
  {
    id: "qr-stats-20261124-block-bootstrap-sharpe-ci-autocorrelation",
    module: "stats",
    title: "A naive i.i.d. bootstrap for a Sharpe ratio confidence interval understates uncertainty when daily returns are autocorrelated -- block bootstrap preserves the dependence",
    difficulty: "hard",
    question: `You want a confidence interval around a strategy's annualized Sharpe ratio, so you bootstrap: resample daily returns with replacement 10,000 times, compute the Sharpe each time, and take the 2.5th and 97.5th percentiles. Someone points out the strategy's returns have meaningful day-to-day autocorrelation, maybe from slow-moving positions or stale pricing. Why does that matter for the bootstrap, and what's the fix?`,
    thinking: `A standard i.i.d. bootstrap resamples individual days independently, which implicitly assumes each day's return is an independent draw -- exactly the assumption autocorrelation violates. Shuffling autocorrelated returns into independent draws destroys the dependence structure, and the resampled series ends up behaving like it carries MORE independent information than the original series actually had, which makes every bootstrap statistic, including the Sharpe ratio, look more stable across resamples than it should. The resulting confidence interval is artificially narrow -- you'd conclude the Sharpe is more precisely known than your data supports. The fix is a block bootstrap: resample contiguous blocks of consecutive days, long enough to span the autocorrelation's decay, with replacement instead of individual days, preserving the local dependence within each block while still getting resampling variability from which blocks get picked and in what order.`,
    answer: `I.i.d. bootstrapping shuffles autocorrelated days into independent draws, destroying the dependence structure and making resampled Sharpe estimates look artificially stable -- the resulting CI is too narrow, understating true uncertainty. Use a block bootstrap instead: resample contiguous blocks of consecutive days, sized to exceed the autocorrelation's decay length, with replacement. That preserves the local dependence within each block and gives a wider, more honest confidence interval.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# simulate autocorrelated daily returns (AR(1)-like) to illustrate the gap
n = 500
true_returns = np.zeros(n)
for t in range(1, n):
    true_returns[t] = 0.3 * true_returns[t - 1] + rng.normal(0, 0.01)

def sharpe(x):
    return x.mean() / x.std() * np.sqrt(252)

def iid_bootstrap(x, n_boot=2000):
    n = len(x)
    return np.array([sharpe(rng.choice(x, size=n, replace=True)) for _ in range(n_boot)])

def block_bootstrap(x, block_size=20, n_boot=2000):
    n = len(x)
    n_blocks = n // block_size
    out = []
    for _ in range(n_boot):
        starts = rng.integers(0, n - block_size, size=n_blocks)
        sample = np.concatenate([x[s : s + block_size] for s in starts])
        out.append(sharpe(sample))
    return np.array(out)

iid_ci = np.percentile(iid_bootstrap(true_returns), [2.5, 97.5])
block_ci = np.percentile(block_bootstrap(true_returns), [2.5, 97.5])
print(f"iid bootstrap CI width:   {iid_ci[1] - iid_ci[0]:.2f}")
print(f"block bootstrap CI width: {block_ci[1] - block_ci[0]:.2f}")  # noticeably wider`,
    trap: `Checking only that returns look "roughly normal" before bootstrapping and never testing for autocorrelation at all -- normality and independence are separate assumptions, and a bootstrap's validity for time-dependent data hinges on the second one, not the first.`,
    followUp: `How would you choose the block size, and what goes wrong if you pick one that's too short relative to the true autocorrelation decay?`,
  },
  {
    id: "qr-stats-20261125-temporal-shuffle-test-for-leakage",
    module: "stats",
    title: "Shuffling the target's time order while keeping features fixed, then checking whether performance collapses, is a quick empirical test for one specific class of look-ahead leak",
    difficulty: "hard",
    question: `You suspect a feature pipeline might have a subtle lookahead leak somewhere, but you can't find it by code review alone. Before spending days auditing every line, is there a quick empirical test you can run first to see whether a leak is even plausible, and what would it actually look like?`,
    thinking: `Randomly permute the target's row order, which breaks its true pairing with the features, then refit the exact same model and re-evaluate. If performance stays far above chance even against a shuffled target, the model is pulling signal from somewhere that doesn't depend on the TRUE feature-target pairing at all -- which almost always means the target itself, or something equivalent to it, got baked directly into a feature. This is a cheap, useful first screen, but it only catches that one leak class. A leak that lives inside every row's own features independent of pairing, like a feature standardized with full-sample mean and std, shuffles right along with everything else and sails straight through this test untouched, so a clean result here doesn't mean the pipeline is leak-free.`,
    answer: `Yes -- permute the target's row order, breaking its true pairing with the features, and rerun the exact same model and evaluation. If performance stays far above chance against a shuffled target, the model is getting signal from somewhere that doesn't depend on the true feature-target pairing, which usually means the target leaked directly into a feature. This test only catches that specific leak class, though -- a leak baked into every row's own features independent of pairing, like full-sample z-scoring, shuffles right along with everything else and this test won't flag it.`,
    python: `import numpy as np
from sklearn.linear_model import LinearRegression

rng = np.random.default_rng(0)
n = 2000
x_clean = rng.normal(size=(n, 3))
y = x_clean[:, 0] * 2 + rng.normal(scale=0.5, size=n)

# a leaky feature set: column 4 is literally derived from the true target
x_leaky = np.column_stack([x_clean, y * 1.01 + rng.normal(scale=0.01, size=n)])

def r2_on_shuffled_target(x, y, rng):
    y_shuffled = rng.permutation(y)
    model = LinearRegression().fit(x, y_shuffled)
    return model.score(x, y_shuffled)

clean_r2 = r2_on_shuffled_target(x_clean, y, rng)
leaky_r2 = r2_on_shuffled_target(x_leaky, y, rng)
print("clean features, shuffled target R2:", round(clean_r2, 3))
print("leaky features, shuffled target R2:", round(leaky_r2, 3))
# the leaky case still scores unreasonably high -- the leaked column still encodes
# the ORIGINAL y values regardless of which row they get shuffled next to`,
    trap: `Running this test, seeing performance collapse to near zero on the shuffled target, and concluding the pipeline has no leaks at all -- it only rules out the target-is-encoded-in-a-feature class of leak, not a leak where every individual row's features already incorporate future information before any shuffling happens.`,
    followUp: `What's a different empirical test that WOULD catch a full-sample-statistic leak, like z-scoring with the whole history's mean and std, that this shuffle test misses?`,
  },
  {
    id: "qr-stats-20261126-live-vs-backtest-sharpe-degradation-test",
    module: "stats",
    title: "Testing whether live Sharpe has significantly degraded from backtested Sharpe, instead of eyeballing the two numbers",
    difficulty: "core",
    question: `Six months after going live, a strategy's realized Sharpe is 1.1 versus a backtested Sharpe of 2.0. The PM wants to know if the strategy actually broke, or if this gap is within normal sampling noise. How do you actually test that, instead of just eyeballing the two numbers?`,
    thinking: `Both numbers are noisy estimates, not ground truth -- the backtested Sharpe has its own standard error from however many years it was estimated over, and six months of live data gives you an even noisier live estimate, so you can't just subtract 2.0 minus 1.1 and declare a 0.9 gap meaningful. You want a test on the DIFFERENCE of two Sharpe ratios estimated from non-overlapping periods, which, assuming rough independence between the backtest period and the live period, lets you combine their variances: Var(SR_live - SR_backtest) is approximately the sum of each one's own variance, using the standard asymptotic variance formula for a Sharpe estimate, roughly (1 + SR^2/2) / N for N observations. Plug in six months of live data, a small N giving a wide live-side variance, against however many years the backtest covered, and form a z-stat for the difference -- you'll often find that six months just isn't enough data to statistically distinguish genuine degradation from a strategy merely having a below-average stretch that a true Sharpe of 2.0 would still regularly produce.`,
    answer: `Treat both Sharpe ratios as noisy estimates and test the DIFFERENCE, not the raw gap. Each Sharpe estimate's variance is roughly (1 + SR^2/2)/N; assuming the live and backtest periods are independent, add the two variances, take the square root, and form a z-stat for (SR_live - SR_backtest) against that combined standard error. With only six months of live data the live-side variance is large, so a drop from 2.0 to 1.1 is very often still inside normal sampling noise -- not proof the strategy broke.`,
    python: `import numpy as np

def sharpe_var(sharpe: float, n_obs: int) -> float:
    # standard asymptotic variance of a Sharpe ratio estimate (annualization
    # cancels as long as both inputs use the same convention)
    return (1 + sharpe**2 / 2) / n_obs

sr_backtest, n_backtest = 2.0, 252 * 5    # 5 years of daily backtest data
sr_live, n_live = 1.1, 126                # 6 months of live daily data

var_backtest = sharpe_var(sr_backtest, n_backtest)
var_live = sharpe_var(sr_live, n_live)

z_stat = (sr_live - sr_backtest) / np.sqrt(var_backtest + var_live)
print(round(z_stat, 2))
# with only 126 live observations behind sr_live, the combined standard error
# is wide -- this z-stat is usually nowhere near the +-1.96 cutoff for "broke"`,
    trap: `Treating the backtested Sharpe as a fixed, noise-free benchmark and only putting sampling error on the live side -- the backtest Sharpe is itself just one estimate from one historical sample, with its own variance that has to go into the test too.`,
    followUp: `If the live and backtest periods actually do overlap in regime -- say both include a similar volatility environment -- what does that do to the independence assumption this test relies on?`,
  },
  {
    id: "qr-stats-20261127-negative-out-of-sample-r2",
    module: "stats",
    title: "A model's out-of-sample R-squared comes back negative -- what does that even mean, since R-squared can't be negative?",
    difficulty: "warmup",
    question: `You fit a return-prediction model in-sample and get R-squared of 0.03, a perfectly ordinary result for daily stock returns. On a held-out test period, you compute R-squared the same way and get negative 0.015. A teammate says that must be a bug, since R-squared is supposed to be between 0 and 1. Is it a bug, and what does a negative value actually tell you?`,
    thinking: `Trace where the "R-squared is between 0 and 1" intuition actually comes from: it holds for an in-sample OLS fit specifically, because the fitted model is chosen by construction to minimize squared error on that exact data, which guarantees it beats or ties the simplest possible benchmark, the sample mean, on the data it was fit to. Out-of-sample R-squared is usually defined the same way -- one minus the model's squared error divided by the squared error of just predicting the mean -- but that guarantee evaporates once you move to new data: the model's parameters were optimized for a different sample, so there is no mathematical reason it has to beat even the trivial constant-mean prediction on fresh data. A negative value says precisely that: on this held-out period, always guessing the historical mean return would have had lower squared error than the fitted model's predictions. For daily stock returns, where true R-squared is already tiny and sampling noise is large relative to that signal, a model can easily have genuine, small, real predictive power in population and still show a negative out-of-sample R-squared on any particular finite test window purely from noise -- so a single negative value isn't an automatic death sentence for the model, but a consistently negative value across many non-overlapping test windows is a real warning that the in-sample fit found noise, not signal.`,
    answer: `Not a bug -- out-of-sample R-squared is defined relative to the mean-prediction benchmark, and that "beats the mean" guarantee only holds in-sample, where the model was explicitly fit to minimize error on that exact data. Out-of-sample, there's no such guarantee, so a negative value is a legitimate, meaningful result: it says the fitted model's predictions were worse than just guessing the historical mean return on that test period. For daily-return models where true R-squared is tiny to begin with, one negative out-of-sample window can be noise, but a persistently negative out-of-sample R-squared across many independent windows means the in-sample fit captured sample noise rather than real structure.`,
    python: `import numpy as np

def out_of_sample_r2(y_true, y_pred):
    # 1 minus model squared error over squared error of the naive
    # mean-prediction benchmark -- can go negative, unlike in-sample R2
    sse_model = np.sum((y_true - y_pred) ** 2)
    sse_mean = np.sum((y_true - y_true.mean()) ** 2)
    return 1 - sse_model / sse_mean

rng = np.random.default_rng(0)
y_test = rng.normal(0, 0.01, 500)             # true out-of-sample returns
noisy_pred = rng.normal(0, 0.012, 500)        # a model with no real edge here

print(round(out_of_sample_r2(y_test, noisy_pred), 4))
# a small negative number: the model did WORSE than guessing the mean`,
    trap: `Treating a single negative out-of-sample R-squared as proof the model is worthless and scrapping it immediately, without checking whether the result is stable across several independent test windows -- for a signal with genuinely tiny true R-squared, that kind of noise-driven sign flip on any one window is expected, not necessarily damning.`,
    followUp: `If you instead evaluate the same model with rank-IC rather than R-squared, could you see a healthy positive rank-IC on a window where R-squared came back negative? (Yes -- R-squared is sensitive to the model's predicted magnitudes matching true magnitudes, while rank-IC only cares about ordinal agreement; a model could get the ranking of winners and losers largely right while still being poorly calibrated in scale, which punishes R-squared but barely touches rank-IC.)`,
  },
  {
    id: "qr-stats-20261128-geometric-vs-arithmetic-mean-jensen",
    module: "stats",
    title: "Why compounded annual growth comes in below the naively-annualized average daily return",
    difficulty: "warmup",
    question: `A strategy has daily returns that average +0.10% per day (arithmetic mean) over a year, but when you compound the actual daily returns and annualize, the realized growth rate comes out noticeably lower than what +0.10% a day compounded naively would suggest. Is something wrong with the compounding code, or is this expected?`,
    thinking: `This is expected, and it's a direct consequence of Jensen's inequality applied to a concave function: compounding involves a product of (1 + r) terms, and the geometric mean of a set of numbers is always less than or equal to their arithmetic mean, with the gap growing as the numbers get more volatile and strictly equal only when every return is identical. Concretely, a simple two-day example makes it vivid: up 10% then down 10% averages to an arithmetic 0%, but compounding gives 1.10 times 0.90 equals 0.99, a real 1% loss -- volatility alone, with zero average drift, destroys realized wealth. The gap between arithmetic and geometric mean return is approximately one-half the variance of returns, so for a strategy with real day-to-day volatility, the growth rate you actually experience is always somewhat lower than naively compounding the average daily return would suggest, and this isn't a bug anywhere in the calculation, it's what averaging returns versus averaging log-wealth actually mean.`,
    answer: `Nothing's wrong -- this is Jensen's inequality: the geometric mean of returns (what compounding actually realizes) is always less than or equal to the arithmetic mean, with the gap widening as volatility rises, and equal only for a constant, zero-volatility return stream. The gap is approximately one-half the return variance. A classic illustration: up 10% then down 10% averages to 0% arithmetically but compounds to a 1% loss. Report both numbers and label them -- arithmetic mean answers "what's the average single-period return," geometric mean answers "what rate did my money actually grow at."`,
    python: `import numpy as np

rng = np.random.default_rng(0)
daily_returns = rng.normal(0.001, 0.015, 252)   # 0.10% average daily, realistic vol

arithmetic_mean_daily = daily_returns.mean()
# geometric mean: the per-day growth rate that, compounded 252 times,
# reproduces the actual realized total return
total_growth = np.prod(1 + daily_returns)
geometric_mean_daily = total_growth ** (1 / len(daily_returns)) - 1

print("arithmetic mean daily return:", round(arithmetic_mean_daily, 5))
print("geometric mean daily return: ", round(geometric_mean_daily, 5))
# geometric is always <= arithmetic here, by roughly half the variance

variance = daily_returns.var()
print("approx gap (0.5 * variance): ", round(0.5 * variance, 7))
print("actual gap:                  ", round(arithmetic_mean_daily - geometric_mean_daily, 7))`,
    trap: `Annualizing the arithmetic daily mean by multiplying by 252 and presenting that as "annual return" -- that number describes the average single day, scaled up, not what a dollar invested on day one would actually be worth on day 252; only compounding the actual daily returns (or using the geometric mean) answers the realized-wealth question.`,
    followUp: `Does this gap mean high-volatility strategies are inherently worse investments than their arithmetic average return suggests, or is there a case where embracing the extra volatility is still worth it? (It means the REPORTED arithmetic average overstates realized growth for any volatile strategy, which is a reporting and comparison issue, not necessarily an investment-quality verdict -- a strategy can still be worth holding despite a wide arithmetic-geometric gap if its geometric mean return, the honest number, still clears your hurdle rate.)`,
  },
  {
    id: "qr-stats-20261129-multiple-testing-bonferroni-fdr-signal-search",
    module: "stats",
    title: "Testing 200 candidate signals at a 5% significance threshold guarantees you'll find 'significant' ones even if none of them work",
    difficulty: "hard",
    question: `Your team backtests 200 candidate features against forward returns and keeps anything with a t-stat corresponding to p < 0.05. Fifteen come back significant. Should you be excited?`,
    thinking: `Under the null hypothesis that none of the 200 features actually have any real predictive power, a 5% significance threshold is, by construction, expected to flag about 5% of them as "significant" purely by chance -- that's 10 out of 200 false positives expected from noise alone, with 15 observed being well within normal sampling variation around that expectation. Testing many hypotheses at a per-test threshold without correction inflates the overall false-positive rate across the whole batch (the family-wise error rate), which is exactly the multiple-testing problem. Bonferroni correction (divide alpha by the number of tests, or equivalently multiply each p-value by the number of tests before comparing to the original threshold) is the simplest fix but very conservative, especially with many correlated tests. The more commonly used fix in large-scale signal search is a false discovery rate procedure like Benjamini-Hochberg, which controls the expected proportion of false positives AMONG the features you call significant, rather than the probability of ANY false positive at all -- a less conservative, more practically useful bar when you're searching over hundreds of candidates and expect some real signal to exist among them.`,
    answer: `At a 5% threshold tested on 200 independent features with zero real signal, you'd expect about 10 false positives from pure chance -- 15 is not obviously more than noise. Multiple testing inflates the overall false-positive rate across the batch, so raw per-test p-values aren't the right bar. Apply a correction: Bonferroni (divide alpha by the number of tests) is simple but conservative; Benjamini-Hochberg controls the false discovery rate among what you call significant, which is the more commonly used, less conservative choice for large-scale signal search.`,
    python: `import numpy as np

n_tests = 200
raw_p_values = np.sort(np.random.default_rng(0).uniform(0, 1, n_tests))
alpha = 0.05

# naive: count anything with p < 0.05, ignoring that 200 tests were run
naive_significant = (raw_p_values < alpha).sum()

# Bonferroni: much stricter per-test threshold, controls ANY false positive
bonferroni_threshold = alpha / n_tests
bonferroni_significant = (raw_p_values < bonferroni_threshold).sum()

# Benjamini-Hochberg: find the largest k where p(k) <= (k/n_tests) * alpha,
# controls the FALSE DISCOVERY RATE among flagged features, not zero-FP
ranks = np.arange(1, n_tests + 1)
bh_cutoff_line = (ranks / n_tests) * alpha
below_line = raw_p_values <= bh_cutoff_line
bh_k = below_line.nonzero()[0].max() + 1 if below_line.any() else 0

print("naive count (p < 0.05):      ", naive_significant)
print("Bonferroni-significant count:", bonferroni_significant)
print("Benjamini-Hochberg count:    ", bh_k)`,
    trap: `Running the 200 tests, finding nothing survives Bonferroni, and then re-running the search on a slightly different universe or lookback window "to check" -- that's just multiple testing one level up, and repeating the whole search until something clears the bar reproduces the exact same inflated false-positive problem at the level of searches rather than individual tests.`,
    followUp: `If 15 of the 200 features are highly correlated with each other (several variations on the same underlying idea), does that make the multiple-testing problem better or worse than if all 200 were independent? (Somewhat better for the raw false-positive count, since correlated tests aren't 200 fully independent chances to get a false positive -- but it also means a correction built assuming independence, like a naive Bonferroni, is overly conservative in that case; a procedure that accounts for the correlation structure, or at minimum deduplicating highly similar features before testing, gives a more honest picture.)`,
  },
  {
    id: "qr-stats-20261130-mcnemar-paired-hit-rate-comparison",
    module: "stats",
    title: "McNemar's test for comparing two directional models' hit rates on the same days, instead of just comparing accuracy numbers",
    difficulty: "hard",
    question: `Model A calls the market's direction correctly on 58% of days, Model B on 61%, both evaluated on the same 400 days. Is B meaningfully better, or could this gap be noise? How would you test it properly, given both models see the SAME days?`,
    thinking: `A naive two-sample test (like comparing two independent proportions with a z-test) assumes the two accuracy rates come from unrelated samples, but here they emphatically don't -- both models are scored on the identical 400 days, so their errors are correlated (both models probably struggle on the same volatile days and do well on the same calm ones), and treating them as independent throws away that structure and generally gets the uncertainty wrong. The right tool for "two classifiers evaluated on the same paired cases, binary correct/incorrect outcome" is McNemar's test: build a 2x2 contingency table of (A correct, A wrong) crossed with (B correct, B wrong) across the 400 days, and the test statistic only depends on the two DISCORDANT cells -- days where exactly one model was right and the other wrong -- because days where both agree (both right or both wrong) carry no information about which model is better. This is the binary-outcome, paired-sample analog of the paired t-test for continuous outcomes.`,
    answer: `Don't compare the two accuracy percentages with an independent-samples test -- both models are scored on the SAME 400 days, so their correctness is correlated and the comparison needs to be paired. Build a 2x2 table of which days each model got right, and run McNemar's test, which looks only at the discordant cells (days exactly one model was right) since days both agree on carry no information about which is better. A small or insignificant McNemar statistic means the observed 58% vs 61% gap is consistent with noise given how often the two models actually disagree.`,
    python: `import numpy as np
from scipy.stats import chi2

rng = np.random.default_rng(0)
n_days = 400
a_correct = rng.random(n_days) < 0.58
b_correct = rng.random(n_days) < 0.61

# the 2x2 contingency table of paired outcomes
both_right = (a_correct & b_correct).sum()
both_wrong = (~a_correct & ~b_correct).sum()
a_only = (a_correct & ~b_correct).sum()   # discordant: A right, B wrong
b_only = (~a_correct & b_correct).sum()   # discordant: B right, A wrong

# McNemar's test statistic uses ONLY the discordant pairs
statistic = (abs(a_only - b_only) - 1) ** 2 / (a_only + b_only)  # continuity-corrected
p_value = 1 - chi2.cdf(statistic, df=1)

print("discordant days -- A only:", a_only, " B only:", b_only)
print("McNemar statistic:", round(statistic, 3), " p-value:", round(p_value, 4))`,
    trap: `Running an ordinary two-proportion z-test on 58% vs 61% as if the two samples were independent -- that ignores the pairing entirely and generally gives the wrong standard error (too large if the models' errors are positively correlated, which they usually are for two models looking at the same market), making a real difference look less significant than it is, or occasionally the reverse.`,
    followUp: `What would it mean if a_only and b_only (the discordant counts) are both very small, even though both_right plus both_wrong is large? (It means the two models almost always agree, right or wrong together, so there's very little information in this sample to distinguish them even if 400 days sounds like a lot -- McNemar's test's power depends on the number of discordant pairs, not the total sample size, and a model pair that rarely disagrees needs far more days to resolve a real difference between them.)`,
  },
  {
    id: "qr-stats-20261201-mann-kendall-monotonic-trend",
    module: "stats",
    title: "Mann-Kendall test: checking for a monotonic trend in a noisy decay curve without assuming a linear shape",
    difficulty: "core",
    question: `You suspect a signal's information coefficient has been declining for the past 18 months, but a plot of monthly IC is noisy and doesn't look like a straight line. A linear regression of IC against time gives a small, barely-significant negative slope. How would you test for a genuine monotonic trend without assuming the decay is linear?`,
    thinking: `A linear regression's t-test is really asking "is there a straight-line relationship," which is the wrong question if you only care whether IC has been generally going one direction, not whether that direction happens to be a perfect line -- the true decay could be concave, convex, or stepwise and a linear fit would understate it. The Mann-Kendall test instead asks a purely ordinal question: across every pair of time points, is the later value more often higher or lower than the earlier one? It counts, over all pairs (i, j) with i before j, how often value_j exceeds value_i versus the reverse, and builds a test statistic (S) from that signed count; under the null of no trend, positive and negative pair-comparisons should roughly balance, so S should be near zero, and its sampling distribution (adjusted for ties) gives a p-value for "no monotonic trend" without ever assuming the trend's functional form is linear. It's the trend-detection analog of using Spearman rank correlation instead of Pearson -- robust to the SHAPE of the relationship, sensitive only to its DIRECTION.`,
    answer: `Mann-Kendall tests for a monotonic trend using only the sign of every pairwise comparison across time -- for each pair of points with the earlier one first, does the later value tend to be higher or lower -- rather than fitting a specific functional form. It's robust to a noisy, non-linear decay shape in a way a linear regression's slope test isn't, which makes it the right tool when you believe something is generally trending but don't want to assume it's doing so in a straight line.`,
    python: `import numpy as np
import pandas as pd
from scipy.stats import norm

def mann_kendall(x: np.ndarray) -> tuple[float, float]:
    n = len(x)
    # S = sum over all pairs i<j of sign(x[j] - x[i]) -- purely ordinal, no shape assumed
    s = sum(np.sign(x[j] - x[i]) for i in range(n) for j in range(i + 1, n))

    # variance of S under the null of no trend (tie-corrected would adjust this further)
    var_s = n * (n - 1) * (2 * n + 5) / 18

    if s > 0:
        z = (s - 1) / np.sqrt(var_s)
    elif s < 0:
        z = (s + 1) / np.sqrt(var_s)
    else:
        z = 0.0

    p_value = 2 * (1 - norm.cdf(abs(z)))
    return z, p_value

rng = np.random.default_rng(3)
# a genuinely decaying but noisy, non-linear IC series
months = np.arange(18)
monthly_ic = 0.04 * np.exp(-0.08 * months) + rng.normal(0, 0.01, 18)

z_stat, p_val = mann_kendall(monthly_ic)
print(round(z_stat, 2), round(p_val, 4))
# a large |z| and small p-value support a genuine monotonic decline,
# independent of whether that decline is linear, exponential, or stepwise`,
    trap: `Treating a borderline-significant linear regression slope as the final word on "is there a trend" -- a non-linear but genuinely monotonic decay can produce a weak, barely-significant linear slope purely because a straight line is a poor fit to its true shape, understating how real the trend actually is.`,
    followUp: `What would you do differently if there were lots of tied monthly IC values (say, many months rounded to the same two-decimal IC)? (Use the tie-corrected variance formula for S -- ties reduce the number of informative pairwise comparisons, so the standard variance formula overstates the test's power unless it's adjusted downward for how many tied groups exist and their sizes.)`,
  },
  {
    id: "qr-stats-20261202-incremental-ic-nested-model-test",
    module: "stats",
    title: "Comparing two models' individual IC significance doesn't test whether a new feature adds incremental value",
    difficulty: "hard",
    question: `You already have a baseline model with a known IC (information coefficient -- the correlation between a signal's cross-sectional rank and the asset's forward return). You add one new feature and the augmented model's IC ticks up slightly. Is comparing the two ICs' individual significance levels the right way to decide whether the new feature actually added value?`,
    thinking: `Testing each IC separately against zero answers "is this model's IC significantly different from zero," which is a different, weaker question than "did the second model add genuine incremental information beyond what the first already had." Two models can both have individually significant ICs while being almost entirely redundant -- the new feature might just be correlated with the old one and adding nothing new -- and comparing two separate p-values doesn't test that at all. What you actually want is a test of incremental value: regress forward returns on the baseline signal ALONE, then on baseline-plus-new-feature together, and test whether the new feature's own coefficient is significant once the baseline is already controlled for. This is the same logic as a nested-model F-test in regression: the question isn't "is each piece individually informative," it's "does the larger model explain significantly more than the smaller one already did."`,
    answer: `No -- comparing the two models' individual IC significance tests only asks whether each is different from zero, not whether the new feature adds information BEYOND what the baseline already captures, since two correlated signals can both look individually significant while being largely redundant. Test incremental value directly: regress forward returns on baseline alone and on baseline-plus-new-feature, and check whether the new feature's coefficient remains significant with the baseline already in the model, the same logic as a nested-model F-test.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(7)
n = 2000
baseline = rng.normal(size=n)
# the new feature is MOSTLY just a noisy copy of baseline -- redundant,
# not genuinely new information, even though it correlates with returns
new_feature = 0.8 * baseline + rng.normal(scale=0.6, size=n)
fwd_return = 0.03 * baseline + rng.normal(scale=1.0, size=n)

# baseline-only model
X_base = sm.add_constant(baseline)
fit_base = sm.OLS(fwd_return, X_base).fit()

# augmented model: baseline AND the new feature together
X_aug = sm.add_constant(np.column_stack([baseline, new_feature]))
fit_aug = sm.OLS(fwd_return, X_aug).fit()

print("baseline coef p-value:                      ", round(fit_base.pvalues[1], 4))
print("new feature's p-value WITH baseline controlled:", round(fit_aug.pvalues[2], 4))
# the new feature's own p-value, once baseline is already in the model,
# is what actually answers "did it add incremental value"`,
    trap: `Running the new feature's IC test in isolation (ignoring the baseline entirely) and concluding it "works" because it's individually significant -- that conclusion says nothing about whether it's redundant with a signal you already have, which is the only question that matters for deciding whether to actually add it to a live model.`,
    followUp: `If the new feature and the baseline are correlated but the new feature still carries real incremental information, will its p-value in the augmented regression necessarily be smaller than its own univariate IC's p-value? (Not necessarily -- controlling for a correlated baseline can either sharpen or dilute the new feature's apparent significance depending on the sign and strength of that correlation; it can look weaker in the augmented model than alone if the baseline absorbs some of the same variance, which is still the correct answer to "does it add value beyond the baseline," even though it feels counterintuitive.)`,
  },
  {
    id: "qr-stats-20261203-pairwise-correlation-matrix-not-psd",
    module: "stats",
    title: "A correlation matrix built from pairwise-complete observations on ragged histories isn't guaranteed to be a valid correlation matrix at all",
    difficulty: "warmup",
    question: `You compute df.corr() across 8 names where each one has its own ragged history of missing days (different listing dates, different data gaps), so every pairwise correlation is calculated from a different, only partially-overlapping subset of dates -- that's pandas's default "pairwise complete observations" behavior. Can you always hand this matrix to a mean-variance optimizer or a risk model the same way you would a correlation matrix computed from one shared, complete sample?`,
    thinking: `A valid correlation (or covariance) matrix has a structural property called positive semi-definiteness: for ANY vector of portfolio weights, w transpose times the matrix times w must come out non-negative, because that quantity is a variance, and variance can't be negative. This property is guaranteed automatically when every pairwise correlation is computed from the SAME shared sample -- the matrix is mathematically constructed from one consistent set of observations, which forces internal consistency between all the pairwise numbers. Pairwise-complete-observations breaks that guarantee: correlation(A,B) might come from dates 1-40, correlation(B,C) from dates 30-70, and correlation(A,C) from dates 50-90 -- three numbers each individually a legitimate correlation, but computed from three different samples with no requirement that they be mutually consistent with any single underlying joint distribution. Stitch enough of these together and you can get a matrix with a negative eigenvalue, which means there's some portfolio of these names for which the matrix predicts negative variance -- a mathematical impossibility that will produce nonsensical or outright broken results the moment an optimizer tries to use it.`,
    answer: `No -- pairwise-complete-observations computes each entry from a different, independently-chosen subset of overlapping dates, so there's no guarantee the resulting matrix is internally consistent with any single joint distribution. Stack enough ragged histories together and you can get a matrix with a negative eigenvalue, meaning it implies negative variance for some portfolio -- mathematically impossible, and it will break or silently corrupt anything downstream that assumes a valid covariance structure, like a mean-variance optimizer. Check with np.linalg.eigvalsh before using it, and if it fails, either restrict to a common complete-case window or shrink the matrix toward a well-conditioned target (e.g. the identity) until the smallest eigenvalue clears zero.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(16)
n, k = 25, 8
df = pd.DataFrame(rng.normal(size=(n, k)), columns=[f"T{i}" for i in range(k)])
mask = rng.random((n, k)) < 0.5
df = df.mask(mask)  # each name has its own ragged history of missing days

corr = df.corr(min_periods=5)  # pandas default: pairwise-complete observations
eigenvalues, eigenvectors = np.linalg.eigh(corr.values)
print("min eigenvalue:", round(eigenvalues[0], 4))  # negative -- not valid

# the eigenvector of that negative eigenvalue is a set of "portfolio weights"
# for which this matrix predicts a NEGATIVE variance -- nonsensical
worst = eigenvectors[:, 0]
print("implied variance:", round(worst @ corr.values @ worst, 4))

# fix: shrink toward the identity until the smallest eigenvalue clears zero
alpha = 0.0
while eigenvalues[0] < 1e-8 and alpha < 1.0:
    alpha += 0.01
    shrunk = (1 - alpha) * corr.values + alpha * np.eye(k)
    eigenvalues = np.linalg.eigvalsh(shrunk)
print("shrinkage needed:", round(alpha, 2), "-> min eigenvalue:", round(eigenvalues[0], 4))`,
    trap: `Assuming df.corr() always hands back something that qualifies as a "correlation matrix" just because every individual entry is a legitimate number between -1 and 1 -- the entries being individually valid says nothing about whether the matrix as a whole is internally consistent, and that global consistency is exactly what pairwise-complete observations doesn't guarantee.`,
    followUp: `Why doesn't this problem show up with a single shared, complete-case sample (drop any date where ANY name is missing, then compute one correlation matrix from what's left)? (Because every entry is then computed from the identical set of observations, which forces the matrix to be the Gram-matrix-like structure that's automatically positive semi-definite -- the tradeoff is that a complete-case window can throw away most of your history if even one name has sparse data, which is exactly why pairwise estimation is tempting in the first place.)`,
  },
  {
    id: "qr-stats-20261204-benjamini-yekutieli-dependent-tests",
    module: "stats",
    title: "Benjamini-Yekutieli: FDR control when your signal tests aren't independent",
    difficulty: "hard",
    question: `You've screened 300 candidate signals and want to control the false discovery rate at 5%. You know Benjamini-Hochberg assumes the test statistics are independent (or positively dependent in a specific technical sense), but many of your signals are built from overlapping fundamentals and will be correlated in ways you can't easily characterize. What do you reach for instead, and what do you give up by using it?`,
    thinking: `Benjamini-Hochberg's FDR guarantee technically only holds under independence or a specific form of positive dependence among the test statistics -- and a pile of signals built from overlapping balance-sheet ratios, shared sector exposures, and common macro drivers very plausibly violates that in ways that are hard to verify directly. Benjamini-Yekutieli is the fix that holds under ARBITRARY dependence structure, with no assumption about how the tests relate to each other at all -- it achieves this by replacing BH's threshold constant with one scaled down by the harmonic sum of 1 through m (roughly ln(m) plus 0.577), which shrinks the threshold slowly but inexorably as the number of tests grows. The cost is real: BY is noticeably more conservative than BH, often by a factor that matters when m is in the hundreds, so you'll certify fewer signals as significant for the same false-discovery-rate target. The honest tradeoff is between a guarantee you can actually trust given correlated inputs, versus statistical power -- and the right call usually depends on how costly a false discovery is relative to a missed one, not on which test happens to pass more signals.`,
    answer: `Benjamini-Yekutieli controls the false discovery rate under arbitrary dependence among the test statistics, unlike Benjamini-Hochberg, which needs independence or positive dependence for its guarantee to actually hold. BY does this by shrinking BH's rejection threshold by a factor of roughly the harmonic number H(m) (about ln(m) plus 0.577), which makes it meaningfully more conservative -- fewer signals get flagged as significant for the same target FDR, but the guarantee actually holds given correlated candidate signals, which plain BH's doesn't promise.`,
    trap: `Running Benjamini-Hochberg on a correlated signal set and reporting its 5% FDR control at face value. The guarantee was never proven to hold under that dependence structure in the first place -- BH can pass through correlated false positives together as a cluster far more often than its stated rate, precisely because a correlated block of noise signals tends to look significant or not significant as a group, not independently.`,
    followUp: `Is there a middle ground, something less conservative than BY but still dependence-aware? (Yes -- permutation-based or bootstrap FDR procedures that empirically estimate the joint null distribution directly from the data's own correlation structure, instead of relying on a worst-case bound that treats every possible dependence structure as equally adversarial.)`,
  },
  {
    id: "qr-stats-20261205-chi-squared-signal-return-independence",
    module: "stats",
    title: "Chi-squared test of independence as a shape-agnostic complement to IC",
    difficulty: "core",
    question: `You've bucketed a signal into quintiles and forward returns into terciles for a given day's cross-section, and want a quick, assumption-light check of whether the signal and forward return are related at all, as a sanity complement to your IC calculation. What test do you reach for, and what does it tell you that IC doesn't?`,
    thinking: `A chi-squared test of independence on the signal-quintile by return-tercile contingency table asks a genuinely different question than IC does. IC, a correlation, tests for a specific functional form -- essentially a monotonic or linear association between the signal and the return -- while the chi-squared test asks whether the JOINT distribution across buckets departs from what independence would predict, with no assumption about the relationship's shape. It would flag a U-shaped pattern (both extreme quintiles predicting high returns, the middle predicting low) that a linear or rank correlation could score as near zero. The tradeoff is power and interpretability: chi-squared needs enough observations per cell to be reliable (a common rule of thumb is an expected count of at least 5), and discretizing into buckets throws away the within-bucket ordering information IC uses directly -- so it's a complement for catching non-monotonic relationships, not a replacement for the IC time series you'd actually trade on.`,
    answer: `A chi-squared test of independence on the signal-quintile by return-tercile contingency table. Unlike IC, it makes no assumption about the relationship's shape, so it can catch a non-monotonic (e.g. U-shaped) pattern that a linear or rank correlation would score as near zero; the cost is it needs enough observations per cell and discards the within-bucket ordering information IC uses directly.`,
    python: `import pandas as pd
import numpy as np
from scipy.stats import chi2_contingency

rng = np.random.default_rng(0)
n = 2000
signal = rng.normal(size=n)

# a deliberately U-shaped relationship: both tails predict high return,
# the middle predicts low return -- nearly invisible to a linear IC
fwd_return = 0.5 * signal**2 + rng.normal(scale=0.3, size=n)

signal_q = pd.qcut(signal, 5, labels=False)
return_t = pd.qcut(fwd_return, 3, labels=False)

contingency = pd.crosstab(signal_q, return_t)
chi2, p_value, dof, expected = chi2_contingency(contingency)

ic = pd.Series(signal).corr(pd.Series(fwd_return), method="spearman")
print("rank IC:", round(ic, 3))            # near zero -- linear IC misses the U-shape
print("chi2 p-value:", round(p_value, 4))  # tiny -- the relationship is real, just not linear`,
    trap: `Running the chi-squared test on buckets built from a small universe (say, under 50-100 names per day) without checking the expected cell counts first. The test's p-value becomes unreliable once expected counts in any cell drop much below 5, and nothing in scipy warns you about it by default.`,
    followUp: `If the test flags a real but non-monotonic relationship, how do you actually trade it? (Not by feeding the raw signal into a linear model -- either bucket it into the discovered shape as a categorical feature, or transform it, e.g. taking the absolute value or the squared deviation from the no-effect point, into something a linear model can pick up.)`,
  },
  {
    id: "qr-stats-20261206-tstat-nonlinear-significance",
    module: "stats",
    title: "A t-stat of 4 isn't \"twice as significant\" as a t-stat of 2 -- the mapping to p-value is highly nonlinear",
    difficulty: "warmup",
    question: `Signal A has a t-stat of 2.0 on its IC; Signal B, tested on the same universe and time period, has a t-stat of 4.0. Is Signal B "twice as significant" as Signal A, and if not, how should you actually think about the gap between those two numbers?`,
    thinking: `A t-stat isn't a percentage or a 0-to-100 confidence score -- it's a count of standard errors the estimate sits away from zero, and the quantity you actually care about, the p-value, is a highly nonlinear function of it. Under a normal approximation the two-sided tail probability shrinks roughly like exp(-t^2/2), so equal-sized increases in t-stat produce wildly different-sized drops in p-value depending on where you start: going from t=0 to t=1 only drops p from 1.0 to about 0.32, while going from t=3 to t=4 -- the same +1 step -- drops p from about 0.0027 to about 0.00006, a roughly 45x change. So Signal B's t-stat of 4 isn't "twice as significant" as Signal A's t-stat of 2 in any useful sense: Signal A sits at p of about 0.045, barely past the conventional 0.05 bar, a coin-flip-adjacent result, while Signal B sits at p of about 0.00006, overwhelming evidence against the null. Comparing two results by the raw ratio of their t-stats, instead of by the p-values or economic sizes they actually imply, is the mistake to avoid.`,
    answer: `No -- a t-stat measures standard errors from zero, and the probability it maps to shrinks roughly like exp(-t^2/2), which is highly nonlinear. Signal A's t-stat of 2 corresponds to a two-sided p-value around 0.045 (barely past the conventional 0.05 cutoff), while Signal B's t-stat of 4 corresponds to a p-value around 0.00006 -- on the order of 700 times smaller, not twice as small. Compare results by the p-value (or the economic size of the effect) they imply, not by the raw ratio of two t-stats.`,
    python: `from scipy.stats import norm

for t in [1.0, 2.0, 3.0, 4.0]:
    p_two_sided = 2 * (1 - norm.cdf(t))
    print(f"t = {t}: two-sided p = {p_two_sided:.6f}")

# going from t=2 to t=4 looks like "doubling" the t-stat, but the
# p-value drops by a factor of roughly 700, not by a factor of 2
p_at_2 = 2 * (1 - norm.cdf(2.0))
p_at_4 = 2 * (1 - norm.cdf(4.0))
print("ratio of p-values:", round(p_at_2 / p_at_4, 1))`,
    trap: `Treating the t-stat itself as an intuitive linear scale -- for instance assuming a t-stat of 3 is "50% more significant" than a t-stat of 2. The t-stat is linear in standard errors by construction, but the quantity you actually care about, how surprising the result would be under the null, is not linear in the t-stat at all.`,
    followUp: `Does this nonlinearity cut the same way at the OTHER end of the scale -- going from t=0.1 to t=0.5? (No, it's the opposite there -- near zero the tail probability is close to 1 regardless, so the same-sized step in t-stat barely moves the p-value at all; the nonlinearity is strongest out in the tail, which is exactly where most real significance decisions actually get made.)`,
  },
  {
    id: "qr-stats-20261208-effect-size-vs-statistical-significance",
    module: "stats",
    title: "A statistically significant IC can still be economically meaningless -- effect size and significance answer different questions",
    difficulty: "warmup",
    question: `You test a signal's daily IC on 15 years of data (roughly 3,750 trading days) and get an average IC of 0.008 with a t-stat of 2.1 -- technically significant at the 5% level. Is this a signal worth trading? What's the gap in that reasoning?`,
    thinking: `A t-stat answers "how confident are we this isn't exactly zero," and that confidence grows with sample size almost independent of how big the effect actually is -- the standard error of a mean shrinks like 1/sqrt(n), so with enough observations even a genuinely tiny true effect eventually clears any significance bar you pick. 15 years of daily data is a lot of observations, more than enough to make an IC of 0.008 -- a genuinely tiny number, when a "good" single-factor IC is often quoted around 0.02-0.05 -- statistically distinguishable from zero. Statistical significance tells you the sign is probably real; it says nothing about whether the SIZE is big enough to survive transaction costs, overcome correlation with other signals already in the book, or be worth the operational complexity of trading it at all. The next question has to be about magnitude and economics, not another test of whether the number is exactly zero.`,
    answer: `A t-stat of 2.1 says the sign of the IC is probably real, not that the IC is big enough to matter -- with ~3,750 observations, even a true IC as small as 0.008 clears conventional significance thresholds, because standard error shrinks with sample size almost independent of effect size. A "good" single-factor IC is typically quoted around 0.02-0.05; 0.008 is small enough that transaction costs or correlation with existing book signals could easily erase any edge. Significance and economic size are different questions -- check the expected Sharpe, costs, and capacity before deciding this is tradeable, not just the p-value.`,
    python: `import numpy as np

n_days = 3750
ic_mean = 0.008
ic_std = 0.25  # typical daily cross-sectional IC dispersion, for illustration

t_stat = ic_mean / (ic_std / np.sqrt(n_days))
print(round(t_stat, 2))  # ~1.96 -- borderline "significant" purely from large n

# the same t-stat bar reached by a MUCH larger, more economically
# serious IC needs far fewer observations to clear it
ic_mean_big = 0.03
n_needed = (1.96 * ic_std / ic_mean_big) ** 2
print(round(n_needed))  # a fraction of the days needed for the tiny IC above`,
    trap: `Treating "passed the significance test" as the finish line for signal evaluation. A larger dataset makes it progressively EASIER for a trivially small effect to look significant, which is backwards from the intuition that more data makes a result more trustworthy in every sense that matters.`,
    followUp: `If a competitor's backtest reports the SAME IC of 0.008 but on only 2 years of data instead of 15, does that change how seriously you take it? (Yes -- with only ~500 observations the same 0.008 IC is far less likely to have cleared significance by chance alone, so a smaller sample clearing the bar with the same effect size is arguably a stronger result, not a weaker one.)`,
  },
  {
    id: "qr-stats-20261209-simpsons-paradox-ic-by-sector",
    module: "stats",
    title: "Simpson's paradox in signal evaluation: a signal's pooled IC is positive, but negative within every single sector",
    difficulty: "hard",
    question: `You compute a signal's rank IC (the Spearman correlation between the signal and next-day return) pooled across your whole universe on a given day and get a healthy positive number. Breaking that same day's data out by sector, the IC is NEGATIVE within every single sector. How can both of those be true at once, and which number should actually drive whether you trade the signal?`,
    thinking: `This is Simpson's paradox: an association visible in pooled data can reverse once you condition on a confounding grouping variable -- here, sector. It happens when the signal is correlated with WHICH sector a stock belongs to, and sector itself is correlated with that day's return (one sector just had an unusually strong or weak day), even though within each sector the signal's own relationship to return runs the other way. The pooled correlation then partly measures "which sector is this stock in," not what the signal says about return, because the signal is accidentally doing double duty as a sector bet. The number to trust is almost always the within-sector relationship, because a sector-neutral book -- which most long-short books effectively are -- would experience exactly that within-sector relationship when trading the signal, not the pooled illusion.`,
    answer: `Simpson's paradox: the signal happens to correlate with sector membership, and sector correlates with that day's return, so the pooled IC is partly just measuring an accidental sector bet, not the signal's real within-sector relationship. If your book is sector-neutral (most are), what you'd actually experience trading this signal is the within-sector IC -- negative here -- not the pooled number. Compute and trust the sector-neutralized IC (average each sector's own IC, or IC on sector-demeaned signal and return) over the pooled figure whenever sector exposure isn't itself a deliberate bet.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
n = 200

# two sectors where the signal is NEGATIVELY related to return WITHIN each
# sector, but sector itself drives most of the pooled return spread
tech = pd.DataFrame({"signal": rng.normal(1.0, 0.3, n), "sector": "tech"})
tech["ret"] = -0.5 * tech["signal"] + 0.05 + rng.normal(scale=0.1, size=n)  # tech's good day

energy = pd.DataFrame({"signal": rng.normal(-1.0, 0.3, n), "sector": "energy"})
energy["ret"] = -0.5 * energy["signal"] - 0.05 + rng.normal(scale=0.1, size=n)  # energy's bad day

df = pd.concat([tech, energy], ignore_index=True)

pooled_ic = df["signal"].corr(df["ret"], method="spearman")
within_sector_ic = df.groupby("sector").apply(
    lambda g: g["signal"].corr(g["ret"], method="spearman")
)

print("pooled IC:        ", round(pooled_ic, 3))                  # positive -- an illusion
print("within-sector IC: ", within_sector_ic.round(3).to_dict())  # negative in both`,
    trap: `Checking IC only at the pooled, whole-universe level because it's the simplest number to compute, and treating a positive pooled result as confirmation the signal works. Any signal correlated with a persistent grouping (sector, country, market-cap bucket) needs its IC checked within that grouping before the pooled headline number is trusted at all.`,
    followUp: `Would demeaning the signal by sector before computing one pooled IC give the same answer as averaging each sector's own IC? (Close, but not identical -- demeaning removes sector-level differences from the signal before correlating in one pass, while averaging per-sector ICs computes each sector's relationship separately and combines after; the two coincide when sectors are similar in size and dispersion, and can diverge when they aren't.)`,
  },
  {
    id: "qr-stats-20261210-newey-west-autocorrelated-ic-tstat",
    module: "stats",
    title: "A plain standard error on a daily IC time series overstates significance when the IC series itself is autocorrelated -- Newey-West corrects it",
    difficulty: "hard",
    question: `You compute a signal's daily rank IC over 3 years and get a t-stat (mean IC divided by the naive standard error of the mean) of 3.1 -- comfortably significant. But the daily IC series itself is noticeably autocorrelated: a good day tends to follow a good day. Does the naive t-stat still mean what you think it means?`,
    thinking: `The naive standard-error-of-the-mean formula, std divided by sqrt(n), assumes every daily IC observation is an INDEPENDENT draw, so each extra day of data contributes a full, fresh unit of information. When the IC series is autocorrelated, consecutive days aren't independent -- they carry overlapping, partially redundant information, common when the IC is computed off a slow-moving feature, or the strategy's signal itself decays over several days rather than resetting daily -- so n days of data carry fewer than n independent units of real information, meaning the naive formula understates the TRUE standard error and the naive t-stat is inflated above what the data can actually support. The Newey-West correction estimates a standard error that accounts for a chosen number of autocorrelation lags, explicitly down-weighting the overlapping information rather than counting every day as if it were a fresh independent observation.`,
    answer: `No -- the naive std/sqrt(n) standard error assumes every day is an independent observation, so autocorrelated IC days are carrying overlapping, redundant information that the naive formula counts as if it were fully new each day, understating the true standard error and inflating the t-stat. Use a Newey-West (heteroskedasticity-and-autocorrelation-consistent) standard error instead, which explicitly accounts for a chosen number of autocorrelation lags before computing the t-stat.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 750

# an IC series with positive day-to-day autocorrelation, not i.i.d. noise
eps = rng.normal(0, 0.2, n)
ic = np.zeros(n)
for t in range(1, n):
    ic[t] = 0.3 * ic[t - 1] + eps[t]
ic += 0.015  # small genuine positive mean IC on top of the AR(1) noise

naive_se = ic.std(ddof=1) / np.sqrt(n)
naive_t = ic.mean() / naive_se

# Newey-West SE via OLS of ic on a constant, with HAC (lag-adjusted) covariance
model = sm.OLS(ic, np.ones(n)).fit(cov_type="HAC", cov_kwds={"maxlags": 10})

print("naive t-stat:     ", round(naive_t, 2))
print("Newey-West t-stat:", round(model.tvalues[0], 2))
# the HAC-corrected t-stat comes out noticeably lower -- the naive
# version overstated how much independent evidence 750 days really gives`,
    trap: `Assuming "autocorrelation is a time-series-specific concern that doesn't apply to IC testing" because IC itself isn't a price series. IC is just a time series like any other, and any time series with momentum in it needs the same standard-error correction, regardless of what the series represents economically.`,
    followUp: `How many lags should you use for a daily IC series? (A common rule of thumb is around n^(1/4), or a number validated against how long the IC series' own autocorrelation function takes to decay to roughly zero -- too few lags under-corrects, too many adds noise to the standard-error estimate itself.)`,
  },
  {
    id: "qr-stats-20261211-hit-rate-exact-zero-return-days",
    module: "stats",
    title: "A signal's hit rate depends on what you do with days the forward return is exactly zero -- counting them as a miss, or dropping them, can move the reported number without any change to the signal itself",
    difficulty: "hard",
    question: `You report your signal's hit rate as "percent of days the sign of the signal matched the sign of the next day's return." On a dataset with a meaningful number of exactly-zero return days (common with illiquid names, OTC pricing, or coarsely-rounded prices), two teammates compute the hit rate differently and get numbers that disagree by several percentage points even though neither made a coding mistake. What's the actual disagreement, and which convention should you pick?`,
    thinking: `sign(0) is 0, which equals neither +1 nor -1, so a day with an exactly-zero forward return can never "match" a nonzero signal sign under a strict equality rule -- it's neither a correct call nor an incorrect directional call, it's a day with no direction to have called at all. One convention counts every zero-return day as a miss (treating "no match" as failure), silently penalizing the hit rate on an illiquid name purely for having flat days, which has nothing to do with the signal's actual directional skill. Another convention drops zero-return days from both the numerator and denominator entirely, measuring hit rate conditional on the market having actually moved, which is usually the more economically meaningful question since you can't profit from correctly "predicting" a day where nothing happened anyway. The right choice depends on what hit rate is meant to answer, but it has to be stated explicitly and applied consistently -- it's not a detail you can leave implicit and expect two people's numbers to agree.`,
    answer: `sign(0) equals neither +1 nor -1, so a zero-return day structurally can't "match" any nonzero signal call -- it's a no-direction day, not a correct or incorrect one. Counting it as a miss penalizes hit rate purely for illiquidity or price rounding, unrelated to directional skill; dropping zero-return days from both numerator and denominator measures hit rate conditional on the market actually moving, usually the more economically meaningful number since there's nothing to profit from on a flat day. Pick one convention explicitly and state it -- it's not safe to leave implicit.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
signal_sign = rng.choice([-1, 1], size=500)

# simulate an illiquid name: plenty of exactly-zero forward returns
forward_return = rng.choice([-0.01, 0.0, 0.01], size=500, p=[0.3, 0.3, 0.4])
correct_direction = np.sign(forward_return) == signal_sign

# convention A: every zero-return day counts as a miss (denominator = all days)
hit_rate_all_days = correct_direction.mean()

# convention B: drop zero-return days from both numerator and denominator
nonzero_mask = forward_return != 0
hit_rate_nonzero_only = correct_direction[nonzero_mask].mean()

print("hit rate counting zero-return days as misses:", round(hit_rate_all_days, 3))
print("hit rate excluding zero-return days:         ", round(hit_rate_nonzero_only, 3))`,
    trap: `Assuming the disagreement must be a bug in one teammate's code because "hit rate" sounds like an unambiguous quantity. It's a genuinely underspecified metric the moment zero-return days exist in meaningful numbers, and both computations can be completely correct implementations of two different definitions.`,
    followUp: `Does this matter for a highly liquid large-cap universe? (Much less -- exact-zero daily returns are rare for liquid names, so the two conventions nearly coincide; the issue specifically shows up wherever flat days are common, illiquid names, coarse tick sizes, or low-frequency OTC pricing.)`,
  },
  {
    id: "qr-stats-20261212-correlation-vs-cointegration-pairs-trade",
    module: "stats",
    title: "Two price series can be highly correlated in daily returns without being cointegrated in levels -- only the second property gives you a spread that actually mean-reverts",
    difficulty: "warmup",
    question: `You're screening for pairs-trade candidates by ranking pairs on the correlation of their daily returns. Your top-ranked pair has a 0.9 return correlation, but when you actually trade the price spread, it never comes back -- it drifts away indefinitely. What did the correlation screen miss?`,
    thinking: `Return correlation measures whether two series tend to move in the same direction on the same day -- a statement entirely about their short-run CHANGES. It says nothing about whether their price LEVELS stay tethered to each other over time: two series can move together day to day (high return correlation) while each is still its own random walk, drifting apart permanently, if the correlation is really just picking up that both tend to rise on up-market days. Cointegration is the levels question: does some linear combination of the two price levels (the spread, at the right hedge ratio) form a STATIONARY series that reverts to a stable mean, instead of wandering forever the way each series does on its own. A pairs trade is a direct bet on that spread mean-reverting, which is exactly what a cointegration test (Engle-Granger, or Johansen for more than two series) checks for, and plain return correlation simply does not.`,
    answer: `Correlation measures whether returns move together day to day; cointegration measures whether price LEVELS stay tethered together over time, which is what a mean-reverting spread actually requires. Two series can have high return correlation while each wanders off as its own independent random walk with no stable relationship between their levels -- exactly the pair that looks great on a correlation screen and never mean-reverts in practice. Screen for cointegration on price levels (Engle-Granger or Johansen test), not correlation of returns, whenever the trade itself is a bet on reversion.`,
    python: `import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import coint

rng = np.random.default_rng(0)
n = 500

# a shared market-wide shock drives both series' daily moves (high return
# correlation), but each also carries its own independent cumulative drift,
# so their LEVELS have no stable, mean-reverting relationship
common_shock = rng.normal(0, 1, n)
price_a = 100 + np.cumsum(common_shock + rng.normal(0, 0.1, n))
price_b = 100 + np.cumsum(common_shock + rng.normal(0, 0.1, n))

return_corr = pd.Series(np.diff(price_a)).corr(pd.Series(np.diff(price_b)))
_, coint_pvalue, _ = coint(price_a, price_b)

print("return correlation:    ", round(return_corr, 3))
# high, often 0.9+, since both series share the same daily shock
print("cointegration p-value: ", round(coint_pvalue, 3))
# not small -- the test can't reject "no cointegration," matching the
# observed fact that the spread just drifts instead of mean-reverting`,
    trap: `Ranking pairs-trade candidates by return correlation as a proxy for "they'll mean-revert together." It's the wrong statistical object entirely -- correlation is about changes, cointegration is about levels.`,
    followUp: `Can a pair be cointegrated with low return correlation? (Yes, at least in principle -- correlation and cointegration are different, non-nested properties of the data, though in practice a genuinely cointegrated pair usually does also show meaningfully positive return correlation.)`,
  },
  {
    id: "qr-stats-20261213-ic-significance-test-biased-by-held-days-filter",
    module: "stats",
    title: "Computing IC only over the days a position actually survived a stop-loss or liquidity filter overstates significance -- the dropped days weren't a random subset",
    difficulty: "core",
    question: `Your signal's book applies a stop-loss: any name that draws down more than 8% intraday gets exited and excluded from that day's forward-return calculation going forward. When you compute the signal's IC time series and t-stat for a report, should you average IC only over days where no stop-loss fired, or over every day the signal produced a prediction regardless of what happened afterward?`,
    thinking: `A t-test on a mean assumes the sample you're averaging over is the right population to be asking the question about, not a population that's been filtered by the very outcome you're trying to measure. The stop-loss doesn't fire randomly -- it fires disproportionately on the days the signal's prediction was about to be most wrong, which is exactly the tail the IC calculation is supposed to be penalized for. If you exclude stopped-out names from the IC average, you're computing "how good was the signal, conditional on it not having just been very wrong" -- a survivorship filter applied to the significance test itself, not just to the P&L. The resulting IC and its t-stat will look better and more significant than the signal's true unconditional forecasting power, because the sample has been curated after the fact by an outcome-dependent rule. The fix is to compute IC over every prediction the signal made, whether or not a downstream risk rule later intervened on that position -- the stop-loss is a portfolio-construction decision, not evidence that the forecast itself should be excluded from the forecast-quality measurement.`,
    answer: `Average IC over every day the signal made a prediction, not just the days a position survived without the stop-loss firing. The stop-loss doesn't exclude days at random -- it disproportionately removes the days the signal was most wrong, so conditioning the significance test on "didn't get stopped out" is an outcome-dependent filter on the very thing you're testing. That inflates both the IC and its t-stat relative to the signal's true unconditional forecasting power. The stop-loss is a risk-management decision about position sizing, not a reason to exclude that prediction from a measure of forecast quality.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(7)
n_days = 500
signal = rng.normal(size=n_days)
fwd_ret = 0.15 * signal + rng.normal(scale=1.0, size=n_days)  # modest genuine edge

# the stop-loss fires preferentially when the realized return was very bad --
# i.e. it's correlated with the very thing we're about to measure IC against
stopped_out = fwd_ret < np.quantile(fwd_ret, 0.10)  # worst 10% of days

ic_all_days = pd.Series(signal).corr(pd.Series(fwd_ret))
ic_survivors_only = pd.Series(signal[~stopped_out]).corr(pd.Series(fwd_ret[~stopped_out]))

print(f"IC over every prediction:        {ic_all_days:.3f}")
print(f"IC over stop-loss survivors only: {ic_survivors_only:.3f}")
# the survivors-only IC comes out higher -- removing the worst-outcome days
# mechanically improves the correlation with that same outcome variable`,
    trap: `Reasoning that excluding stopped-out days is fine because "the stop-loss already happened, so those returns aren't realistic anyway" -- that confuses the P&L calculation (where the stop-loss genuinely did cap the realized loss) with the forecast-quality calculation (where the signal's prediction for that day is still a real data point about how good the signal is).`,
    followUp: `Would the same bias appear if you instead excluded days with missing or halted price data from the IC calculation? (Only if the missingness itself is correlated with the forward return outcome -- a halt right before a bad earnings surprise is not a random omission either, so the same "is the filter outcome-dependent" question applies to any exclusion rule, not just stop-losses.)`,
  },
  {
    id: "qr-stats-20261214-row-level-split-leaks-cross-sectional-correlation",
    module: "stats",
    title: "A random train/test split by ROW leaks information through same-day cross-sectional correlation, even with zero time-based lookahead in the split itself",
    difficulty: "hard",
    question: `You're validating a cross-sectional model on panel data (date x ticker rows). To avoid the classic time-series leak, you're careful to split by DATE -- train on dates before a cutoff, test strictly after. A colleague instead splits at the ROW level: randomly assign 80% of all (date, ticker) rows to train and 20% to test, with every date represented on both sides. No test row's date is ever chronologically before a train row's date, so by the usual time-leakage check, nothing looks wrong. Why is this still a leak?`,
    thinking: `The time-leakage check you're running -- "is any test row chronologically before a train row" -- only catches leakage that flows through TIME. Here every date appears in both train and test, so there's no row that's literally from the future relative to any other row; the leak is a different mechanism entirely. On most trading days, a huge fraction of a stock's return is driven by a common market-wide or sector-wide move -- the thing factor models call systematic risk -- so many tickers on the SAME date move together. If 80% of March 4th's names are in train and 20% are in test, a model with any capacity to pick up on that day's shared market-wide shock (even indirectly, through features correlated with it) effectively gets to see a noisy sample of "what March 4th actually did" during training, then gets tested on more rows from that exact same realized day. That's not the model learning anything general about your signal; it's partially memorizing the realized outcome of specific dates it was never supposed to have fully seen, through its train-side siblings. The fix has to split at the DATE level, not the row level, precisely because the unit that needs to be held out is "an entire realized market day," not an individual (date, ticker) observation that happens to share a date with observations the model already trained on.`,
    answer: `The time-order check only catches leakage that flows through chronology, but this leak flows through cross-sectional correlation within the same date -- most tickers share exposure to that day's common market move, so if 80% of a date's rows are in train, the model has effectively already seen a noisy sample of what that specific day actually did before being tested on the other 20% of the same day. No test row is from the future, but the test set still isn't a genuine out-of-sample realization. The fix is to split by date (or by a date-blocked k-fold), never by individual row, so an entire day is either fully in train or fully held out.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
dates = pd.date_range("2024-01-01", periods=5, freq="D")
tickers = [f"T{i}" for i in range(50)]

rows = []
for d in dates:
    market_shock = rng.normal(0, 1)          # one shared shock per date
    idio = rng.normal(0, 1, size=len(tickers))  # independent per name
    ret = 0.8 * market_shock + 0.2 * idio
    rows.append(pd.DataFrame({"date": d, "ticker": tickers, "ret": ret}))
panel = pd.concat(rows, ignore_index=True)

# WRONG: random row-level split puts some of EVERY date's shared shock
# into train, leaking that date's realized outcome into the test rows
# that share the same date
row_level_test = panel.sample(frac=0.2, random_state=1)
shared_dates = row_level_test["date"].isin(panel["date"].unique())
print("row-level test rows share a date with train rows:", shared_dates.all())

# RIGHT: hold out whole dates -- no date appears on both sides
test_dates = dates[-1:]
date_level_test = panel[panel["date"].isin(test_dates)]
date_level_train = panel[~panel["date"].isin(test_dates)]
print("any overlapping dates:",
      bool(set(date_level_test["date"]) & set(date_level_train["date"])))`,
    trap: `Checking only "is any test observation chronologically earlier than a train observation" and concluding the split is safe once that's false -- that check catches time-based lookahead specifically, and says nothing about cross-sectional leakage through shared same-day market moves, which is a completely separate failure mode with its own separate fix.`,
    followUp: `Does the same risk apply to a model trained across MULTIPLE independent markets (say, US and Japan equities) if you split by row across both? (Less severely between markets with low correlation to each other, but it still fully applies WITHIN each market's own dates -- splitting by row still leaks the US market's March 4th outcome into a US test row from the same date, even if Japan's dates are unaffected by it.)`,
  },
  {
    id: "qr-stats-20261215-lo-sharpe-standard-error-autocorrelation",
    module: "stats",
    title: "A reported Sharpe ratio needs its own standard error -- and the naive formula overstates confidence when daily returns are autocorrelated",
    difficulty: "hard",
    question: `You backtest two strategies: Strategy A has a Sharpe of 1.8 computed from i.i.d.-looking daily returns; Strategy B also has a Sharpe of 1.8, but its daily returns have meaningful positive autocorrelation, common in illiquid or infrequently-marked assets. Should you trust both Sharpe ratios equally?`,
    thinking: `The textbook standard error for a sample Sharpe ratio, roughly sqrt((1 + 0.5*SR^2) / n), assumes the underlying returns are i.i.d. -- independent draws with no memory from one day to the next. Positive autocorrelation means the series has effectively fewer independent observations than its raw day count suggests, because each new day's return is partly predictable from the last one, so it carries less NEW information than a truly independent draw would. Lo (2002) derived the correction: the autocorrelation-adjusted standard error scales up the naive one using the sum of the return series's own autocorrelations at increasing lags, and the more positive that autocorrelation, the bigger the inflation. Practically, Strategy B's 1.8 Sharpe is a noisier estimate than Strategy A's identical-looking 1.8 -- same point estimate, visibly wider confidence interval -- which matters directly for deciding whether two strategies' Sharpes are even statistically distinguishable.`,
    answer: `No -- the naive Sharpe standard error formula assumes i.i.d. returns, and positive autocorrelation means fewer effectively-independent observations than the raw sample size implies, so the true uncertainty is larger than the naive formula shows. Lo (2002)'s autocorrelation-adjusted standard error inflates the naive one using the return series's own autocorrelation structure, so two strategies with an identical point-estimate Sharpe of 1.8 can have very different confidence intervals once one of them has autocorrelated returns.`,
    python: `import numpy as np

def sharpe_se_naive(sharpe: float, n: int) -> float:
    # textbook i.i.d. formula -- ignores any autocorrelation in returns
    return np.sqrt((1 + 0.5 * sharpe ** 2) / n)

def sharpe_se_lo(sharpe: float, n: int, autocorrs: np.ndarray) -> float:
    # Lo (2002): inflate the naive SE using the sum of lag-k autocorrelations,
    # each downweighted by how many lags remain -- a Newey-West-style correction
    q = len(autocorrs)
    correction = 1 + 2 * sum((1 - (k + 1) / q) * autocorrs[k] for k in range(q))
    return sharpe_se_naive(sharpe, n) * np.sqrt(correction)

n = 756  # roughly 3 years of daily data
sharpe = 1.8

se_a = sharpe_se_naive(sharpe, n)                                       # i.i.d. strategy
se_b = sharpe_se_lo(sharpe, n, autocorrs=np.array([0.3, 0.15, 0.05]))   # autocorrelated

print(round(se_a, 3))  # naive SE -- same formula either way if you ignore autocorrelation
print(round(se_b, 3))  # meaningfully larger -- B's 1.8 is a noisier estimate than A's`,
    trap: `Comparing two Sharpe ratios as if the point estimate alone settles which strategy is better, without asking whether either number's confidence interval is even narrow enough to distinguish it from the other, or from zero.`,
    followUp: `Why would an illiquid asset's returns be autocorrelated in the first place? (Infrequent or stale marking -- if a position's price only gets updated every few days, a big move gets smeared across the days until the next real mark, creating smoothing-induced autocorrelation that's an artifact of the marking process, not real return predictability.)`,
  },
  {
    id: "qr-stats-20261216-deflated-sharpe-multiple-testing",
    module: "stats",
    title: "The deflated Sharpe ratio corrects for multiple testing when you've backtested many strategy variants and report only the best one's Sharpe",
    difficulty: "hard",
    question: `You grid-searched 200 variants of a signal -- different lookback windows, different thresholds -- and the best one has an in-sample Sharpe of 2.1. Your manager asks: is that actually a good strategy, or did you just get lucky after enough tries? How do you answer that quantitatively, not just with a gut feeling?`,
    thinking: `Testing 200 variants and reporting the best Sharpe is a multiple-comparisons problem, the same one that shows up in A/B testing or genomics: even if every variant were pure noise with zero true skill, the maximum of 200 noisy Sharpe estimates is expected to look impressively high purely from the width of the sampling distribution and how many draws you took from it. The deflated Sharpe ratio (Bailey and Lopez de Prado) adjusts for exactly this -- it computes the probability the observed Sharpe exceeds what you'd expect as the MAXIMUM of that many independent trials under the null of zero true skill, accounting for the number of trials, the correlation between them, and the sample's skew and kurtosis. A high raw Sharpe after 200 tries deflates a lot; the same Sharpe found on the first and only try you ran deflates much less.`,
    answer: `Reporting the best of 200 tried variants is a multiple-comparisons problem -- the maximum of many noisy estimates looks good even under zero true skill, purely from how many draws you took. The deflated Sharpe ratio adjusts the raw Sharpe for the number of trials (and their correlation, skew, and kurtosis), giving the probability the true Sharpe is actually positive after accounting for how much search you did to find it.`,
    python: `import numpy as np
from scipy import stats

def deflated_sharpe_ratio(observed_sharpe: float, n_trials: int, n_obs: int,
                           skew: float = 0.0, kurtosis: float = 3.0) -> float:
    # expected max Sharpe across n_trials independent noise-only draws --
    # this is the benchmark the observed Sharpe needs to beat, not zero
    euler_gamma = 0.5772
    expected_max_sr = (1 - euler_gamma) * stats.norm.ppf(1 - 1 / n_trials) \\
        + euler_gamma * stats.norm.ppf(1 - 1 / (n_trials * np.e))
    # variance of the Sharpe estimator itself, adjusted for skew/kurtosis of returns
    sr_std = np.sqrt((1 - skew * observed_sharpe + (kurtosis - 1) / 4 * observed_sharpe ** 2) / (n_obs - 1))
    # probability the TRUE sharpe exceeds the expected-by-luck benchmark
    return stats.norm.cdf((observed_sharpe - expected_max_sr) / sr_std)

dsr = deflated_sharpe_ratio(observed_sharpe=2.1, n_trials=200, n_obs=756)
print(round(dsr, 3))
# far below the naive confidence a 2.1 Sharpe alone would suggest`,
    trap: `Treating the best Sharpe out of a search as if it were a single pre-registered hypothesis test -- the more variants you tried, the higher a raw Sharpe needs to be before it's distinguishable from the best of pure noise.`,
    followUp: `Does this mean you should never search over hyperparameters? (No -- it means you should track and report how many trials you ran, hold out a true out-of-sample period the search never touched, and expect the deflated Sharpe on the held-out period to be the honest number, not the in-sample search-selected one.)`,
  },
  {
    id: "qr-stats-20261217-execution-ab-test-cluster-randomization",
    module: "stats",
    title: "A/B testing two execution algorithms by randomizing at the order level lets both arms trade the same stock at the same moment and contaminate each other's fills",
    difficulty: "hard",
    question: `You want to compare a new execution algo against the current one. The simplest design randomizes each incoming parent order, independently, to algo A or algo B, then compares average slippage across arms. Your head of execution says this design is biased. Why?`,
    thinking: `The implicit assumption behind any A/B test is that one unit's assignment doesn't affect another unit's outcome -- no interference between arms. Order-level randomization violates that immediately in a market: if algo A and algo B are both live right now and happen to be working orders in the SAME stock at the SAME time, each one's trading moves the price and consumes liquidity the other one would otherwise have gotten. The two arms aren't independent observations of "how good is this algo" -- they're two participants in the same order book affecting each other's measured slippage, so a day with both arms active in the same name biases both numbers, not just one. Clustering the randomization at the day level (or the stock level), so only one algo trades a given name on a given day, removes the interference and gives you a comparison that actually isolates the algo, not the algo-vs-algo collision.`,
    answer: `Order-level randomization can put both algos in the same stock at the same time, where each one's trading affects the other's available liquidity and realized slippage -- violating the no-interference assumption any simple A/B comparison relies on. Cluster the randomization by day (or by stock) so only one arm trades a given name at a time, which removes the cross-arm contamination and isolates what's actually being tested.`,
    trap: `Running the order-level design, seeing a clean-looking average slippage difference, and trusting it -- the contamination doesn't show up as noise you can average away, it's a systematic bias that pushes both arms' numbers toward each other exactly on the days they collide.`,
    followUp: `What if you don't have enough volume to cluster by stock without losing power? (Cluster by day instead and accept a longer test window, or use a stratified day-level design that alternates which arm gets priority on contested names, but never go back to pure order-level randomization for names liquid enough that both algos plausibly trade them simultaneously.)`,
  },
  {
    id: "qr-stats-20261218-whites-reality-check-correlated-trials",
    module: "stats",
    title: "White's Reality Check block-bootstraps correlated strategy variants directly, instead of assuming an independent trial count the way the deflated Sharpe ratio does",
    difficulty: "hard",
    question: `You backtested 500 variants of a signal -- different lookback windows, different thresholds -- and the best one has a Sharpe of 1.8. A colleague says you need to correct for having picked the best of 500. How is that correction different from the deflated Sharpe ratio you already know, and why might it matter a lot here specifically?`,
    thinking: `The deflated Sharpe ratio corrects analytically: it assumes (or estimates) a trial count N and the variance of Sharpes across trials, then computes the expected maximum of N correlated-Gaussian draws to set a higher bar for "genuinely significant." That formula needs a trial count and a correlation structure as inputs -- and 500 lookback/threshold variants are usually highly correlated with each other (lookback=20 and lookback=21 produce nearly the same return stream), so treating them as 500 independent trials overstates how much correction is actually warranted. White's Reality Check sidesteps the independence assumption entirely: it block-bootstraps the ACTUAL historical return streams of all 500 variants together, preserving their true cross-correlation and serial dependence, and directly asks what fraction of bootstrap resamples produce a best-of-500 Sharpe at least as high as the observed 1.8. That empirical p-value is correct regardless of how correlated the trials turn out to be, because the resampling itself carries that correlation -- no independence assumption to get wrong.`,
    answer: `Deflated Sharpe corrects analytically using an assumed trial count and independence structure, which breaks down when your 500 variants are highly correlated with each other. White's Reality Check instead block-bootstraps the realized return streams of all 500 variants jointly, preserving their actual correlation and autocorrelation, and computes an empirical p-value for the best-of-500 result directly from the resampling -- with no independence assumption to misjudge.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_days, n_variants, block = 500, 500, 10

# toy correlated variants: a common factor plus small idiosyncratic noise,
# standing in for "lookback=20 and lookback=21 behave almost identically"
common = rng.normal(0, 0.01, n_days)
variant_returns = common[:, None] + rng.normal(0, 0.002, (n_days, n_variants))
observed_best_sharpe = (variant_returns.mean(0) / variant_returns.std(0) * np.sqrt(252)).max()

def block_bootstrap_best_sharpe(returns, block):
    n = len(returns)
    starts = rng.integers(0, n - block, size=n // block)
    idx = np.concatenate([np.arange(s, s + block) for s in starts])
    sample = returns[idx]
    sharpes = sample.mean(0) / sample.std(0) * np.sqrt(252)
    return sharpes.max()

boot_best = np.array([block_bootstrap_best_sharpe(variant_returns, block) for _ in range(200)])
p_value = (boot_best >= observed_best_sharpe).mean()
print(round(observed_best_sharpe, 2), round(p_value, 3))`,
    trap: `Plugging 500 straight into the deflated Sharpe formula as "number of independent trials" without checking how correlated those trials' return streams actually are -- near-duplicate variants should count as far fewer effective independent tests than the raw count suggests, so the analytic correction can be badly miscalibrated relative to what resampling the real data would show.`,
    followUp: `What does Hansen's SPA (Superior Predictive Ability) test improve on top of the Reality Check? (It down-weights or drops variants that couldn't plausibly have beaten the benchmark in the first place, rather than letting every one of the 500 -- including obviously bad ones -- dilute the test's power the way the original Reality Check does.)`,
  },
  {
    id: "qr-stats-20261219-cluster-standard-errors-panel-regression",
    module: "stats",
    title: "A cross-sectional regression of stock-date observations needs standard errors clustered by date, by entity, or both -- a plain OLS standard error assumes independence that panel data never actually has",
    difficulty: "core",
    question: `You pool five years of monthly stock-date observations -- roughly 500 stocks times 60 months, about 30,000 rows -- and run one big OLS regression of forward return on a value signal, computed all at once rather than month by month. The plain OLS standard error on the value coefficient looks tiny and highly significant. Your interviewer asks why that number is almost certainly wrong, and what you should report instead.`,
    thinking: `Plain OLS standard errors assume every one of the 30,000 residuals is an independent draw -- ask whether that's remotely true here. Within a single month, hundreds of stocks share that month's macro shock, so their residuals move together; that's cross-sectional correlation, and it means the effective number of independent observations per month is much closer to 1 than to 500, not because the regression breaks, but because the i.i.d. assumption behind the standard-error FORMULA breaks while the point estimate itself stays fine. Separately, within a single stock's own 60-month history, this month's residual is correlated with last month's -- momentum, slow-moving characteristics, persistent mispricing -- so there's a second, different source of non-independence along the time dimension for a given entity. Treating all 30,000 rows as independent inflates the denominator's implied sample size and manufactures a standard error far smaller, and a t-stat far larger, than the data's true information content supports. The fix is clustering standard errors by whichever dimension(s) the correlation actually lives in: cluster by date alone if you believe cross-sectional correlation dominates and residuals across different stocks in different months are independent, cluster by entity alone if persistence within a stock over time dominates and different stocks are independent of each other, or two-way cluster by both date and entity (Thompson's / Cameron-Gelbach-Miller two-way clustering) when both forms of correlation are present, which is the realistic case for most return-prediction panels.`,
    answer: `Plain OLS standard errors assume all 30,000 stock-month residuals are independent draws, but they aren't along either dimension -- stocks within the same month share macro shocks (cross-sectional correlation), and a given stock's residuals persist across its own months (time-series correlation). Treating the row count as the effective sample size manufactures a standard error far smaller than the data's real information content supports. Cluster the standard errors instead: by date if cross-sectional correlation dominates, by entity if within-stock persistence dominates, or two-way by both when both are present, which is the usual case for a pooled stock-month return regression.`,
    python: `import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

rng = np.random.default_rng(0)
n_stocks, n_months = 500, 60
dates = np.repeat(np.arange(n_months), n_stocks)
stocks = np.tile(np.arange(n_stocks), n_months)

# build in BOTH correlation sources: a shared monthly shock, and a
# persistent stock-level effect -- exactly what a real panel has
month_shock = rng.normal(0, 1, n_months)[dates]
stock_effect = rng.normal(0, 1, n_stocks)[stocks]
value_signal = rng.normal(0, 1, n_stocks * n_months)
noise = rng.normal(0, 1, n_stocks * n_months)

fwd_return = 0.01 * value_signal + 0.5 * month_shock + 0.5 * stock_effect + noise
df = pd.DataFrame({"date": dates, "stock": stocks, "value": value_signal, "ret": fwd_return})

model = smf.ols("ret ~ value", data=df).fit()
cluster_date = smf.ols("ret ~ value", data=df).fit(cov_type="cluster", cov_kwds={"groups": df["date"]})
cluster_twoway = smf.ols("ret ~ value", data=df).fit(
    cov_type="cluster", cov_kwds={"groups": df[["date", "stock"]]}
)

print("plain OLS se:      ", round(model.bse["value"], 5))
print("clustered by date: ", round(cluster_date.bse["value"], 5))
print("two-way clustered: ", round(cluster_twoway.bse["value"], 5))
# both clustered versions come back noticeably wider than plain OLS`,
    trap: `Clustering by date alone and calling it solved, without checking whether a persistent stock-level effect is also present. If both correlation sources exist but you only cluster away the one you thought to check for, the remaining uncorrected dimension still inflates the t-stat, just by less than the fully-uncorrected version did -- it can look like a careful fix while still materially overstating significance.`,
    followUp: `Your panel is unbalanced -- some stocks have 60 months of history, recent listings have only 6. Does cluster-robust standard errors handle that gracefully, or does it introduce a new problem? (The clustering math itself handles unequal group sizes fine, but a cluster with very few observations contributes little useful information to its own variance estimate, and with FEW total clusters along the sparser dimension -- say, only a handful of distinct months -- cluster-robust standard errors become unreliable regardless of row count; the number of CLUSTERS matters more than the number of rows.)`,
  },
  {
    id: "qr-stats-20261220-rank-ic-vs-pearson-ic-leverage-point-sensitivity",
    module: "stats",
    title: "A couple of extreme leverage points -- a bad print or a genuine but rare outlier day -- can make the Pearson IC between a signal and forward returns look spuriously strong or spuriously weak; rank IC (Spearman) is far more robust because it only cares about order, not magnitude",
    difficulty: "warmup",
    question: `You compute the information coefficient (IC) between a signal and next-day forward returns across 500 stock-days as a plain Pearson correlation, and get a respectable 0.34. A colleague recomputes it as a rank correlation -- correlating the RANKS of the signal against the ranks of forward returns instead of the raw values -- and gets -0.07, essentially zero. What happened, and which number should you trust?`,
    thinking: `When two correlation measures disagree this dramatically, check what's actually driving each number rather than which formula is "more correct" in the abstract. Pearson correlation is a sum over squared deviations from the mean, so a small number of extreme-magnitude points can dominate the sum regardless of how the bulk of the data behaves -- two or three leverage points with large values that happen to share sign can manufacture a correlation that has nothing to do with the relationship in the other 497 observations. Rank correlation converts every value to its order first, so an extreme point only ever contributes as much as any other point -- being the single largest value counts the same as being just slightly larger than the next one. If Pearson says 0.34 and rank says -0.07, that's strong evidence the 0.34 is a couple of points' artifact, not signal spread across the data -- always plot the scatter before reporting an IC that surprises you.`,
    answer: `The scatter almost certainly has a couple of extreme leverage points -- large signal and return values on the same day or two, possibly a bad print -- that dominate the sum-of-squared-deviations Pearson correlation is built from, while contributing no more than any other point to a rank correlation. When the two disagree this sharply, trust the rank number and go look at the scatter: it's very likely the Pearson IC is an artifact of a tiny number of points, not real predictive signal spread across the full sample.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(4)
n = 500
# essentially NO real relationship in the bulk of the data
signal = rng.normal(0, 1, n)
fwd_return = rng.normal(0, 1, n)

# two extreme leverage points sharing sign -- e.g. a bad print that
# spiked both the signal and the realized return on the same two days
signal[0], fwd_return[0] = 15, 12
signal[1], fwd_return[1] = -14, -11

pearson_ic = np.corrcoef(signal, fwd_return)[0, 1]
# rank IC: correlate the RANKS, not raw values -- equivalent to Spearman
rank_ic = np.corrcoef(pd.Series(signal).rank(), pd.Series(fwd_return).rank())[0, 1]

print("pearson IC:", round(pearson_ic, 3))   # 0.344 -- looks like real signal
print("rank IC:   ", round(rank_ic, 3))      # -0.065 -- the honest number`,
    trap: `Reporting the Pearson IC because it's the "standard" number everyone expects, without ever looking at the underlying scatter or comparing it to the rank IC as a sanity check. A couple of leverage points can make a genuinely useless signal look investable, or a genuinely useful signal look worthless, and you won't know which without checking.`,
    followUp: `If you confirm it's a couple of leverage points, should you just drop them and recompute Pearson? (Reasonable as a diagnostic step to confirm the diagnosis, but dropping outliers ad hoc to get an expected number is a bias risk of its own -- the more defensible production fix is usually using rank IC as the primary metric going forward, or winsorizing signal and return values at fixed percentiles BEFORE computing IC, decided in advance rather than after seeing which points are inconvenient.)`,
  },
  {
    id: "qr-stats-20261221-exact-binomial-vs-normal-approx-small-sample-winrate",
    module: "stats",
    title: "A strategy wins 18 of 25 trades -- is a normal-approximation z-test on the win rate trustworthy at this sample size, or do you need the exact binomial test?",
    difficulty: "warmup",
    question: `After 25 trades, a strategy has an 18-7 win record, a 72% win rate. You want to test whether that's significantly above a 50% coin-flip baseline. Why might a quick z-test on the proportion be misleading here, and what should you use instead?`,
    thinking: `The normal approximation to a binomial relies on the sample being large enough for the central limit theorem to kick in -- a common rule of thumb wants n*p and n*(1-p) both comfortably above roughly 5-10. At n=25 with p near 0.5 that's borderline (n*p=12.5), and the approximation can meaningfully misstate the p-value, usually making you MORE confident than you should be. With a sample this small and discrete, just compute the EXACT binomial p-value directly: the probability under the null of seeing 18 or more wins out of 25 at p=0.5, summing the actual discrete PMF rather than approximating it with a continuous normal curve. It costs nothing extra to compute exactly (one scipy call), so there's rarely a reason to lean on the approximation once exact computation is this cheap.`,
    answer: `At n=25 the normal approximation to the binomial is borderline and can understate the true p-value, especially one-sided and near the tails. Compute the exact binomial p-value directly -- scipy's binomtest sums the actual discrete PMF rather than approximating it with a continuous curve -- and since it costs nothing extra to compute exactly, there's little reason to lean on the normal approximation at this sample size at all.`,
    python: `from scipy import stats

wins, n = 18, 25

# exact binomial test: sums the actual discrete PMF under H0: p=0.5,
# no large-sample approximation involved
exact = stats.binomtest(wins, n, p=0.5, alternative="greater")
print(round(exact.pvalue, 4))

# normal (Wald) approximation to the same question, for comparison
phat = wins / n
se = (0.5 * 0.5 / n) ** 0.5
z = (phat - 0.5) / se
approx_pvalue = 1 - stats.norm.cdf(z)
print(round(approx_pvalue, 4))

# the exact Clopper-Pearson 95% CI for the true win rate -- not the
# normal-approximation (Wald) interval, same small-sample caveat applies
ci = exact.proportion_ci(confidence_level=0.95)
print(round(ci.low, 3), round(ci.high, 3))`,
    trap: `Running a two-sided test when you actually had a directional prior going in (you expected the strategy to win more than it loses, not just "differ from 50% in either direction") -- that understates significance by roughly half relative to the one-sided alternative you actually meant to test.`,
    followUp: `What's the exact 95% confidence interval for the true win rate, not just the point estimate of 72%? Use the Clopper-Pearson (exact) interval rather than the Wald interval built from the normal approximation, for the same small-sample reason -- scipy's binomtest exposes it directly via proportion_ci().`,
  },
  {
    id: "qr-stats-20261222-split-conformal-prediction-interval-return-forecast",
    module: "stats",
    title: "Split conformal prediction: wrapping a point forecast in a calibrated interval without assuming your residuals are normal",
    difficulty: "hard",
    question: `Your return-forecasting model spits out a single predicted number per stock-day. Risk wants a prediction interval around it, not just a point estimate, but your residuals are visibly fat-tailed and you don't trust a normal-distribution-based interval. What's a distribution-free way to build one with a guaranteed coverage rate?`,
    thinking: `The classical approach -- fit the model, assume residuals are normal, build an interval as the forecast plus or minus some z-score times the residual standard deviation -- silently bakes in a normality assumption your own data just told you is false. Split conformal prediction sidesteps that entirely: hold out a calibration set the model never trained on, compute each calibration point's absolute residual (how wrong the point forecast was), and take the appropriate quantile of THOSE residuals directly as your interval half-width, with no distributional assumption at all. The guarantee is genuinely distribution-free -- under only the assumption that calibration and test points are exchangeable with the training data, the resulting interval covers the true value at your target rate in expectation, regardless of whether residuals are normal, skewed, or fat-tailed. The cost is a wider interval than a possibly-wrong normal assumption would have given you, plus a held-out calibration split you're not using to fit the model.`,
    answer: `Hold out a calibration set the model never trained on, compute the absolute residual (forecast minus actual) for each calibration point, and take the (1-alpha) quantile of those residuals as your interval's half-width around any new point forecast. Unlike a normal-based interval, this needs no distributional assumption -- only that calibration and test data are exchangeable with training data -- so it stays valid under the fat tails a return-forecasting residual actually has, at the cost of a wider interval and a held-out split you can't use for fitting.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# fat-tailed residuals: a t-distribution, not normal -- the whole point
n_calib = 2000
residuals = rng.standard_t(df=3, size=n_calib) * 0.01  # abs forecast error scale

alpha = 0.10  # target 90% coverage

# split conformal: the interval half-width is simply the right quantile
# of ABSOLUTE calibration residuals -- no normality assumption anywhere
abs_resid = np.abs(residuals)
q_level = np.ceil((n_calib + 1) * (1 - alpha)) / n_calib
half_width = np.quantile(abs_resid, min(q_level, 1.0))

point_forecast = 0.003  # today's model output for one stock-day
lower, upper = point_forecast - half_width, point_forecast + half_width
print(round(lower, 4), round(upper, 4))

# a normal-based interval would have used 1.645 * residuals.std() instead --
# understating the half-width here since std() is dragged down relative
# to the true fat-tailed spread that np.quantile captures directly
normal_half_width = 1.645 * residuals.std()
print(round(normal_half_width, 4), "vs conformal:", round(half_width, 4))`,
    trap: `Thinking conformal prediction requires knowing or estimating the residual distribution's shape. It explicitly doesn't -- the whole appeal is that the empirical quantile of calibration residuals IS the interval width, with the coverage guarantee coming from exchangeability, not from any parametric assumption.`,
    followUp: `What changes if the calibration set is small, say 50 points? The finite-sample correction factor (n+1)(1-alpha)/n matters a lot more -- with only 50 points you need a higher empirical quantile than alpha alone would suggest to actually hit your target coverage rate, and the realized coverage has much more sampling variance around that target.`,
  },
  {
    id: "qr-stats-20261223-spearman-standard-error-ties-assumption",
    module: "stats",
    title: "Spearman rank-IC's own asymptotic standard error formula assumes no ties -- a heavily discretized signal violates that and the naive SE understates true uncertainty",
    difficulty: "hard",
    question: `You're reporting a confidence interval for a rank-IC between a credit-rating-style signal (only 8 distinct integer values across 600 names, so heavy ties) and forward returns. You use the standard asymptotic formula, SE roughly 1 over the square root of (n minus 3), the same one commonly used for a Fisher-z interval on a Pearson correlation, applied here to Spearman's rho. The resulting interval looks noticeably tighter than a bootstrap confidence interval built on the exact same data. Which one should you actually trust, and why do they disagree?`,
    thinking: `Trace back where that 1/sqrt(n-3)-style formula actually comes from: it's derived under Fisher's z-transformation, assuming an underlying bivariate NORMAL distribution with CONTINUOUS, untied ranks -- and for genuinely continuous data, Spearman's rho is asymptotically well approximated by that same machinery. The moment your signal only takes 8 distinct values, "rank" stops meaning "unique ordinal position" and starts meaning "average rank within a large tied block," which changes the statistic's actual sampling variance in a way the continuous-data formula was never derived to account for -- it's confidently answering a question about a different, idealized variable than the one you actually have. A bootstrap -- resample names with replacement, recompute rank-IC each time, take the empirical spread of that distribution -- makes no distributional or tie assumption at all, and will correctly come out wider here, which is exactly the gap you're seeing between the two intervals.`,
    answer: `The asymptotic SE formula is derived under Fisher's z-transform assuming continuous, untied data; with only 8 distinct values and heavy ties, that assumption is violated and the formula understates the statistic's true sampling variance, producing an artificially tight interval. A tie-agnostic bootstrap resample of the rank-IC gives the honest, wider interval and should be trusted over the closed-form formula whenever ties are this heavy.`,
    trap: `Reaching for the familiar closed-form SE formula just because it's the standard one quoted for correlation confidence intervals, without first checking whether its continuous-no-ties derivation actually matches the shape of your signal.`,
    followUp: `Does the same problem affect the rank-IC POINT ESTIMATE itself, not just its reported standard error? Less directly -- Spearman's rho computed on average ranks is still a well-defined, if slightly compressed, statistic; it's specifically the VARIANCE formula, built on an assumption about how the ranks are distributed, that breaks under ties, which is why the point estimate can look perfectly reasonable while its reported confidence interval is quietly wrong.`,
  },
  {
    id: "qr-stats-20261224-power-vs-significance",
    module: "stats",
    title: "A non-significant p-value with low statistical power tells you almost nothing about whether a signal is real",
    difficulty: "warmup",
    question: `You backtest a new signal on 8 months of data -- the only history you have -- and get an IC with a p-value of 0.22, well above the usual 0.05 cutoff. You tell your manager "the signal doesn't work." They ask: how confident are you that it doesn't work, versus you just didn't have enough data to tell? How do you actually answer that, beyond re-stating the p-value?`,
    thinking: `A p-value only answers one question: assuming the TRUE effect is exactly zero, how surprising is data this extreme. It says nothing directly about the separate question your manager is actually asking, which is about statistical power -- the probability your test would have detected a real effect of a plausible size, GIVEN how much data you actually had. With only 8 months of noisy daily data, a test can easily have, say, only 30% power to detect a realistic IC of 0.02 -- meaning even if the signal genuinely works at that strength, you'd expect to see a non-significant result roughly 70% of the time purely from insufficient sample size, with zero relation to whether the signal is real. A non-significant p-value under low power is therefore close to uninformative: it's consistent with "no effect" and almost equally consistent with "real effect, just not enough data to see it yet." The honest answer isn't "the signal doesn't work," it's "I don't have enough data yet to distinguish those two possibilities" -- and the way to make that concrete is computing the power your test actually had, not just reporting the p-value in isolation.`,
    answer: `A p-value of 0.22 only tells you that result isn't surprising under a true-zero null -- it says nothing about whether you had enough data to detect a real, modest effect in the first place. With 8 months of daily data, the test's statistical power to detect a realistic IC around 0.02 could easily be well under 50%, meaning a non-significant result is expected even if the signal genuinely works. The honest statement is "inconclusive, underpowered" rather than "doesn't work," and the fix is estimating the required sample size for the IC magnitude you actually care about before writing off the signal.`,
    python: `import numpy as np
from scipy import stats

def required_days_for_power(target_ic: float, alpha: float = 0.05, power: float = 0.80) -> int:
    # approximate IC significance test as a correlation z-test; solve the
    # standard sample-size formula for a two-sided test at the given power
    z_alpha = stats.norm.ppf(1 - alpha / 2)
    z_power = stats.norm.ppf(power)
    n = ((z_alpha + z_power) / np.arctanh(target_ic)) ** 2 + 3
    return int(np.ceil(n))

n_needed = required_days_for_power(target_ic=0.02, power=0.80)
print(n_needed)  # roughly 1900+ days -- about 7.5 trading years, not 8 months

# with only ~170 trading days (8 months) actually available, compute the
# power YOU had, rather than only reporting the p-value you got
def achieved_power(n: int, target_ic: float, alpha: float = 0.05) -> float:
    z_alpha = stats.norm.ppf(1 - alpha / 2)
    se = 1 / np.sqrt(n - 3)
    z_effect = np.arctanh(target_ic) / se
    return 1 - stats.norm.cdf(z_alpha - z_effect)

print(achieved_power(n=170, target_ic=0.02))  # likely well under 0.30`,
    trap: `Treating "not statistically significant" as equivalent to "statistically confirmed to be zero." Those are different claims -- the first just means the test couldn't distinguish your result from zero at the chosen threshold, which can happen either because the true effect is zero OR because the test didn't have enough data to see a real, smaller effect; only a power calculation tells you which situation you're actually in.`,
    followUp: `Suppose you run the power calculation and find you had 85% power to detect the IC magnitude you cared about, and still got p=0.22 -- does that change your answer? Yes, substantially -- high achieved power turns a non-significant result into real evidence against an effect of that size existing, rather than just an inconclusive shrug, which is exactly why reporting achieved power alongside the p-value (not instead of it) is the complete picture.`,
  },
  {
    id: "qr-stats-20261225-ic-vs-hit-rate",
    module: "stats",
    title: "IC and hit rate are two different ways to grade a signal's quality -- why a signal can have a strong IC but a hit rate barely above 50%",
    difficulty: "warmup",
    question: `You've built a signal and you want one number to summarize "is this any good." You compute the information coefficient (the correlation between the signal and forward returns) and get 0.08, which your team considers solid. Then you check hit rate -- the fraction of days the signal's sign matched the sign of the forward return -- and get 51%, barely above a coin flip. Are these two numbers contradicting each other?`,
    thinking: `Separate what each statistic is actually sensitive to. IC is a correlation, so it rewards the signal for getting the MAGNITUDE of large moves roughly right, even if it's wrong about direction on plenty of small, noisy days -- a handful of days where the signal strongly predicted a big correct move can dominate a correlation coefficient. Hit rate only cares about the SIGN, treating a day where the signal barely missed on a near-zero return exactly the same as a day it was wildly wrong on a huge move. With daily stock returns, most days are small and noisy near zero, so sign agreement on those days is close to a coin flip no matter how good your signal is at the tails -- that's exactly where an IC of 0.08 (which is actually a strong, usable number in cross-sectional equity research) can coexist with a hit rate of 51%. The two statistics are not contradicting each other; they're answering different questions, and for a continuous signal evaluated against continuous returns, IC is almost always the more informative one.`,
    answer: `They're not contradictory -- they measure different things. IC is a correlation, so it rewards getting the magnitude right on the days that matter most (often the big, less noisy moves), while hit rate collapses everything to a sign and is dominated by the vast majority of near-zero, noise-driven days where even a good signal is close to a coin flip. An IC of 0.08 is a genuinely strong cross-sectional signal in practice; a hit rate near 51% on daily stock returns is normal even for a good signal, because most days' true signal-to-noise ratio is low.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 2000

# true signal has modest but real predictive power
signal = rng.normal(size=n)
noise = rng.normal(size=n) * 3   # noise dominates most days
forward_return = 0.15 * signal + noise

ic = np.corrcoef(signal, forward_return)[0, 1]
hit_rate = (np.sign(signal) == np.sign(forward_return)).mean()

print("IC:", round(ic, 3))
print("hit rate:", round(hit_rate, 3))
# IC comes out solidly positive while hit rate sits only slightly
# above 0.50 -- both numbers are correctly describing the same signal,
# they're just sensitive to different parts of the distribution`,
    trap: `Dismissing a signal with a strong IC because its hit rate looks unimpressive, or vice versa -- reporting only hit rate for a continuous signal because it sounds more intuitive, when it's actually throwing away most of the information IC would capture.`,
  },
  {
    id: "qr-stats-20261226-sharpe-annualization-autocorrelation-bias",
    module: "stats",
    title: "The sqrt(252) Sharpe annualization formula assumes i.i.d. daily returns -- positively autocorrelated returns make the naive annualized Sharpe systematically too HIGH, not just noisier",
    difficulty: "hard",
    question: `A strategy's daily Sharpe is 0.10, and you annualize it the standard way: multiply by sqrt(252) to get an annualized Sharpe near 1.6. A colleague points out the daily returns have a first-order autocorrelation of about 0.3 -- not huge, but clearly nonzero. Does the sqrt(252) scaling still give you the right annualized Sharpe? If not, which direction is the naive number biased, and why?`,
    thinking: `The sqrt(T) annualization rule is not a universal law, it's a consequence of one specific assumption: returns are i.i.d. across days, so the variance of the T-day sum is exactly T times the daily variance, and dividing a T-times-bigger mean by a sqrt(T)-times-bigger standard deviation nets a sqrt(T) scaling on the ratio. The moment returns are positively autocorrelated, that variance identity breaks: the variance of the sum of T autocorrelated returns is T times the daily variance PLUS a positive cross-term from the pairwise covariances, which for positive autocorrelation makes the true T-day variance LARGER than the naive T-times-daily-variance assumes. The sqrt(252) rule implicitly uses the i.i.d. (too-small) variance, so it understates true annual volatility and therefore OVERSTATES the true annualized Sharpe -- the bias runs the dangerous direction, making the strategy look better than it is, not just noisier. Positive autocorrelation is a common, specific symptom in illiquid or infrequently-marked strategies: stale pricing, return smoothing from an appraisal-based NAV, or a signal that trades the same slow-moving edge for several days in a row all inject exactly this kind of serial correlation. The correct fix corrects the variance estimate itself using the autocorrelations before taking the square root, rather than scaling the Sharpe ratio by a flat sqrt(T).`,
    answer: `No -- sqrt(252) scaling assumes i.i.d. daily returns, under which the T-day variance is exactly T times the daily variance. With positive autocorrelation the true T-day variance is larger than that, since it picks up positive covariance cross-terms between days, so the naive annualization understates true volatility and therefore OVERSTATES the annualized Sharpe -- a directional bias, not just extra noise, and it runs in the flattering direction. The fix corrects the variance estimate itself using the estimated autocorrelations before annualizing, rather than applying a flat sqrt(T) to the ratio.`,
    python: `import numpy as np

def naive_annualized_sharpe(daily_returns, periods=252):
    mu = daily_returns.mean()
    sigma = daily_returns.std(ddof=1)
    return (mu / sigma) * np.sqrt(periods)

def autocorr_adjusted_annualized_sharpe(daily_returns, periods=252, max_lag=5):
    mu = daily_returns.mean()
    var_daily = daily_returns.var(ddof=1)

    # variance of the T-day sum under autocorrelation picks up positive
    # cross-terms from each lag's autocorrelation -- the correction the
    # naive sqrt(T) rule skips entirely
    adj = 1.0
    for lag in range(1, max_lag + 1):
        rho = np.corrcoef(daily_returns[:-lag], daily_returns[lag:])[0, 1]
        adj += 2 * (1 - lag / periods) * rho

    var_annual = var_daily * periods * adj
    return (mu * periods) / np.sqrt(var_annual)

np.random.seed(0)
# simulate positively autocorrelated daily returns (AR(1), rho ~ 0.3)
eps = np.random.normal(0, 0.01, 1000)
rets = np.zeros(1000)
for t in range(1, 1000):
    rets[t] = 0.3 * rets[t - 1] + eps[t]

print("naive:   ", round(naive_annualized_sharpe(rets), 2))
print("adjusted:", round(autocorr_adjusted_annualized_sharpe(rets), 2))
# adjusted comes out lower -- the naive number overstated it`,
    trap: `Reaching for a block bootstrap or Newey-West purely as a standard-error fix, as elsewhere in this module, without realizing autocorrelation also biases the POINT ESTIMATE of the annualized Sharpe itself, not just its confidence interval -- a wider but still-centered-on-the-wrong-number interval doesn't fix a biased center.`,
  },
];
