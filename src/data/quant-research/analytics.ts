import type { QRQuestion } from "./index";

// M9 -- Performance Analytics: drawdowns, risk-adjusted ratios and their
// failure modes, attribution, exposures, and reading a tearsheet.
export const analyticsQuestions: QRQuestion[] = [
  {
    id: "qr-analytics-20260922-active-share-tracking-error",
    module: "analytics",
    title: "Active share vs tracking error",
    difficulty: "core",
    question: `Two long-only funds both benchmark against the same index and both report a tracking error of 4% annualized. Fund A holds every index name at roughly its index weight, plus or minus a little. Fund B holds a much smaller set of names, several not in the index at all, with big over- and under-weights. Can two funds this different really have the same tracking error, and what number would actually distinguish them?`,
    thinking: `Tracking error measures the VOLATILITY of the return difference between the fund and its benchmark -- it is a single number about how much the fund's P&L wiggles relative to the index's P&L over time, and it says nothing about WHERE the differences come from. Two very different portfolios can produce the same tracking error if their deviations from the index happen to have similar overall risk, even though one fund achieves it through many small, low-conviction tilts spread across nearly every index name (Fund A) and the other achieves it through a handful of large, concentrated bets (Fund B). Active share measures something different: the fraction of the portfolio that differs from the benchmark, computed as half the sum of absolute weight differences between fund and index across every name -- a purely holdings-based, non-time-series number that captures HOW DIFFERENT the portfolio looks on a given day, regardless of how volatile that difference turns out to be. A fund can have high active share with low tracking error if its off-benchmark bets happen to be low-volatility or offsetting, and low active share with high tracking error if its few small deviations happen to be concentrated in very volatile names -- the two numbers answer genuinely different questions and neither one implies the other.`,
    answer: `Yes -- tracking error and active share measure different things and neither implies the other. Tracking error is the volatility of fund-minus-benchmark returns over time, a risk statistic; active share is a snapshot holdings measure, half the sum of absolute weight differences from the benchmark on a given day, capturing how much the portfolio's composition diverges regardless of how that divergence behaves statistically. Fund A can achieve 4% tracking error through many small tilts (lower active share); Fund B can achieve the same tracking error through fewer, larger, more idiosyncratic bets (higher active share) -- to actually tell them apart, compute active share directly rather than inferring it from tracking error.`,
    python: `import pandas as pd
import numpy as np

# fund_w, bench_w: Series indexed by ticker, portfolio and benchmark weights
# (missing tickers in either Series are implicitly zero weight)
def active_share(fund_w: pd.Series, bench_w: pd.Series) -> float:
    all_names = fund_w.index.union(bench_w.index)
    f = fund_w.reindex(all_names, fill_value=0.0)
    b = bench_w.reindex(all_names, fill_value=0.0)
    return 0.5 * (f - b).abs().sum()

fund_a = pd.Series({"AAPL": 0.072, "MSFT": 0.068, "NVDA": 0.055})   # near index weight
bench = pd.Series({"AAPL": 0.070, "MSFT": 0.065, "NVDA": 0.050})

fund_b = pd.Series({"AAPL": 0.02, "SMALLCAP_X": 0.15, "SMALLCAP_Y": 0.12})  # concentrated, off-index

print(round(active_share(fund_a, bench), 3))   # low: near-index-weight holdings
print(round(active_share(fund_b, bench), 3))   # high: large, concentrated bets

# tracking error, for contrast -- a TIME SERIES statistic, computed
# from fund and benchmark RETURNS, not from either day's holdings at all
def tracking_error(fund_ret: pd.Series, bench_ret: pd.Series) -> float:
    active_ret = fund_ret - bench_ret
    return active_ret.std() * np.sqrt(252)
# two funds with very different active_share() can produce the same
# tracking_error() if their respective bets happen to carry similar risk`,
    trap: `Assuming a high active share automatically implies a high tracking error, or vice versa, and using one as a cheap proxy for the other. A fund can hold very different NAMES from the index (high active share) while those names move similarly enough to the index that the return difference stays calm (low tracking error) -- and the reverse is equally possible with a small number of volatile off-benchmark positions.`,
    followUp: `A closet-indexing fund charges active-management fees but holds 95% of its weight within 1% of each index constituent's weight. Which of the two numbers exposes that fund more clearly to a due-diligence committee, and why might the fund prefer to publish only the other one?`,
  },
  {
    id: "qr-analytics-01-sharpe-annualization",
    module: "analytics",
    title: "Sharpe and the sqrt(252)",
    difficulty: "warmup",
    question: `Define the Sharpe ratio precisely, compute it from daily returns, and explain where the square root of 252 comes from - what assumption is it smuggling in?`,
    thinking: `Get the definition exact before the formula: Sharpe is the mean EXCESS return - above the risk-free rate, or above zero for a self-funding long-short book - divided by the standard deviation of returns. It answers one question: how much reward per unit of total volatility. Annualization is where the assumption hides. Over 252 trading days, the mean return scales linearly with time - 252 times the daily mean. The variance of a SUM of independent returns also scales linearly, so the standard deviation scales with the square root of 252. Ratio of the two: daily Sharpe times root 252. The smuggled assumption is independence - zero autocorrelation between days. If returns are positively autocorrelated (trend-following P&L, smoothed marks on illiquid books), the true annual volatility is larger than root-252 scaling claims, and the annualized Sharpe is overstated. Always say "assuming i.i.d. daily returns" out loud.`,
    answer: `Sharpe is mean excess return over the standard deviation of returns - reward per unit of volatility. From daily data: daily mean over daily standard deviation, times the square root of 252, because the mean of a sum of independent daily returns grows like T while its standard deviation grows like root T. The hidden assumption is zero autocorrelation; positively autocorrelated returns make root-252 annualization overstate the true Sharpe.`,
    python: `import numpy as np
import pandas as pd
# net: daily net returns of the strategy (excess of funding for L/S)

sr_daily = net.mean() / net.std(ddof=1)     # ddof=1: sample std, the default
sr_ann = sr_daily * np.sqrt(252)            # valid ONLY under iid daily returns

# why sqrt: over T days, mean scales ~ T, std of the SUM scales ~ sqrt(T)
# so their ratio picks up T / sqrt(T) = sqrt(T)

# for a cash-funded long-only book, subtract the risk-free rate first:
# excess = net - rf_daily; otherwise you reward holding T-bills
print(round(sr_ann, 2))

# always report the sample size next to the number -- a Sharpe without
# its track length is not information (see the standard-error card).`,
    trap: `Annualizing by multiplying by 252 instead of root 252 - or annualizing mean and standard deviation separately with the same factor so it cancels wrong. Also quoting Sharpe on raw returns for a levered cash portfolio: without subtracting funding, leverage manufactures Sharpe from the risk-free rate.`,
    followUp: `Your strategy only trades 60 days a year and is flat otherwise. Do you annualize with 252 or 60, and what does each choice implicitly claim about the flat days?`,
  },
  {
    id: "qr-analytics-02-max-drawdown",
    module: "analytics",
    title: "Vectorized max drawdown",
    difficulty: "warmup",
    question: `Compute maximum drawdown from a daily return series without a loop, and tell me what a drawdown actually measures that volatility does not.`,
    thinking: `Define it from the investor's seat: drawdown at time t is how far the equity curve sits below its highest point so far - the loss experienced by the unluckiest investor, who bought at the peak. Max drawdown is the worst such loss over the sample. The vectorization insight is that "highest point so far" is a running maximum, and pandas gives you that in one call: cummax. Divide equity by its cummax, subtract one, take the minimum - three lines, no loop. What it captures that volatility cannot: the ORDER of returns. Shuffle a return series and its volatility and Sharpe are unchanged, but the drawdown changes completely, because drawdown punishes consecutive losses and slow bleeds. That is why it pairs with Sharpe on every tearsheet: one measures noise per period, the other measures the worst realized sequence - which is what triggers redemptions and risk cuts.`,
    answer: `Build the equity curve by compounding, take the running peak with cummax, and drawdown is equity over peak minus one; max drawdown is its minimum. It measures path: the deepest peak-to-trough loss anyone could have experienced. Unlike volatility it is order-sensitive - shuffling returns preserves Sharpe but destroys the drawdown profile - so it captures loss clustering, which is what actually ends strategies and client relationships.`,
    python: `import pandas as pd
# net: daily net returns
equity = (1.0 + net.fillna(0.0)).cumprod()   # compounded equity curve

peak = equity.cummax()                       # running all-time high: vectorized
dd = equity / peak - 1.0                     # depth below the prior peak, <= 0
max_dd = dd.min()                            # the single worst trough

trough = dd.idxmin()                         # when the worst trough happened
peak_date = equity.loc[:trough].idxmax()     # the peak it fell from
print(round(max_dd, 4), peak_date, trough)

# recovery time is the other half of the story: days from peak back to
# a new high. two strategies with -20% max DD are NOT equivalent if one
# recovered in 3 months and the other took 3 years.`,
    trap: `Computing drawdown on cumulative SUMS of returns rather than the compounded curve - for long samples with big moves it materially misstates the depth. And reporting depth without duration: the time underwater is often the more decision-relevant number.`,
    followUp: `Your live drawdown just hit the backtest's historical max. Argue both sides in one minute: why this is expected behavior, and why it might be evidence the edge is gone.`,
  },
  {
    id: "qr-analytics-03-hit-rate-payoff",
    module: "analytics",
    title: "Hit rate vs payoff ratio",
    difficulty: "warmup",
    question: `A PM says a 48 percent hit rate makes a strategy a coin flip that loses to costs. The strategy is profitable. Reconcile that - what two numbers together determine expectancy?`,
    thinking: `Separate frequency from magnitude, because P&L is their product. Hit rate is the fraction of periods (or trades) that make money. The payoff ratio is the average size of a win divided by the average size of a loss. Expectancy per period is hit rate times average win, minus loss rate times average loss - so a strategy winning 48 percent of the time with wins 1.3 times the size of losses is solidly positive, while a 60 percent hit rate paired with small wins and occasional huge losses can bleed to death. Whole strategy families live at each pole: trend-following wins maybe 35 to 40 percent of periods with big asymmetric wins; short-volatility and carry win most periods and occasionally give years back in a week. The interview point is that neither number alone means anything, and which pole you sit on determines your drawdown shape and how psychologically hard the strategy is to hold.`,
    answer: `Hit rate without payoff is meaningless. Expectancy is hit rate times average win minus loss rate times average loss - at 48 percent hit rate you are profitable whenever the payoff ratio beats roughly 52 over 48, about 1.08, before costs. Trend followers profit at 35 to 40 percent hit rates via large asymmetric wins; short-vol strategies win 90 percent of periods and can still carry negative expectancy. Always quote the pair, plus costs.`,
    python: `import pandas as pd
# net: daily net returns (works the same on per-trade P&L)
wins = net[net > 0]
losses = net[net < 0]

hit = (net > 0).mean()                       # fraction of winning days
avg_win = wins.mean()
avg_loss = -losses.mean()                    # report as a positive size
payoff = avg_win / avg_loss                  # the other half of the story

# expectancy per period -- the only number that decides profitability
expectancy = hit * avg_win - (1.0 - hit) * avg_loss
print(round(hit, 3), round(payoff, 2), round(expectancy * 1e4, 2))  # bps/day

# breakeven frontier: profitable iff payoff > (1 - hit) / hit
# hit 48% -> need payoff > 1.083; hit 40% -> need > 1.5
print((1.0 - hit) / hit)`,
    trap: `Optimizing hit rate because it feels like accuracy. Any strategy can buy hit rate by taking profits early and letting losers run - improving the win percentage while destroying the payoff ratio and the expectancy. Hit rate is a shape parameter, not an objective.`,
    followUp: `Two strategies have identical Sharpe: one wins 65 percent of days with occasional large losses, the other wins 40 percent with occasional large gains. Which is harder to risk-manage and why - think about position sizing after losses.`,
  },
  {
    id: "qr-analytics-04-sharpe-standard-error",
    module: "analytics",
    title: "Six months of Sharpe 2",
    difficulty: "core",
    question: `A pod shows you six months of live returns with an annualized Sharpe of 2 and wants an allocation. Statistically, what do you actually know about their skill?`,
    thinking: `Treat the measured Sharpe as an estimate with a sampling distribution, because that is all it is. For approximately normal returns, the standard error of the Sharpe estimated from T periods is roughly the square root of (1 plus half the squared Sharpe) over T. Work in daily units: six months is about 126 days, daily Sharpe is 2 over root 252, about 0.126, and its squared term is negligible. The standard error of the ANNUALIZED Sharpe is then roughly root of 252 over 126 - about 1.42. So the 95 percent confidence interval is 2 plus or minus 2.8: from roughly minus 0.8 to plus 4.8. The data cannot distinguish a genuinely great strategy from zero-skill luck. Invert it for the punchline: to get the standard error itself down to 0.5 you need about four years; to reject zero skill at conventional levels for a true Sharpe 1 manager, several years. Six months is marketing, not measurement.`,
    answer: `Almost nothing. The standard error of an annualized Sharpe is roughly root of 252 over the number of daily observations - with 126 days that is about 1.4, so Sharpe 2 has a 95 percent interval of roughly minus 0.8 to plus 4.8. Zero skill is comfortably inside it. You need about four years of daily data just to pin Sharpe down to plus or minus one at 95 percent. Allocate on process and risk if you must, but not on this number.`,
    python: `import numpy as np
T_days = 126                          # six months of daily observations
sr_ann = 2.0

sr_d = sr_ann / np.sqrt(252)          # work in per-period (daily) units
# Lo (2002) iid approximation: SE(sr_d) = sqrt((1 + sr_d**2 / 2) / T)
se_d = np.sqrt((1.0 + 0.5 * sr_d**2) / T_days)
se_ann = se_d * np.sqrt(252)          # scale the SE like the estimate
print(round(se_ann, 2))               # ~1.42

lo = sr_ann - 1.96 * se_ann           # 95% confidence interval
hi = sr_ann + 1.96 * se_ann
print(round(lo, 2), round(hi, 2))     # ~(-0.8, +4.8): zero is inside

# years of daily data needed to get SE down to a target:
for target in [1.0, 0.5, 0.25]:
    need_days = 252.0 / target**2     # from SE_ann ~ sqrt(252 / T)
    print(target, round(need_days / 252, 1), "years")`,
    trap: `Doubling down with "but the t-stat is significant" using the wrong scaling, or ignoring that this pod is one of many you are shown - selection across pods makes the effective significance far weaker than even the wide interval suggests. Survivors get meetings; the standard error math is the FLOOR of your skepticism.`,
    followUp: `Their returns also have monthly autocorrelation of 0.3 - smooth, steady gains. Does that make the six-month Sharpe more credible or less, and what does it do to the standard error you just computed?`,
  },
  {
    id: "qr-analytics-05-sortino",
    module: "analytics",
    title: "Sortino and asymmetric returns",
    difficulty: "core",
    question: `When does Sharpe actively mislead, what does Sortino change, and give me a strategy type where BOTH numbers look great right up until the blowup.`,
    thinking: `Locate Sharpe's blind spot: standard deviation charges symmetrically for upside and downside dispersion. A strategy with frequent large gains and controlled losses gets penalized for its best feature. Sortino replaces the denominator with downside deviation - the root mean square of only the below-target returns, computed over ALL periods (zeros for good ones) - so upside dispersion is free. That is the right lens for positively skewed strategies like trend-following. Now invert to find where both fail: negatively skewed strategies - short volatility, carry, selling tail insurance - deliver years of small steady gains with the loss sitting OUT OF SAMPLE. In-sample there are few or no bad returns, so Sharpe looks great and Sortino, seeing an even emptier downside tail, looks even better. Neither ratio can price a risk that has not happened yet in the data. The tell is the return SHAPE: high win rate, tiny dispersion, known crash mechanism - assume the skew is lurking.`,
    answer: `Sharpe penalizes upside volatility, so it undersells positively skewed strategies - Sortino fixes that by dividing by downside deviation, the RMS of below-target returns across all periods. But for negatively skewed strategies - short vol, carry - the crash is absent from the sample, so both ratios flatter: Sortino even more than Sharpe, since the observed downside is nearly empty. Sample statistics cannot price unrealized tails; check skew, kurtosis, and the crash mechanism directly.`,
    python: `import numpy as np
import pandas as pd
# net: daily net returns; target: minimum acceptable return per day
target = 0.0

# downside deviation: RMS of shortfalls over ALL days -- good days
# contribute zeros, they are NOT dropped from the denominator count
shortfall = np.minimum(net - target, 0.0)
dd_dev = np.sqrt((shortfall**2).mean()) * np.sqrt(252)

sortino = (net.mean() - target) * 252 / dd_dev
sharpe = net.mean() / net.std(ddof=1) * np.sqrt(252)
print(round(sharpe, 2), round(sortino, 2))

# the shape diagnostics that catch what both ratios miss:
print(round(net.skew(), 2), round(net.kurt(), 2))
# steady gains + negative skew + fat tails = insurance-selling profile:
# the denominator is quiet only because the claim has not arrived yet.`,
    trap: `Computing downside deviation as the standard deviation of only the losing days - dropping the winning days from the count. That both shrinks the denominator wrongly and measures dispersion around the losers' own mean. The definition is root mean square of shortfalls with all periods in the denominator.`,
    followUp: `A fund markets itself on Sortino above 3 with a 94 percent monthly win rate. Write down the three questions you ask before believing the number - and what position would explain all three answers at once?`,
  },
  {
    id: "qr-analytics-06-calmar",
    module: "analytics",
    title: "Calmar and its length problem",
    difficulty: "core",
    question: `Define the Calmar ratio, and explain why comparing the Calmar of a 3-year track record against a 15-year one is unfair - in whose favor?`,
    thinking: `Definition first: annualized return divided by the absolute maximum drawdown, usually on the trailing three years. It speaks the language of allocators - return per unit of worst historical pain. Now examine the denominator's statistics, because that is where the unfairness lives. Annualized return is roughly length-independent in expectation, but maximum drawdown is an extreme statistic of the PATH: the longer you observe, the more chances the equity curve has to print a new worst sequence, so expected max drawdown GROWS with track length even when the return distribution never changes. A 15-year record has had three times... five times the opportunities to realize a deep trough than a 3-year one. So Calmar mechanically flatters short records - the young fund's shallow drawdown is substantially a small-sample artifact. Fair comparison requires equal windows (hence the trailing-3-year convention) or simulating the drawdown distribution at matched horizons.`,
    answer: `Calmar is annualized return over absolute max drawdown, conventionally on trailing three years. It is unfair to the long record: expected maximum drawdown grows with observation length - more path, more chances for a worst sequence - while annualized return does not, so short records get systematically inflated Calmars from a small-sample denominator. Compare only on matched windows, or simulate the max-drawdown distribution at a common horizon.`,
    python: `import numpy as np
# demonstrate: same iid daily distribution, expected max DD grows with T
rng = np.random.default_rng(0)
mu, sig, n_sims = 0.0005, 0.01, 20000       # ~Sharpe 0.8 process, unchanged

for T in [756, 3780]:                       # 3 years vs 15 years of days
    r = rng.normal(mu, sig, size=(n_sims, T))
    eq = np.cumprod(1.0 + r, axis=1)
    peak = np.maximum.accumulate(eq, axis=1)    # running max along time
    max_dd = (eq / peak - 1.0).min(axis=1)      # worst trough per path
    ann_ret = eq[:, -1] ** (252.0 / T) - 1.0
    calmar = ann_ret / np.abs(max_dd)
    print(T // 252, "yrs | med maxDD",
          round(np.median(max_dd), 3),
          "| med Calmar", round(np.median(calmar), 2))
# same process, but 15 years shows a much deeper median max drawdown
# and therefore a much lower Calmar. the ratio measures track LENGTH
# as much as quality unless windows are matched.`,
    trap: `Ranking managers on lifetime Calmar. It systematically promotes short, lucky records over long, honest ones - the opposite of what an allocator wants the screen to do. The same length-dependence infects any drawdown-based statistic, including "worst month" and time-under-water.`,
    followUp: `An allocator caps acceptable max drawdown at 15 percent. Using the simulation above, how would you translate that into the maximum vol and minimum Sharpe a strategy needs at a 10-year horizon?`,
  },
  {
    id: "qr-analytics-07-rolling-performance",
    module: "analytics",
    title: "Rolling Sharpe honestly",
    difficulty: "core",
    question: `You plot a 63-day rolling Sharpe and it swings between minus 1 and plus 4. What is that plot actually good for, how do you pick the window, and what statistical mistake do people make with it?`,
    thinking: `Ask what a 63-day Sharpe estimate even is before interpreting swings: from the standard-error card, a Sharpe from 63 days has an annualized standard error near 2 - so oscillation between minus 1 and plus 4 is roughly what a CONSTANT true Sharpe of 1.5 must produce. The plot's legitimate uses are structural, not statistical: seeing whether performance is spread across the sample or concentrated in one burst, spotting regime breaks, and catching decay after deployment. Window choice is the usual bias-variance dial: short windows respond to change but are dominated by noise; long windows are stable but lag exactly the regime shifts you wanted to see. Use two windows - a fast one to notice, a slow one to believe. The statistical mistake: treating consecutive rolling values as independent evidence. Adjacent 63-day windows share 62 days; the series is mechanically, massively autocorrelated, so "ten straight rising months of rolling Sharpe" is mostly one overlapping fact repeated.`,
    answer: `It is a structure detector, not an estimator: it shows whether P&L is spread or concentrated, and flags decay and regime breaks. The swings you describe are consistent with a constant true Sharpe near 1.5, since a 63-day estimate carries a standard error around 2. Pick two windows - fast to detect, slow to confirm. The classic error is reading overlapping windows as independent observations: adjacent windows share 62 of 63 days, so trends in the plot vastly overstate evidence.`,
    python: `import numpy as np
import pandas as pd
# net: daily net returns
for w in [63, 252]:                          # fast window + slow window
    roll = (net.rolling(w).mean() / net.rolling(w).std()) * np.sqrt(252)
    # error band: SE of an annualized sharpe from w days ~ sqrt(252 / w)
    se = np.sqrt(252.0 / w)
    print(w, "last:", round(roll.iloc[-1], 2), "SE ~", round(se, 2))
# 63d: SE ~ 2.0 -- swings of +/- 2 around truth are EXPECTED noise
# 252d: SE ~ 1.0 -- still wide; only sustained shifts mean anything

# overlap warning: consecutive 63d windows share 62 days, so the
# rolling series is ~perfectly autocorrelated by construction --
# never t-test a trend in it, and never count its points as evidence.
# for honest change detection, compare NON-overlapping blocks:
blocks = net.groupby(np.arange(len(net)) // 63).mean()  # independent-ish`,
    trap: `Reacting to the fast window: cutting a strategy after one bad rolling quarter is, statistically, firing a fair coin for two tails. Given the standard error, most rolling-Sharpe "signals" at short windows are noise, and the reaction itself adds a timing cost the tearsheet never shows.`,
    followUp: `Design the actual decision rule: after how many months below what rolling-Sharpe threshold would you cut allocation, and how would you backtest the RULE itself to make sure it beats doing nothing?`,
  },
  {
    id: "qr-analytics-08-sector-attribution",
    module: "analytics",
    title: "P&L attribution by sector",
    difficulty: "core",
    question: `The PM asks: of last quarter's 4 percent return, how much came from each sector? Show me the computation and one thing that must be true for the pieces to be trusted.`,
    thinking: `Attribution is bookkeeping before it is statistics, so get the identity right: daily portfolio return is the sum over names of lagged weight times return, and that sum can be regrouped along any partition - sector, country, long side versus short side - because addition is associative. Per-name contribution is lagged weight times return; sector contribution is the sum of its members' contributions; and everything reconciles to the total by construction. The thing that must be true: it must actually reconcile. Sum every sector's attributed P&L and compare to the reported total - if they differ, you have unassigned names, a stale sector map, or costs sitting outside the partition, and every number on the page is suspect. Two subtleties: attribute NET of allocated costs or state clearly you are attributing gross; and use point-in-time sector membership, because classifications change and reclassified winners silently migrate history between sectors.`,
    answer: `Per-name daily contribution is lagged weight times return; group those by sector and sum over the quarter - the pieces reconcile to total return by construction, which is also the mandatory check: attributed pieces plus costs must equal the reported number to the basis point. Use point-in-time sector maps, and decide explicitly whether costs are allocated or shown as their own line. If it does not reconcile, nothing on the page is trustworthy.`,
    python: `import pandas as pd
# weights, rets: dates x stocks; sector: Series stock -> sector label
pos = weights.shift(1)                       # the position that EARNED the day
contrib = pos * rets                         # per-name daily contribution

# pandas 2.x idiom: transpose, group columns by sector, transpose back
by_sector = contrib.T.groupby(sector).sum().T     # dates x sectors

q = by_sector.loc["2026-01-01":"2026-03-31"]      # the quarter in question
sector_pnl = q.sum().sort_values()                # additive over days
print(sector_pnl)

# THE reconciliation check -- non-negotiable before showing anyone:
total_from_sectors = sector_pnl.sum()
total_reported = contrib.loc[q.index].sum().sum()
assert abs(total_from_sectors - total_reported) < 1e-10
# note: additive daily contributions ignore compounding across days;
# fine for a quarter at daily granularity, disclose for multi-year.`,
    trap: `Using today's sector classification for the whole history. Reclassifications are not random - fast-growing winners get moved into glamour sectors - so a current-map attribution quietly rewrites which sector "earned" the past. Same discipline as any point-in-time join.`,
    followUp: `Sector attribution says tech longs made all the money. The PM asks the sharper question: was that stock PICKING within tech, or just being OVERWEIGHT tech in a tech rally? What decomposition separates allocation from selection?`,
  },
  {
    id: "qr-analytics-09-factor-decomposition",
    module: "analytics",
    title: "Factor exposure decomposition",
    difficulty: "core",
    question: `Your market-neutral fund returned 12 percent. How do you determine how much was true alpha versus riding factors like momentum or value - and what are the two ways to do it?`,
    thinking: `The question is whether the P&L was compensation for exposures anyone can buy cheaply. Two roads. Returns-based: regress your daily returns on factor return series - market, size, value, momentum; the betas are your average exposures, beta times factor return is the P&L explained by each factor, and the intercept is alpha, the part no listed factor explains. It needs only your return series, but it assumes exposures were constant and struggles to catch factor TIMING. Holdings-based: each day, multiply your actual positions by each stock's factor loadings to get daily portfolio exposures, then exposure times factor return, summed, is factor P&L day by day - precise and time-varying, but it requires a risk model and full position history. Run both when you can: returns-based as the cheap outside view, holdings-based as the engineering truth. A 12 percent year that is 9 percent momentum beta deserves a very different fee than 12 percent of intercept.`,
    answer: `Returns-based: regress daily strategy returns on factor returns; betas are average exposures, beta times factor return is factor-explained P&L, the intercept is alpha - cheap, but assumes static exposures. Holdings-based: positions times per-stock factor loadings give exact daily exposures, and exposure times factor return gives factor P&L including timing effects - precise, needs a risk model. If most of the 12 percent is factor-explained, it was cheap beta wearing an alpha fee.`,
    python: `import numpy as np
import pandas as pd
# strat: daily strategy returns; factors: dates x K daily factor returns
y = strat.to_numpy()
X = factors.to_numpy()
X1 = np.column_stack([np.ones(len(X)), X])   # prepend intercept column

beta, _, _, _ = np.linalg.lstsq(X1, y, rcond=None)
alpha_daily, loadings = beta[0], beta[1:]

explained = X * loadings                      # daily P&L credited to each factor
factor_pnl = pd.DataFrame(explained, index=factors.index,
                          columns=factors.columns).sum()
resid = y - X1 @ beta                         # residual: noise around alpha
r2 = 1.0 - resid.var() / y.var()              # share of variance factors explain

print(round(alpha_daily * 252, 4))            # annualized alpha (intercept)
print(factor_pnl.round(4))                    # per-factor P&L over the sample
print(round(r2, 2))
# t-stat the alpha before celebrating: alpha SE shrinks with sqrt(T),
# and a market-neutral fund with high R2 to momentum is a momentum fund.`,
    trap: `Reporting the regression alpha without its standard error. With one year of data the intercept's confidence interval is usually wide enough to contain zero even for genuinely good funds - and always ask how many factor sets were tried before this one made alpha look biggest.`,
    followUp: `Returns-based shows zero momentum beta, holdings-based shows large momentum exposure that flips sign mid-year. Reconcile the two - what is the fund actually doing, and which report caught it?`,
  },
  {
    id: "qr-analytics-10-tearsheet",
    module: "analytics",
    title: "Tearsheet essentials",
    difficulty: "core",
    question: `You get one page to convince a skeptical risk committee about a strategy. What goes on the tearsheet, and what is each panel there to catch?`,
    thinking: `Design it as a checklist of ways strategies lie, one panel per lie. Log-scale equity curve with drawdown shading: is growth steady or one lucky epoch - linear scale hides early performance and flatters recent compounding. Headline stats with track length and standard errors: Sharpe, vol, max drawdown WITH duration, hit rate and payoff, skew and kurtosis - the shape numbers that catch insurance-selling profiles. Rolling Sharpe on two windows: decay and regime dependence. Monthly return table: seasonality and which specific months made the year. Exposure panel - net, gross, factor betas over time: is "market neutral" actually true through stress periods. Turnover and cost share of gross P&L: operational realism and capacity hints. P&L concentration: top-5-day share, performance by name bucket. Benchmark-relative behavior in the worst market months: the correlation that only appears in crises. Every panel answers a specific committee objection before it is raised.`,
    answer: `Log-scale equity with drawdown shading; headline stats with sample length and standard errors - Sharpe, max drawdown and its duration, skew and kurtosis; rolling Sharpe at two windows for decay; monthly return table; net, gross, and factor exposures through time, especially during stress months; turnover with costs as a share of gross P&L; and P&L concentration such as the top-five-day share. Each panel pre-empts a specific way strategies flatter themselves - and the drawdown, exposure, and concentration panels are the ones committees actually decide on.`,
    trap: `Building the tearsheet as an advertisement - cumulative return on a linear scale, no standard errors, no cost line, stats since a favorable start date. Experienced committees read the OMISSIONS as the content: a missing crisis-period panel means the answer is bad.`,
    followUp: `The committee asks for one single number to track this strategy quarterly. Refuse gracefully: which two-number pair do you offer instead, and why is any single number gameable?`,
  },
  {
    id: "qr-analytics-11-drawdown-expectation",
    module: "analytics",
    title: "Expected drawdown grows with time",
    difficulty: "hard",
    question: `A 12-year-old strategy shows a 28 percent max drawdown; a 2-year-old one shows 9 percent. The allocator prefers the second on risk grounds. Make the statistical case that this comparison is broken.`,
    thinking: `Model max drawdown as what it is: the extreme of a path statistic, not a parameter of the return distribution. For a fixed, unchanging strategy, the observed maximum drawdown is a draw from a distribution that shifts deeper as the window lengthens - more days means more chances for an unlucky sequence, and for a random walk with drift the expected worst trough keeps growing roughly with the logarithm-to-square-root of horizon depending on the drift-to-vol ratio. So the 12-year record's 28 percent and the 2-year record's 9 percent could easily come from IDENTICAL return distributions - simulate any Sharpe-1 process and watch median max drawdown double or triple as the window extends. The comparison penalizes the veteran precisely for having survived longer. The fair procedures: compare matched trailing windows; or fit each strategy's return distribution, simulate both at a COMMON horizon, and compare drawdown distributions - or just compare vol and Sharpe, which are length-stable.`,
    answer: `Max drawdown is an extreme statistic whose expectation deepens with observation length - the same strategy simply prints worse troughs given more time. A Sharpe-1 process might show a median max drawdown near 10 percent over 2 years and near 25 over 12, so these two funds may be statistically identical, with the veteran punished for surviving. Compare matched windows, or simulate both at a common horizon - never raw lifetime drawdowns across different track lengths.`,
    python: `import numpy as np
# same return process, different observation windows -- one experiment
rng = np.random.default_rng(7)
mu, sig, sims = 0.0006, 0.0095, 20000     # ~Sharpe 1.0, held constant

def max_dd_dist(T):
    r = rng.normal(mu, sig, size=(sims, T))
    eq = np.cumprod(1.0 + r, axis=1)
    peak = np.maximum.accumulate(eq, axis=1)   # running high per path
    return (eq / peak - 1.0).min(axis=1)       # worst trough per path

for years in [2, 12]:
    dd = max_dd_dist(years * 252)
    print(years, "yrs | median",
          round(np.median(dd), 3),
          "| 5th pct", round(np.quantile(dd, 0.05), 3))
# typical output: median ~ -0.10 at 2y vs ~ -0.25 at 12y -- SAME process.
# the allocator is reading track length and calling it risk.
# also: the 2y fund's 9% says almost nothing about its 12-year future.`,
    trap: `Half-fixing it by annualizing drawdown or dividing by years - drawdown does not scale linearly in time, so ad hoc normalizations create their own bias. The legitimate fixes are matched windows or simulation at a common horizon; there is no valid single-number rescaling.`,
    followUp: `Now the harder version: the 12-year strategy's worst drawdown happened in its first two years. Should recency matter, and how would you weight old evidence about a possibly non-stationary strategy?`,
  },
  {
    id: "qr-analytics-12-pnl-concentration",
    module: "analytics",
    title: "P&L concentration risk",
    difficulty: "hard",
    question: `A strategy shows Sharpe 1.5 over five years, but you suspect a handful of days drive everything. How do you test that, and how do you avoid the trap of concluding every strategy is fragile?`,
    thinking: `The concern is real: a Sharpe built on three lucky days is a different asset than the same Sharpe accrued steadily, because the lucky version's edge may be one regime or one event that will not repeat. The naive test - delete the best N days and watch Sharpe collapse - is rigged: removing the top observations from ANY return series craters its mean, so the test convicts everyone. You need a null. Benchmark the concentration against what the strategy's own return distribution would produce by chance: compare the top-5-day share of total P&L against the same statistic under resampled or simulated returns with matched vol and Sharpe; or run the symmetric test - delete the WORST five days too and see whether the improvement is as dramatic as the degradation was. Also distinguish design from luck: an event-driven strategy is SUPPOSED to earn on few days - concentration is its mechanism, and the right question becomes whether the event type recurs, not whether daily P&L is smooth.`,
    answer: `Sort daily P&L and compute the top-5-day share of the total, then compare against a null - resampled returns with the same vol and Sharpe - because deleting best days hurts every strategy by construction; only EXCESS concentration relative to chance is a finding. Run the symmetric worst-day deletion as a control. And separate luck from design: event-driven strategies concentrate on purpose, where the real question is whether the event class recurs out of sample.`,
    python: `import numpy as np
import pandas as pd
# net: daily net returns, ~5 years
top5_share = net.nlargest(5).sum() / net.sum()   # headline concentration

def sharpe(x):
    return x.mean() / x.std() * np.sqrt(252)

sr_full = sharpe(net)
sr_ex_best = sharpe(net.drop(net.nlargest(5).index))   # the naive test
sr_ex_worst = sharpe(net.drop(net.nsmallest(5).index)) # the control

# the null: same marginal distribution, no special days -- bootstrap
rng = np.random.default_rng(0)
sims = 2000
null_shares = np.empty(sims)
vals = net.to_numpy()
for i in range(sims):                        # loop over sims is fine here
    s = rng.choice(vals, size=len(vals), replace=True)
    null_shares[i] = np.sort(s)[-5:].sum() / s.sum()
pval = (null_shares >= top5_share).mean()    # is OUR concentration unusual?
print(round(top5_share, 3), round(sr_full, 2),
      round(sr_ex_best, 2), round(sr_ex_worst, 2), round(pval, 3))`,
    trap: `Presenting "Sharpe drops from 1.5 to 0.6 without its best five days" as a finding on its own. Every strategy fails that test - including the market. Without the bootstrap null and the symmetric worst-day control, best-day deletion is an applause line, not analysis.`,
    followUp: `Concentration is unusual AND the big days were all one event type - say, short-vol expiries. What monitoring would you attach as a condition of allocation, and what would make you pull it?`,
  },
  {
    id: "qr-analytics-13-autocorr-sharpe",
    module: "analytics",
    title: "Smooth returns, inflated Sharpe",
    difficulty: "hard",
    question: `A credit fund reports monthly returns with lag-one autocorrelation of 0.4 and a Sharpe of 2.1. Why is that Sharpe inflated, roughly how much, and what does the autocorrelation itself tell you?`,
    thinking: `Chase the annualization assumption. Scaling a per-period Sharpe by root 12 assumes independent periods, because only then does variance add linearly across time. With positive autocorrelation, consecutive returns reinforce: the variance of an annual sum exceeds twelve times the monthly variance by a factor of roughly one plus twice the sum of the autocorrelations - with rho 0.4, about 1.8, so true annual vol is some 35 percent higher than the naive scaling and the honest Sharpe is nearer 1.5 than 2.1. Then ask WHY monthly market returns would autocorrelate at 0.4 - real risk premia rarely do. The usual answer is smoothed marks: illiquid or appraisal-priced assets whose stale valuations spread each true shock across several reporting periods. That means reported vol understates economic vol even before annualization, correlations to public markets are understated too, and the fund is riskier and more beta-laden than every number on its tearsheet suggests.`,
    answer: `Root-12 annualization assumes independent months; at lag-one autocorrelation 0.4 the annual variance is inflated by roughly one plus two times rho - about 1.8x - so true annual vol is about 35 percent higher and the honest Sharpe is roughly 2.1 over 1.34, near 1.55, before deeper corrections. Worse, 0.4 monthly autocorrelation in a market strategy usually means smoothed marks on illiquid assets: reported vol, drawdowns, AND market correlation are all understated. Apply Lo's adjustment and de-smooth before comparing.`,
    python: `import numpy as np
import pandas as pd
# monthly: monthly net returns as reported
rho1 = monthly.autocorr(1)                  # lag-1 autocorrelation
sr_naive = monthly.mean() / monthly.std() * np.sqrt(12)

# AR(1)-style correction: variance of a 12-month sum under autocorr
# inflates by ~ (1 + 2 * sum_k rho^k) relative to iid scaling
k = np.arange(1, 12)
infl = 1.0 + 2.0 * np.sum((1.0 - k / 12.0) * rho1**k)  # Lo (2002) weights
sr_adj = sr_naive / np.sqrt(infl)
print(round(rho1, 2), round(sr_naive, 2), round(sr_adj, 2))

# de-smoothing (Geltner): recover economic returns from stale marks
# true_t ~ (reported_t - rho * reported_{t-1}) / (1 - rho)
true_r = (monthly - rho1 * monthly.shift(1)) / (1.0 - rho1)
print(round(monthly.std() * np.sqrt(12), 3),
      round(true_r.std() * np.sqrt(12), 3))   # economic vol is LARGER
# rerun beta/correlation on true_r: hidden market exposure appears.`,
    trap: `Treating positive autocorrelation as evidence of skill - "consistency". In reported returns it is far more often an artifact of stale pricing, and it inflates every downstream statistic in the fund's favor: vol down, Sharpe up, correlation down, drawdown down. Consistency you cannot trade is an accounting property, not an edge.`,
    followUp: `Negative autocorrelation also exists - a fast mean-reversion book might show rho of minus 0.2 in daily returns. What does root-252 scaling do to ITS Sharpe, and who benefits from ignoring that correction?`,
  },
  {
    id: "qr-analytics-20260808-var-vs-cvar",
    module: "analytics",
    title: "VaR vs CVaR (Expected Shortfall) for tail risk",
    difficulty: "core",
    question: `Risk asks you to report both 1-day 99% VaR and 1-day 99% CVaR for the book. VaR comes back at -2.1%, CVaR at -3.8%. Explain what each number means, why CVaR is larger, and which one you would want to control if you specifically cared about tail-risk management rather than a single headline number.`,
    thinking: `VaR is a QUANTILE: the loss threshold such that only 1% of days should be worse. It says nothing about how bad that worst 1% actually gets -- famously, it is blind to tail severity beyond the cutoff. CVaR, or Expected Shortfall, is the AVERAGE loss conditional on being past that threshold -- the mean of the worst-1%-of-days tail -- so it is always at least as extreme as VaR and directly sensitive to fat left tails and skew in exactly the way VaR ignores. Two books can share identical VaR while having very different CVaR if one has a fatter, nastier tail beyond the 99th percentile -- a short-optionality or crash-risk strategy being the classic case. CVaR is also a coherent risk measure -- subadditive, so diversification can only help or stay neutral under it, which is not guaranteed for VaR -- and that property matters when aggregating risk across desks. For genuine tail-risk management, control CVaR: it captures severity of a breach, not just its frequency.`,
    answer: `VaR is the loss threshold exceeded on only 1% of days -- a frequency statement with no information about severity beyond that point. CVaR is the average loss conditional on being in that worst 1%, so it is always more extreme than VaR and directly captures fat-tail severity. Two books can share VaR but differ sharply in CVaR if one has a nastier tail. CVaR is also coherent (subadditive), which matters for aggregating risk across desks. Control CVaR, not VaR, if the goal is genuinely managing tail severity.`,
    python: `import numpy as np
import pandas as pd

# pnl: daily book P&L as a fraction of capital (negative = loss)
alpha = 0.01                                  # 99% confidence -> worst 1% tail

var_99 = pnl.quantile(alpha)                  # the threshold itself
tail = pnl[pnl <= var_99]                     # the worst 1% of observed days
cvar_99 = tail.mean()                         # average loss WITHIN that tail

print(f"VaR: {var_99:.3%}   CVaR: {cvar_99:.3%}")
# CVaR is always <= VaR in loss terms (more negative), never the reverse --
# it is an average taken further out in the same tail VaR only points at.

# quick coherence sanity check: CVaR of a 50/50 blend of two books should
# never exceed the weighted average of their individual CVaRs (subadditivity)`,
    trap: `Using the parametric (normal-distribution) formulas for VaR and CVaR on a returns series with visible fat tails or negative skew -- options books, credit, anything with crash risk. The normal formula systematically understates CVaR specifically, right where its coherence property is supposed to matter most.`,
    followUp: `Your CVaR is 3.8% against a VaR of only 2.1% -- an unusually wide gap. What does that gap, by itself, tell you about the shape of the book's tail, and what strategy types tend to produce it?`,
  },
  {
    id: "qr-analytics-20260809-information-ratio",
    module: "analytics",
    title: "Information ratio vs Sharpe ratio",
    difficulty: "hard",
    question: `Your long-only equity strategy reports a Sharpe ratio of 0.9 and, in the same tearsheet, an information ratio of 1.6 relative to its benchmark. Both measure "return per unit of risk" -- what is actually different about what each one is dividing, and why can they diverge this much?`,
    thinking: `Pin down the two different numerators and denominators. Sharpe's numerator is total excess return over the risk-free rate; its denominator is total return volatility -- it asks how much reward you got for bearing the full risk of holding this, unhedged, in isolation. Information ratio's numerator is ACTIVE return -- the strategy's return minus its benchmark's return, the alpha generated versus a passive alternative -- and its denominator is tracking error, the volatility of THAT DIFFERENCE, not of the strategy's own total return. A long-only equity strategy is dominated by market beta: most of its volatility is just "the market moved", which drags Sharpe's denominator up without saying anything about manager skill. Once you subtract the benchmark, most of that shared market volatility cancels in both numerator and denominator, so a strategy with genuine stock-picking skill can show a much higher IR than Sharpe, because tracking error is a far smaller number than total volatility.`,
    answer: `Sharpe divides total excess return by total volatility -- it asks whether the whole position is worth holding, including the market exposure that comes for free with any long-only equity book. Information ratio divides active return (strategy minus benchmark) by tracking error (volatility of that difference), asking only whether the manager beat a passive alternative -- most of the shared market volatility cancels out in both numerator and denominator. A long-only manager with real stock-picking skill can show a much higher IR than Sharpe precisely because tracking error strips out the beta noise that dominates total volatility.`,
    python: `import numpy as np
import pandas as pd

# strat, bench: daily returns, strategy and its benchmark, same dates
active = strat - bench                       # what the manager actually contributed

ann = np.sqrt(252)
sharpe = (strat.mean() / strat.std()) * ann              # excess vs total risk
# (subtract risk-free rate from strat.mean() first for a strict Sharpe;
# this illustration omits it)

ir = (active.mean() / active.std()) * ann                # active return vs tracking error

print("Sharpe:", round(sharpe, 2), "  IR:", round(ir, 2))

# decompose WHY they diverge: how much of strat's total vol is shared
# market movement that cancels out once you look at (strat - bench)
beta = np.cov(strat, bench)[0, 1] / np.var(bench)
market_component_vol = beta * bench.std()
print("strategy vol:", round(strat.std() * ann, 3),
      "  tracking error:", round(active.std() * ann, 3))
# tracking error is typically a small fraction of total vol for a
# closet-indexer-adjacent long-only book -- that gap is exactly IR vs Sharpe`,
    trap: `Comparing a market-neutral fund's Sharpe directly against a long-only fund's information ratio as if they were the same statistic. A market-neutral book's Sharpe is already close to an IR, since there is little beta left to strip out, while a long-only fund's Sharpe and IR measure meaningfully different things -- putting them on one leaderboard without noting which ratio each used compares apples to a benchmark-relative orange.`,
    followUp: `The benchmark itself is not perfectly representative of the strategy's actual investable universe -- say, a small-cap fund benchmarked against a large-cap index. What does that mismatch do to the information ratio, and in which direction is it likely biased?`,
  },
  {
    id: "qr-analytics-20260810-factor-attribution",
    module: "analytics",
    title: "Attributing P&L to factor exposures",
    difficulty: "core",
    question: `Your book returned 2.3% last month. The PM wants to know how much of that came from your stock-picking versus how much came from unintentional exposure to well-known factors like momentum and value that happened to do well. How do you decompose the P&L, and what does the leftover residual actually mean?`,
    thinking: `Set up the decomposition as a linear model of returns onto known factor returns: the book's estimated net exposure to each factor in a standard set -- market, size, value, momentum, whatever the shop's risk model carries -- multiplied by that factor's realized return over the month gives the P&L attributable to simply holding that exposure through a month it happened to pay off, whether or not you meant to bet on it. Summing those factor contributions and subtracting from total P&L leaves the residual, which is, by construction, the return unexplained by the factor set -- the closest available proxy for genuine stock-specific alpha, provided the factor set is reasonably complete, because any real driver of returns the risk model omits will misleadingly show up inside "your skill" instead of being correctly attributed to an omitted factor. The practical value of doing this every month is not just bragging rights -- persistent, large, unintended factor tilts are a risk-management finding even when they made money this month, because the same tilt loses money the next month a favored factor reverses.`,
    answer: `Multiply the book's net exposure to each factor by that factor's realized return over the period, sum across factors for the factor-attributed P&L, and subtract from total P&L to get the residual. The residual is the return unexplained by the named factors -- your best proxy for genuine stock selection, but only as good as the factor set is complete, since any real return driver missing from the model gets misattributed into "skill" it did not earn. Report both: even a profitable month can reveal an unintended factor tilt worth hedging before it reverses against you.`,
    python: `import pandas as pd
import numpy as np

# exposures: net portfolio exposure to each factor (from the risk model)
# factor_rets: that factor's realized return this month
factors = ["market", "size", "value", "momentum"]
exposures = pd.Series([0.15, -0.05, 0.02, 0.30], index=factors)
factor_rets = pd.Series([0.018, -0.010, 0.004, 0.025], index=factors)

# each factor's dollar-weighted contribution to this month's P&L
factor_contrib = exposures * factor_rets
attributed = factor_contrib.sum()

total_pnl = 0.023                        # the book's actual monthly return
residual = total_pnl - attributed        # unexplained -- proxy for stock selection

print(factor_contrib.round(4))
print("factor-attributed:", round(attributed, 4),
      "residual (selection):", round(residual, 4))
# a large, persistent momentum contribution here is a risk flag even
# though it helped this month -- it reverses the next time momentum does`,
    trap: `Treating the residual as pure, trustworthy alpha without checking whether the factor set is actually complete for this book. A book with unhedged sector or country tilts, evaluated against a factor model that only carries style factors, will dump real sector and country P&L into the residual and everyone will congratulate the PM for stock-picking skill that was actually a sector bet.`,
    followUp: `Your momentum exposure of 0.30 is unusually high and has been rising for six months even though nobody set out to make a momentum bet. What in the portfolio construction process typically causes unintended factor tilts to drift upward like that over time?`,
  },
  {
    id: "qr-analytics-20260811-omega-ratio",
    module: "analytics",
    title: "The Omega ratio: using the whole distribution",
    difficulty: "core",
    question: `A PM asks why you would ever compute the Omega ratio when Sharpe and Sortino already exist on the tearsheet. Define Omega, explain what it captures that both of the others miss, and name a place it can still mislead you.`,
    thinking: `Locate what each ratio actually uses from the return distribution. Sharpe uses only the first two moments -- mean and variance -- collapsing the entire shape of the distribution into a single dispersion number that charges upside and downside symmetrically. Sortino improves the denominator to downside deviation, but it is still a single summary number of the below-threshold tail, blind to exactly how that tail is shaped beyond its root-mean-square magnitude. Omega uses the ENTIRE distribution with no distributional assumption at all: for a chosen threshold return, it is the ratio of the probability-weighted sum of gains above the threshold to the probability-weighted sum of losses below it -- equivalently, the ratio of the areas above and below the threshold under the return distribution's cumulative distribution function. Because it is built from the full CDF rather than any fixed number of moments, two strategies can share identical Sharpe AND identical Sortino while showing very different Omega, if one has a longer, thinner left tail that a single downside-deviation number compresses away but the full distribution still shows. Where it can still mislead: Omega remains an IN-SAMPLE statistic computed from whatever tail has actually shown up in your history -- for a strategy whose real tail event has simply not occurred yet (the negatively-skewed short-vol profile from earlier in this module), Omega has nothing more to grade it on than Sharpe or Sortino do; using the full distribution helps only with the risk that has already been observed, not the risk that has not.`,
    answer: `Omega is the ratio, at a chosen threshold, of the probability-weighted gains above it to the probability-weighted losses below it -- built from the full return distribution's CDF rather than any fixed number of moments. Sharpe collapses everything to mean and variance; Sortino improves the denominator to downside deviation but is still one summary number of the tail. Two strategies can match on both Sharpe and Sortino while differing sharply in Omega if one has a longer, thinner left tail the single downside-deviation number compresses away. It still cannot solve the unrealized-tail problem: it only makes fuller use of whatever tail has already shown up in the sample, which is no help for a crash that has not happened yet.`,
    python: `import numpy as np
import pandas as pd

def omega_ratio(returns, threshold=0.0):
    excess = returns - threshold
    gains = excess[excess > 0].sum()
    losses = -excess[excess < 0].sum()
    return gains / losses if losses > 0 else np.inf

def sharpe(returns):
    return returns.mean() / returns.std() * np.sqrt(252)

def sortino(returns, threshold=0.0):
    shortfall = np.minimum(returns - threshold, 0.0)
    dd = np.sqrt((shortfall ** 2).mean())
    return (returns.mean() - threshold) / dd * np.sqrt(252)

rng = np.random.default_rng(5)
# two series, same mean and variance by construction, different tail shape
symmetric = pd.Series(rng.normal(0.0006, 0.008, 1500))
neg_skew_tail = pd.Series(rng.normal(0.0009, 0.006, 1500))
neg_skew_tail.iloc[::150] -= 0.06   # rare, sharp drawdowns -- long thin left tail

for name, r in [("symmetric", symmetric), ("neg-skew tail", neg_skew_tail)]:
    print(name, round(sharpe(r), 2), round(sortino(r), 2), round(omega_ratio(r), 2))
# sharpe and sortino can land close for both; omega diverges more sharply,
# because it is the only one of the three reading the full tail shape`,
    trap: `Computing Omega at threshold 0 as a default without asking whether 0 is the economically meaningful cutoff for this book -- a funding cost, a risk-free rate, or a client hurdle rate is often the right threshold, and comparing two strategies' Omega ratios computed at different implicit thresholds is not a fair comparison at all, the same way comparing Sharpes computed under different annualization conventions is not.`,
    followUp: `Omega, Sharpe, and Sortino all agree in ranking two strategies A over B. Does that agreement make you trust the ranking more than any single number would justify on its own? (Somewhat -- agreement across statistics that use progressively more of the distribution's shape is weaker evidence of a shared blind spot than three symmetric-tail-only checks would be, but none of the three has seen a tail event neither history has produced yet, so the agreement still says nothing about unobserved risk.)`,
  },
  {
    id: "qr-analytics-20260812-skew-kurtosis",
    module: "analytics",
    title: "Skewness and kurtosis: what Sharpe hides",
    difficulty: "core",
    question: `Two strategies both have an annualized Sharpe of 1.5 and similar drawdown stats. Strategy A sells short-dated options (collects small premiums most days, occasionally takes a large loss). Strategy B is a diversified trend-following book. An allocator asks you to distinguish them using the return distribution itself, beyond Sharpe. What do you compute, and what do you expect to see?`,
    thinking: `Sharpe is mean divided by standard deviation -- it only uses the first two moments and implicitly treats the distribution as fully described by them, which is only exactly true for a Gaussian. Short-dated option selling is the textbook case Sharpe cannot see: many small positive days punctuated by rare large losses, because the payoff is bounded gains against effectively unbounded losses -- negative skew, fat tails (high excess kurtosis). Trend-following often shows the mirror image: many small losing whipsaw days, occasional large wins when a trend runs -- positive skew. Same Sharpe, opposite tail risk, and it is precisely the negative-skew strategy whose rare losses tend to cluster with poor liquidity, exactly when you can least afford them.`,
    answer: `Compute sample skewness and excess kurtosis on daily returns -- Sharpe only uses the first two moments and is blind to distribution shape. Expect Strategy A (short options) to show strongly negative skew and high excess kurtosis: many small gains, rare large losses, a classic short-gamma signature. Expect Strategy B (trend-following) to show positive skew: many small losing whipsaw days, occasional large winning days when a trend runs. Same Sharpe, opposite tail risk -- the option seller's losses cluster exactly when liquidity is worst, which Sharpe alone will never flag.`,
    python: `import pandas as pd
from scipy import stats

def tail_profile(rets: pd.Series) -> dict:
    return {
        "sharpe": rets.mean() / rets.std(ddof=1) * (252 ** 0.5),
        # skew < 0: rare large LOSSES (short-gamma signature)
        # skew > 0: rare large GAINS (long-gamma / trend signature)
        "skew": stats.skew(rets, bias=False),
        # excess kurtosis = kurtosis - 3; 0 is the normal-distribution
        # baseline, positive means fatter tails than a same-variance normal
        "excess_kurtosis": stats.kurtosis(rets, bias=False),
    }

profile_a = tail_profile(short_opts_returns)   # expect: skew << 0, kurtosis >> 0
profile_b = tail_profile(trend_returns)        # expect: skew > 0, more modest kurtosis

# same Sharpe can hide very different loss-clustering behavior -- check
# CVaR at a tail quantile too, since skew/kurtosis alone don't size the loss
cvar_5pct = {
    name: rets[rets <= rets.quantile(0.05)].mean()
    for name, rets in [("A", short_opts_returns), ("B", trend_returns)]
}`,
    trap: `Treating Sharpe as a complete risk summary because both strategies show the same number. Two return streams with identical mean and variance can have wildly different skew and kurtosis, and it is precisely the negative-skew, fat-tailed strategy whose rare losses tend to arrive during a liquidity crunch -- the worst possible time, which a two-moment statistic cannot see coming.`,
  },
  {
    id: "qr-analytics-20260813-time-under-water",
    module: "analytics",
    title: "Time under water: drawdown duration vs drawdown depth",
    difficulty: "warmup",
    question: `Two strategies both have a max drawdown of exactly 15%. Strategy A recovers to a new equity high within 3 months every time it draws down. Strategy B, on its worst drawdown, took 22 months to recover. Max drawdown alone treats these identically. What statistic captures the difference, and how do you compute it from an equity curve?`,
    thinking: `Max drawdown is a single number, the worst peak-to-trough DEPTH -- it says nothing about how long the strategy spent below its previous high, which is a separate dimension of pain that matters enormously to an allocator who has to sit through it. The statistic you want is time under water, sometimes called drawdown duration: for every day, is the equity curve currently below its running maximum, and if so, how long has it been below. You compute the running maximum (cummax) of the equity curve, then a boolean mask of days below it, then the length of each contiguous streak of True in that mask -- the longest such streak is your worst time-under-water figure, distinct from and complementary to max drawdown depth. A strategy can have a shallow max drawdown that takes forever to recover from, and a deep one that snaps back fast; allocators generally find the SLOW recovery far more painful to sit through than the DEEP-but-brief one, even at an identical max-drawdown number, because time under water is time the capital is not compounding and is time the manager faces redemption pressure.`,
    answer: `Compute time under water: the running maximum of the equity curve (cummax), then a boolean mask of days currently below that running max, then measure the length of each contiguous run of True -- the longest run is the worst drawdown DURATION, a separate axis from drawdown DEPTH. Strategy A and B tie on max drawdown but Strategy B's 22-month time under water is the more painful number to an allocator who has to sit through a redemption-pressure window nearly two years long versus three months, even though both strategies "only" lost 15% at the trough.`,
    python: `import pandas as pd
import numpy as np

equity = pd.Series(np.cumprod(1 + strategy_returns))   # cumulative equity curve

running_max = equity.cummax()
underwater = equity < running_max            # True whenever below the prior peak

# length of each contiguous underwater streak: a fresh streak id increments
# every time the boolean flips from False to True or True to False
streak_id = (underwater != underwater.shift(fill_value=False)).cumsum()
streak_lengths = underwater.groupby(streak_id).transform("sum")

max_time_underwater = int(streak_lengths[underwater].max())
max_drawdown_depth = float((equity / running_max - 1).min())

print("max drawdown depth:", round(max_drawdown_depth, 3))
print("longest time under water (days):", max_time_underwater)
# two strategies can match on the first number and differ hugely on the second`,
    trap: `Reporting max drawdown alone in a tearsheet as if it fully captures drawdown risk. A shallow-but-endless drawdown and a deep-but-brief one can carry the identical max-drawdown headline number while being completely different experiences to actually hold through -- always pair depth with duration.`,
    followUp: `Your time-under-water calculation shows the current drawdown, still ongoing, is already the longest in the strategy's history and has not yet recovered. How would you distinguish "unusually slow recovery, still within normal variation" from "the strategy's edge may have structurally decayed," using only the equity curve?`,
  },
  {
    id: "qr-analytics-20260814-rolling-beta-regime",
    module: "analytics",
    title: "Rolling beta: catching time-varying market exposure",
    difficulty: "core",
    question: `A strategy's full-sample beta to the market is 0.97 -- looks close to a 1x-market strategy, nothing alarming. But you suspect its market exposure actually shifted meaningfully partway through the sample. How do you check, and why might the full-sample number be misleading you?`,
    thinking: `A single full-sample beta averages over the whole history, so it necessarily blurs any regime change -- if the strategy ran at beta 0.5 for the first half and 1.5 for the second, the full-sample number can land near 1.0 despite the strategy never actually running anything close to 1x exposure at any single point in time. That's a materially different risk profile than steady ~1x exposure throughout. The fix: a rolling beta, cov(strategy, market)/var(market) computed over a trailing window (say 60 days) instead of the whole sample, which tracks how exposure actually evolves over time. This matters because a risk desk sizing the book off a stale full-sample number would size for the wrong exposure in either regime, and a beta shift like this is often an early symptom of the underlying signal decaying.`,
    answer: `The full-sample beta averages over the entire history, blurring any regime change -- a strategy running beta 0.5 then 1.5 can average out to ~1.0 despite never actually running near 1x exposure at any point. Check with a rolling beta: cov(strategy, market)/var(market) over a trailing window (e.g. 60 days), which tracks exposure as it actually evolves. A beta shift like this often signals the underlying signal decaying or a change in how the strategy is being run.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
n = 300
mkt = pd.Series(rng.normal(0, 0.01, n))
# true beta drifts from 0.5 to 1.5 halfway through -- a real regime shift in exposure
true_beta = np.where(np.arange(n) < 150, 0.5, 1.5)
strat = pd.Series(true_beta * mkt.values + rng.normal(0, 0.003, n))

window = 60
rolling_beta = strat.rolling(window).cov(mkt) / mkt.rolling(window).var()

print("beta early window (t=100):", round(rolling_beta.iloc[100], 2))   # ~0.54
print("beta late window  (t=250):", round(rolling_beta.iloc[250], 2))   # ~1.48

# a single full-sample beta blurs both regimes into one misleading number
full_sample_beta = strat.cov(mkt) / mkt.var()
print("full-sample beta (misleading):", round(full_sample_beta, 2))     # ~0.97`,
    trap: `Trusting a single full-sample beta as evidence the strategy has been market-neutral throughout -- it only tells you the AVERAGE exposure, and can mask a strategy that spent half its life running large directional bets that happened to cancel out in the average.`,
    followUp: `If the rolling beta shows a sudden persistent jump right after a specific date, what would you check first to figure out if it's a genuine strategy change vs. a data or universe issue?`,
  },
  {
    id: "qr-analytics-20260815-capture-ratio",
    module: "analytics",
    title: "Up-capture and down-capture ratios",
    difficulty: "warmup",
    question: `A PM asks for your strategy's up-capture and down-capture ratios versus the S&P 500. What are they, how do you compute them, and what does an up-capture of 60% with a down-capture of 40% tell you that a single overall Sharpe ratio doesn't?`,
    thinking: `Both ratios condition on the benchmark's sign. Up-capture restricts to periods where the benchmark return was positive, then divides the strategy's average return in those periods by the benchmark's average return in the same periods; down-capture does the identical thing restricted to benchmark-negative periods. The point is that ordinary beta is a single slope averaged across every regime, but a strategy's sensitivity to the market is very often asymmetric -- a defensive or option-like strategy can easily behave very differently when the market is falling versus rising, and one blended beta number erases exactly that distinction. Up 60% / down 40% describes a strategy that only gives back 40 cents for every dollar the benchmark loses, but still captures 60 cents for every dollar it gains -- a favorable asymmetry, and precisely the shape a tail-hedged, low-vol, or convex strategy is built to produce. Sharpe alone can't distinguish that from a strategy with flat, symmetric market sensitivity and the same overall volatility.`,
    answer: `Up-capture is the strategy's average return during benchmark-positive periods divided by the benchmark's average return in those same periods; down-capture is the same restricted to benchmark-negative periods, both expressed as percentages. Unlike a single overall beta, they split market sensitivity by direction. An up-capture of 60% with a down-capture of 40% describes an asymmetric, favorable profile -- losing less than the market in drawdowns while still meaningfully participating in rallies -- that Sharpe alone can't distinguish from a strategy with flat, symmetric beta.`,
    python: `import pandas as pd

strat = pd.Series([0.010, -0.008, 0.015, -0.020, 0.005])
bench = pd.Series([0.012, -0.015, 0.018, -0.025, 0.003])

up = bench > 0
down = bench < 0

up_capture = strat[up].mean() / bench[up].mean()        # e.g. 0.60 -> captures 60% of rallies
down_capture = strat[down].mean() / bench[down].mean()  # e.g. 0.40 -> gives back only 40% of selloffs
# down_capture < up_capture is the favorable asymmetry a PM wants to see`,
    trap: `Computing capture ratios over a short window with only a handful of up or down periods (e.g. one year of monthly data). Both ratios are averages over a small conditional sample, so a single outlier month swings them heavily -- the same small-sample fragility that shows up everywhere else in this module.`,
    followUp: `How would a strategy with genuine positive convexity (like a protective options overlay) show up differently in up-capture and down-capture than one that's simply lower-beta across the board?`,
  },
  {
    id: "qr-analytics-20260816-brinson-attribution",
    module: "analytics",
    title: "Brinson attribution: allocation effect vs selection effect",
    difficulty: "hard",
    question: `Your long-only portfolio outperformed its benchmark by 150bps last quarter. The PM wants to know how much of that came from overweighting the right SECTORS versus picking the right STOCKS within sectors. Walk through the Brinson decomposition.`,
    thinking: `Brinson attribution splits active return -- portfolio minus benchmark -- into two additive pieces, sector by sector, using each sector's portfolio weight, benchmark weight, and portfolio and benchmark returns within that sector. The allocation effect asks: holding stock-picking skill fixed at the benchmark's own sector returns, did you put more weight in sectors the benchmark itself did well in? It's (portfolio weight minus benchmark weight) times (benchmark sector return minus overall benchmark return) -- overweighting a sector that beat the benchmark average is rewarded even if your picks within it were mediocre. The selection effect asks the complementary question: within a sector, holding the weight fixed at the benchmark's, did your stock picks beat the benchmark's picks in that same sector? It's benchmark weight times (portfolio sector return minus benchmark sector return). Summing both across sectors reconstructs total active return, plus a small interaction term some versions fold into one side. The value is diagnostic, not just descriptive: a PM who believes they have stock-picking skill but whose outperformance is entirely allocation effect has a very different, more fragile edge than they think, since sector calls are a smaller, far more concentrated bet than genuine name-by-name selection.`,
    answer: `Brinson splits active return per sector into an allocation effect -- (portfolio weight minus benchmark weight) times (benchmark sector return minus benchmark total return), rewarding overweighting sectors that beat the benchmark average -- and a selection effect -- benchmark weight times (portfolio sector return minus benchmark sector return), rewarding better stock picks within a fixed sector weight. Summed across sectors, plus a small interaction term, they reconstruct total active return, and the split matters diagnostically: allocation-driven outperformance is a far more concentrated, fragile edge than genuine stock-selection skill.`,
    python: `import pandas as pd

# by-sector table: portfolio and benchmark weights and returns, one quarter
df = pd.DataFrame({
    "sector":  ["Tech", "Energy", "Financials", "Healthcare"],
    "w_port":  [0.40, 0.05, 0.20, 0.35],
    "w_bench": [0.30, 0.15, 0.25, 0.30],
    "r_port":  [0.12, -0.02, 0.03, 0.05],
    "r_bench": [0.10, -0.05, 0.02, 0.04],
}).set_index("sector")

r_bench_total = (df["w_bench"] * df["r_bench"]).sum()  # benchmark's total return

# allocation: rewarded for overweighting sectors that beat the benchmark
# average, using the BENCHMARK's return in that sector -- isolates the
# weighting decision from stock-picking
allocation = (df["w_port"] - df["w_bench"]) * (df["r_bench"] - r_bench_total)

# selection: rewarded for beating the benchmark's return WITHIN a
# sector, using the BENCHMARK's weight -- isolates the picking decision
selection = df["w_bench"] * (df["r_port"] - df["r_bench"])

total_active = allocation.sum() + selection.sum()
# reconstructs (portfolio total return - benchmark total return) up to
# the interaction term some Brinson variants report as a third line

summary = pd.DataFrame({"allocation": allocation, "selection": selection})`,
    trap: `Reporting only the sum of allocation and selection across all sectors and stopping there. The per-sector breakdown is where the useful information lives -- a PM might have a strongly positive allocation call in one sector offset by a strongly negative one elsewhere, netting to a small total that hides two real, offsetting decisions worth separately evaluating.`,
    followUp: `The interaction term -- (portfolio weight minus benchmark weight) times (portfolio sector return minus benchmark sector return) -- is sometimes folded into selection, sometimes reported separately. What does a large interaction term usually indicate? (Overweighting a sector AND picking better stocks in it coincided -- either genuine skill compounding, or a sign the sector call and the stock picks weren't really independent decisions.)`,
  },
  {
    id: "qr-analytics-20260817-ulcer-index",
    module: "analytics",
    title: "Ulcer Index: a drawdown-based risk metric that penalizes depth and duration together",
    difficulty: "core",
    question: `Max drawdown tells you the worst single peak-to-trough loss. It doesn't tell you whether that strategy spent one bad week underwater or three grinding years. What single number captures both depth AND duration of drawdowns, and how do you compute it?`,
    thinking: `Max drawdown is a single worst-case number -- it says nothing about how often or how long a strategy sits below its high-water mark, which is often what actually erodes an investor's patience and AUM. The Ulcer Index fixes this by taking the root-mean-square of the drawdown series itself, not just its minimum: square every day's percentage drawdown from the running peak, average across the whole history, take the square root. Squaring does two things at once -- it makes every drawdown day contribute regardless of sign, and it weights larger drawdowns more than proportionally, same intuition as variance vs mean absolute deviation -- and because it's an average over ALL days, not just the worst one, a strategy that's chronically 5% underwater scores worse than one that spikes to -15% for a single day and instantly recovers, even though the latter has the deeper max drawdown. It's a genuinely different lens from max drawdown, and pairs naturally with return to form the Martin ratio (return divided by Ulcer Index), the drawdown-duration-aware analog of Sharpe.`,
    answer: `Take the running peak-to-date, compute the percentage drawdown at every point, square it, average over the whole series, and take the square root -- that's the Ulcer Index. Squaring and averaging over every day, not just the worst one, means a strategy that's chronically underwater by a moderate amount scores worse than one with a single deep-but-brief drawdown, capturing duration as well as depth in one number.`,
    python: `import pandas as pd
import numpy as np

def ulcer_index(returns: pd.Series) -> float:
    cum = (1 + returns).cumprod()
    running_peak = cum.cummax()
    drawdown_pct = (cum - running_peak) / running_peak * 100   # <= 0 every day

    # RMS of the drawdown series -- squares penalize deep AND
    # persistent drawdowns more than a single worst-day number can
    return float(np.sqrt((drawdown_pct ** 2).mean()))

rng = np.random.default_rng(0)
daily_rets = pd.Series(rng.normal(0.0004, 0.01, 750))
ui = ulcer_index(daily_rets)

# Martin ratio: the drawdown-duration-aware analog of Sharpe
annualized_return = (1 + daily_rets).prod() ** (252 / len(daily_rets)) - 1
martin_ratio = annualized_return / (ui / 100)`,
    trap: `Confusing Ulcer Index with average drawdown (a plain mean of the drawdown series). Plain averaging treats a -1% day the same whether it's isolated or part of a long, grinding drawdown streak -- squaring is what makes persistent, compounding pain score worse than the same total loss spread out.`,
  },
  {
    id: "qr-analytics-20260818-cagr-vs-arithmetic-mean",
    module: "analytics",
    title: "CAGR vs arithmetic mean return: which belongs in the tearsheet headline?",
    difficulty: "warmup",
    question: `A strategy's daily returns average +0.05% arithmetic mean per day. Annualized naively (times 252), that's about +13.4%. But the actual compounded return over the year was only +9%. Both numbers are "correct" -- so which one do you put at the top of the tearsheet, and why do they diverge?`,
    thinking: `The arithmetic-mean annualization (mean daily return times 252) answers "what's the average size of a day," scaled up -- it's the right number for things like a single-day risk estimate or Sharpe's numerator, because Sharpe is explicitly built from the arithmetic mean and standard deviation of returns. CAGR (the geometric growth rate implied by final NAV over initial NAV) answers a different question: "if I actually held this position and let gains and losses both compound, what constant annual rate would get me from start to end." The gap between them grows with volatility -- Jensen's inequality means geometric mean is always less than or equal to arithmetic mean, and the gap is approximately half the variance of returns. A choppy, high-vol strategy with the same arithmetic mean as a smooth one will show a noticeably lower CAGR, because volatility itself is a drag on compounded wealth even with zero net directional bias. For the tearsheet headline -- "what did an investor in this actually earn" -- CAGR is the honest number; arithmetic-annualized return overstates realized performance and belongs in statistical descriptions like Sharpe, not headline P&L.`,
    answer: `Arithmetic-mean annualization (mean daily return times 252) answers a different question than CAGR (the actual compounded annual growth rate) -- they diverge because volatility itself drags down compounded wealth (Jensen's inequality: geometric mean is less than or equal to arithmetic mean, with the gap roughly variance over 2). CAGR is what an investor who actually held the position through both wins and losses actually earned, so it's the honest headline number for a tearsheet; the arithmetic-annualized figure belongs in statistical contexts like Sharpe, not as the top-line return.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(2)
daily_ret = pd.Series(rng.normal(0.0005, 0.012, size=252))  # mean +0.05%/day, realistic vol

arith_annual = daily_ret.mean() * 252
nav = (1 + daily_ret).cumprod()
cagr = nav.iloc[-1] ** (252 / len(daily_ret)) - 1

print(f"arithmetic-annualized: {arith_annual:.2%}")
print(f"CAGR (actual compounded): {cagr:.2%}")

# the Jensen's-inequality approximation: arithmetic minus geometric ~= variance / 2
approx_gap = daily_ret.var() * 252 / 2
print(f"variance-drag approximation of the gap: {approx_gap:.2%}, actual gap: {arith_annual - cagr:.2%}")`,
    trap: `Using the arithmetic-annualized number as the headline return and mentioning volatility only as a separate, unrelated fact. They're not independent -- the whole gap between the two return numbers IS the cost of that volatility, so quoting arithmetic-annualized return without acknowledging it overstates the achievable outcome, especially for higher-vol strategies where the gap can be several points.`,
    followUp: `Does this change how you should annualize the standard deviation itself for the Sharpe denominator? (No -- Sharpe is defined off the arithmetic mean and standard deviation of period returns scaled by sqrt(252), a different, internally consistent convention; don't mix a geometric numerator with an arithmetic-style denominator.)`,
  },
  {
    id: "qr-analytics-20260819-var-backtesting-kupiec",
    module: "analytics",
    title: "VaR backtesting: Kupiec's POF test for breach-rate validation",
    difficulty: "hard",
    question: `Your daily 99% VaR model says true losses shouldn't exceed the reported VaR level more than about 1% of days. Over the last 250 trading days you observe 7 breaches. Is that model broken, or is 7 within normal statistical noise for a 99% VaR?`,
    thinking: `Frame it as a binomial hypothesis test -- exactly Kupiec's proportion-of-failures (POF) test. Under a correctly calibrated 99% VaR, each day is approximately an independent Bernoulli trial with breach probability p=0.01, so breach count over n=250 days should be roughly Binomial(250, 0.01), expected count 2.5 with meaningful sampling variation around it -- 7 is elevated but you need the actual test statistic, not a gut call on "7 vs 2.5 looks like a lot." Kupiec's likelihood-ratio statistic compares the likelihood of the observed data under the model's assumed p against the likelihood under the empirically observed breach rate x/n; under the null (model correctly calibrated) it's asymptotically chi-squared with 1 degree of freedom, giving a real p-value. Worth stating explicitly: POF only tests breach FREQUENCY, not independence or clustering -- a model can pass POF with exactly the right average breach count while breaches cluster suspiciously in specific periods, a distinct failure (slow adaptation to changing volatility) that needs a separate independence test (Christoffersen's) layered on top.`,
    answer: `Test it formally with Kupiec's POF test rather than eyeballing: under a correctly calibrated model, breaches are Binomial(n, p) with p=0.01, and Kupiec's likelihood-ratio statistic -- comparing the likelihood of the data under the assumed p versus under the observed breach rate -- is asymptotically chi-squared with 1 degree of freedom under the null of correct calibration. Compute it and get an actual p-value for 7-in-250 rather than trusting intuition. Remember POF only checks breach FREQUENCY, not clustering -- a separate independence test (Christoffersen) is needed to catch a model whose breaches bunch up even when the long-run rate looks fine.`,
    python: `import numpy as np
from scipy import stats

def kupiec_pof_test(n_breaches: int, n_obs: int, p: float = 0.01):
    p_hat = n_breaches / n_obs
    if p_hat == 0:
        p_hat = 1e-10                       # avoid log(0) at the boundary

    # log-likelihood under the MODEL's assumed breach probability
    ll_null = (n_obs - n_breaches) * np.log(1 - p) + n_breaches * np.log(p)
    # log-likelihood under the OBSERVED breach rate (the unconstrained MLE)
    ll_alt = (n_obs - n_breaches) * np.log(1 - p_hat) + n_breaches * np.log(p_hat)

    lr_stat = -2 * (ll_null - ll_alt)       # asymptotically chi2(1) under H0
    p_value = 1 - stats.chi2.cdf(lr_stat, df=1)
    return lr_stat, p_value

lr_stat, p_value = kupiec_pof_test(n_breaches=7, n_obs=250, p=0.01)
print(round(lr_stat, 2), round(p_value, 4))
# a p-value below ~0.05 rejects "the model's 1% breach rate is correct" --
# 7-in-250 is right around the boundary, worth a formal look rather than a guess`,
    trap: `Concluding a VaR model is fine purely because the breach COUNT over some window looks close to expected, without checking clustering. A model that always breaches in tight clusters right after volatility regime shifts (and stays quiet otherwise) can post a textbook-average breach rate while still being dangerously slow to react exactly when it matters -- Kupiec's test alone is blind to that failure mode.`,
    followUp: `Kupiec rejects your model at the 5% level. Before concluding the VaR methodology itself is broken, what's a simpler explanation worth ruling out first? (A genuine regime shift in realized volatility that a static or slow-adapting VaR window hasn't caught up to yet -- check whether breaches cluster in a specific sub-period; if so, the fix might be a faster-adapting volatility estimate, like a shorter EWMA halflife, rather than an overhaul of the VaR framework itself.)`,
  },
  {
    id: "qr-analytics-20260820-long-short-attribution",
    module: "analytics",
    title: "Attributing P&L between the long and short book",
    difficulty: "warmup",
    question: `Your market-neutral book returned 1.8% last month. The PM wants to know: did the longs make money, did the shorts make money, or both -- and is that split by itself enough to tell you whether the strategy is working as designed?`,
    thinking: `This is the same additive-attribution bookkeeping as the sector-attribution card, just partitioned by side (long vs short) instead of by sector -- lagged weight times return, summed within the long sleeve and within the short sleeve separately, and the two pieces must reconcile to the total by construction, same discipline as before. The genuinely interesting question the PM is really asking, though, is not just which side made money but what a HEALTHY market-neutral month's split looks like: in a rising market, the short side losing money in absolute terms is not automatically bad news -- shorts are expected to lose during a rally, and what matters is whether they lost LESS than a passive short position would have, i.e. still contributed positive alpha relative to the market. So the raw long/short P&L split needs a benchmark-relative read, not a face-value one, or you will misdiagnose a perfectly healthy month as "the shorts are broken" simply because the market went up and shorts cost money in absolute dollar terms -- which is expected and by design, not a symptom.`,
    answer: `Compute lagged weight times return, summed separately within the long and short sleeves -- the two reconcile to total P&L exactly like sector attribution. But the raw long/short split alone is not enough to judge health: in an up month, shorts losing money in absolute terms is expected by design, so the real diagnostic is whether each side beat its own passive benchmark -- did the shorts underperform the market by MORE than they cost (net short alpha), and did the longs beat the market by more than their beta exposure would predict (net long alpha) -- not whether either side's raw P&L sign matches some naive expectation.`,
    python: `import pandas as pd

pos = weights.shift(1)                     # position that earned the day's return
contrib = pos * rets                       # per-name daily contribution

is_long = weights.shift(1) > 0
is_short = weights.shift(1) < 0

long_pnl = contrib.where(is_long, 0.0).sum(axis=1)
short_pnl = contrib.where(is_short, 0.0).sum(axis=1)

month = slice("2026-07-01", "2026-07-31")
long_month = long_pnl.loc[month].sum()
short_month = short_pnl.loc[month].sum()
total_month = contrib.loc[month].sum().sum()

assert abs((long_month + short_month) - total_month) < 1e-10   # reconciles

# the benchmark-relative read: how much did each side beat a PASSIVE
# version of the same side (market beta exposure) rather than judging
# the raw sign alone
mkt_ret = market_rets.loc[month]
long_gross = weights.shift(1).where(is_long, 0.0).abs().sum(axis=1).loc[month]
passive_long_pnl = (long_gross * mkt_ret).sum()
long_alpha = long_month - passive_long_pnl`,
    trap: `Reading a losing short book in an up month as evidence the short-selection process is broken. Shorts are EXPECTED to lose money in absolute dollar terms during a rally -- the diagnostic question is relative (did they lose less than a passive short would have), not absolute (did they lose money at all).`,
    followUp: `Both the long alpha and short alpha look healthy and positive individually, but the strategy's overall Sharpe has been declining. What does a healthy per-side attribution NOT rule out as an explanation? (It doesn't rule out rising correlation between the long and short sleeves' idiosyncratic returns -- crowding, or both sides converging on similar sector bets -- which can shrink the diversification benefit and hurt overall Sharpe even while each side's own stock-selection skill remains intact; check the correlation of long-sleeve and short-sleeve residual returns over time, not just their individual attribution.)`,
  },
  {
    id: "qr-analytics-20260821-losing-streaks",
    module: "analytics",
    title: "Longest losing streak and risk of ruin",
    difficulty: "warmup",
    question: `Your strategy has a 55 percent daily hit rate and a healthy payoff ratio, giving it solidly positive expectancy and a respectable Sharpe. A PM asks a different question: what's the longest losing streak you should realistically expect to see, and could a bad enough streak actually threaten the fund even though the long-run expectancy is positive? How do you answer both halves?`,
    thinking: `Separate "will this strategy make money over time", answered by expectancy, already positive here, from "what does the path to that long-run average look like", a completely different question Sharpe and expectancy alone do not answer. For a sequence of independent win/loss days with win probability p, the expected longest losing streak over N trials grows like the logarithm of N divided by the logarithm of one over the loss probability -- so even a genuinely profitable strategy with a 45 percent daily loss probability will, over a few years of trading days, very likely produce a losing streak of 8, 10, even 12 consecutive days at some point, purely from the arithmetic of runs in a long enough sequence, with zero implication that the edge has broken. That's the "expect it" half. The "could it threaten the fund" half depends on position sizing relative to that realistic streak length, not on expectancy: a strategy sized so that ten consecutive losses would draw the book down by an amount that trips a stop-out, forces deleveraging at the worst moment, or breaches investor redemption terms can be genuinely ruined by a sequence that was entirely normal and expected for its own hit rate -- the classic gambler's-ruin framing, where positive expectancy guarantees long-run profitability only if you can survive every plausible short-run path, and bet size, not edge, is what determines survival.`,
    answer: `Two separate questions. How long a losing streak to expect: for daily independent-ish trials with a 45 percent loss probability, the expected longest streak over a few years of trading days is genuinely in the 8-to-12-day range just from the mathematics of runs in a long sequence -- not evidence the edge has died. Whether it can hurt the fund: that depends entirely on position sizing relative to that realistic streak length, not on the positive expectancy -- a strategy sized so ten losses in a row would trigger a stop-out, forced deleveraging, or a redemption-triggering drawdown can be ruined by a sequence that was statistically ordinary for its own hit rate. Positive expectancy guarantees long-run success only if sizing lets you survive the plausible short-run paths, which is a bet-sizing question, not an edge question.`,
    python: `import numpy as np

p_win = 0.55
p_loss = 1.0 - p_win
n_days = 252 * 3   # three years of daily trials

# analytic approximation: expected longest run of losses in n iid trials
# with loss probability p_loss (a standard runs-of-failures result)
expected_longest_streak = np.log(n_days * p_win) / np.log(1.0 / p_loss)
print(round(expected_longest_streak, 1))   # roughly 8-9 days -- normal, not a red flag

# confirm empirically by simulation rather than trusting the formula alone
rng = np.random.default_rng(0)
trials = 2000
longest = np.empty(trials)
for i in range(trials):
    outcomes = rng.random(n_days) > p_win     # True = losing day
    max_run = cur_run = 0
    for lost in outcomes:
        cur_run = cur_run + 1 if lost else 0
        max_run = max(max_run, cur_run)
    longest[i] = max_run
print(np.median(longest), np.percentile(longest, 95))   # median ~ formula; tail is longer

# the ruin question: at what streak length does realistic loss size breach a stop-out?
daily_loss_size = 0.008          # typical loss magnitude as a fraction of book
stop_out_dd = 0.20               # fund's forced-deleveraging threshold
streak_that_breaches = stop_out_dd / daily_loss_size
print(round(streak_that_breaches))   # compare this to the 95th-percentile streak above`,
    trap: `Reading a long losing streak in live trading as proof the strategy broke, and cutting it exactly when a statistically ordinary run for its own hit rate occurs -- the same "fired a coin for two tails" mistake as judging Sharpe from too short a track record, just expressed through consecutive losses instead of a rolling window. The right response to a streak within the expected range is to check sizing survived it, not to distrust the edge.`,
    followUp: `Two strategies have identical expectancy and Sharpe, but strategy A wins 65 percent of days with smaller, steadier gains while strategy B wins 40 percent of days with larger, lumpier gains. Which one has the longer expected losing streak, and does that change how you'd size each one? (Strategy B, with the lower win probability, has a materially longer expected losing streak by the same run-length formula even at equal Sharpe, which argues for sizing it more conservatively relative to any fixed stop-out or drawdown limit than the math of expectancy or Sharpe alone would suggest.)`,
  },
  {
    id: "qr-analytics-20260822-sortino-mar",
    module: "analytics",
    title: "Sortino ratio: only downside deviation, and the MAR choice that quietly changes the number",
    difficulty: "core",
    question: `You report both Sharpe and Sortino ratios on a tearsheet. The Sortino is much higher than the Sharpe for a strategy with a lot of small positive returns and a few larger losses. Explain why, and explain the one input choice in Sortino people usually leave at a lazy default without thinking about it.`,
    thinking: `Sharpe's denominator is total standard deviation, which penalizes all dispersion, upside surprises included, even though nobody actually complains about unexpectedly large gains. Sortino replaces that denominator with downside deviation, computed only from returns falling below a chosen minimum acceptable return, MAR, so a distribution with lots of small positive noise, which inflates Sharpe's denominator for no real risk reason, but only a few genuine losses shows a much smaller downside deviation and hence a much higher Sortino. That gap is mechanically expected, not evidence the strategy is actually safer than Sharpe suggests -- it is a narrower, different definition of risk. The overlooked input is MAR itself: many implementations default it to zero, so any negative return counts as downside, but the theoretically correct MAR is the investor's actual required or target return, such as the risk-free rate or a hurdle rate. Using zero versus the risk-free rate materially changes which returns count as downside and shifts the ratio, so two Sortino numbers computed under different MAR conventions are not comparable, even for the identical return series.`,
    answer: `Sharpe penalizes upside and downside dispersion equally; Sortino only penalizes returns below a minimum acceptable return, MAR, so a strategy with lots of harmless small positive noise but few real losses looks much better on Sortino purely because upside variance no longer counts against it -- that's by construction, not proof of lower true risk. The overlooked input is MAR itself: defaulting to zero versus using the risk-free rate or a hurdle rate changes which returns are classified as downside, so Sortino ratios computed under different MAR conventions aren't comparable, even for the same series.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
# lots of small positive noise, a few larger losses
ret = pd.Series(np.r_[rng.normal(0.003, 0.004, 220), -rng.exponential(0.02, 20)])

rf_daily = 0.00012   # ~3% annualized risk-free, expressed as a daily rate

def sortino(r: pd.Series, mar: float) -> float:
    downside = r[r < mar] - mar
    # square, mean over ALL observations (not just downside ones), then sqrt --
    # the standard downside-deviation definition, not a mean of only the losses
    downside_dev = np.sqrt((downside ** 2).sum() / len(r))
    return (r.mean() - mar) / downside_dev * np.sqrt(252)

sharpe = (ret.mean() - rf_daily) / ret.std() * np.sqrt(252)
sortino_mar0 = sortino(ret, mar=0.0)
sortino_mar_rf = sortino(ret, mar=rf_daily)

print("Sharpe:          ", round(sharpe, 2))
print("Sortino, MAR=0:  ", round(sortino_mar0, 2))
print("Sortino, MAR=rf: ", round(sortino_mar_rf, 2))
# both Sortino numbers exceed Sharpe, but they differ from EACH OTHER too --
# the MAR convention alone moves the ratio`,
    trap: `Comparing two funds' Sortino ratios from different sources, tearsheets or vendors, without checking they used the same MAR convention. One desk's MAR=0 Sortino and another's MAR=risk-free-rate Sortino can rank two funds in the opposite order from what a consistent calculation would show.`,
  },
  {
    id: "qr-analytics-20260823-tail-ratio",
    module: "analytics",
    title: "Tail ratio: a percentile-based alternative to skew for return asymmetry",
    difficulty: "warmup",
    question: `Your tearsheet reports skewness to describe whether a strategy's returns are asymmetric, but a single extreme day, a one-off flash crash print, swings the skewness number from positive to negative. A teammate suggests reporting the tail ratio instead. What is it, and why is it more robust to that one outlier?`,
    thinking: `Skewness is built from CUBED deviations from the mean, so it weights extreme values enormously -- a single day many standard deviations out contributes disproportionately to the whole statistic, and can flip its sign even though the other few hundred days of returns look completely ordinary. The tail ratio sidesteps that by comparing two ORDER STATISTICS instead: typically the 95th percentile of returns divided by the absolute value of the 5th percentile, describing "how big are typical good days relative to typical bad days" using specific quantiles rather than every value raised to the third power. Order statistics are far less sensitive to any single most-extreme observation, since moving the very worst day further out doesn't change what the 5th percentile IS as long as it stays past that percentile rank -- but that robustness has a real cost: the tail ratio only reports two specific points on the distribution and says nothing about shape between them or about anything beyond the chosen percentiles, so it's a complement to skew and kurtosis on a tearsheet, not a wholesale replacement.`,
    answer: `The tail ratio is typically the 95th percentile of returns divided by the absolute value of the 5th percentile, describing the size of typical good days relative to typical bad days. It's more robust than skewness because skewness uses cubed deviations that let a single extreme outlier dominate and even flip the statistic's sign, while a percentile is an order statistic that doesn't move just because the single worst day gets more extreme. The tradeoff: it only describes two specific quantiles and ignores everything about shape elsewhere, so it belongs alongside skew and kurtosis on a tearsheet, not in place of them.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(18)
ret = pd.Series(rng.normal(0.0006, 0.01, 500))
ret.iloc[250] = -0.18   # inject one flash-crash-style outlier day

skew_before = ret.drop(index=250).skew()
skew_after = ret.skew()
print("skew without outlier:", round(skew_before, 3))   # 0.2 -- mildly positive
print("skew with outlier:   ", round(skew_after, 3))    # -5.025 -- flips sign entirely

def tail_ratio(r: pd.Series) -> float:
    p95 = np.percentile(r, 95)
    p5 = np.percentile(r, 5)
    return p95 / abs(p5)

tr_before = tail_ratio(ret.drop(index=250))
tr_after = tail_ratio(ret)
print("tail ratio without outlier:", round(tr_before, 3))
print("tail ratio with outlier:   ", round(tr_after, 3))
# barely moves -- one day past the 5th percentile doesn't change the
# 5th percentile itself, unlike skew's cubed-deviation sensitivity`,
    trap: `Treating the tail ratio as a full replacement for skewness rather than a complementary, more robust view. A strategy can have a perfectly reasonable 95th/5th percentile ratio while still having catastrophic, rare tail events beyond the 5th percentile that the ratio, by construction, never looks at -- CVaR or expected shortfall are what capture that further-out tail behavior, not the tail ratio.`,
  },
  {
    id: "qr-analytics-20260824-returns-based-style-analysis",
    module: "analytics",
    title: "Returns-based style analysis vs holdings-based attribution",
    difficulty: "core",
    question: `You're asked to explain a fund's Sharpe ratio and factor exposures, but you only have its daily NAV return series -- no position-level holdings. Can you still do factor attribution without holdings data, and what's fundamentally different about what you're able to conclude compared to having the actual positions?`,
    thinking: `Yes, and the tool is returns-based style analysis: regress the fund's return series on a chosen set of factor or benchmark return series -- often with weights constrained to sum to one, sometimes long-only -- to infer an average IMPLIED exposure over the regression window, with no holdings data required at all, which is exactly why it exists for opaque or non-disclosing funds. But be precise about what that regression actually recovers: a single, window-averaged blend, blind to anything that happened INSIDE the window. A fund that was fully in value in the first half of the window and fully in momentum in the second half regresses to something like a steady 50/50 blend it never actually held on any single day. It's also entirely bounded by the factor set you supply -- the regression force-fits the closest linear combination of whatever you gave it, right or wrong, and a high R-squared only tells you the fit was close, not that the fund's true underlying exposure is being captured correctly. Holdings-based attribution instead measures the actual positions at each date directly -- ground truth, not an inferred average -- and can trace a period's return to the specific position or sector that drove it.`,
    answer: `Yes -- regress the fund's returns on a chosen set of factor or benchmark return series, typically with weights constrained to sum to one, to infer an average implied exposure with no holdings data needed at all. The catch is that it only recovers a window-averaged exposure and is blind to what happened inside the window: a fund that rotated fully from value to momentum mid-period can come back looking like a steady blend of both that it never actually held on any single day. It's also limited to whatever factors you supply, force-fitting the closest linear combination even if the fund's true edge isn't spanned by that factor set. Holdings-based attribution gives the real position-level exposure at each date and can trace returns to the actual driver, not a statistical proxy.`,
    python: `import numpy as np
from scipy.optimize import minimize

def style_weights(fund_returns: np.ndarray, factor_returns: np.ndarray) -> np.ndarray:
    # factor_returns: (n_days, n_factors). Constrain weights to sum to 1 and
    # be non-negative -- the classic Sharpe style-analysis long-only constraint.
    n_factors = factor_returns.shape[1]

    def sse(w):
        return np.sum((fund_returns - factor_returns @ w) ** 2)

    result = minimize(
        sse, x0=np.full(n_factors, 1 / n_factors),
        bounds=[(0, 1)] * n_factors,
        constraints={"type": "eq", "fun": lambda w: w.sum() - 1},
    )
    return result.x   # the fund's IMPLIED average exposure over this window --
                       # not proof it held this mix on any single day inside it`,
    trap: `Treating a high R-squared from the style regression as proof the fund genuinely "is" that blend of factors, when unstable weights across rolling sub-windows are themselves evidence of real within-window rotation being averaged away, not evidence of a stable, well-identified style.`,
    followUp: `You run the same regression on three overlapping one-year rolling windows and get noticeably different weight blends each time. Does that instability argue for a shorter window, a longer one, or does it mean returns-based analysis just isn't the right tool for this fund?`,
  },
  {
    id: "qr-analytics-20260825-annualize-weekly-sharpe",
    module: "analytics",
    title: "Annualizing a Sharpe ratio computed from weekly returns",
    difficulty: "core",
    question: `A strategy only rebalances weekly, so you compute its Sharpe from a series of weekly returns instead of daily. A teammate takes that weekly Sharpe and multiplies by sqrt(252) out of habit, since that's what they always do. What's wrong with that, and what should they do instead?`,
    thinking: `Trace where the sqrt(252) actually comes from before applying it out of habit: annualizing a Sharpe computed from period returns means multiplying by the square root of the number of PERIODS PER YEAR, because mean return scales linearly with the number of periods while standard deviation scales with its square root under the usual independence assumption, so the ratio of the two scales with the square root of the period count. sqrt(252) is specifically the number of trading days in a year -- it's the right multiplier only when the underlying returns are DAILY. Weekly returns have roughly 52 periods a year, so the correct multiplier is sqrt(52), not sqrt(252); using sqrt(252) on weekly returns overstates the annualized Sharpe by roughly sqrt(252/52), about 2.2 times too large. The general rule to internalize rather than the specific constant to memorize: match the square-root multiplier to the actual return frequency the Sharpe was computed from -- sqrt(252) for daily, sqrt(52) for weekly, sqrt(12) for monthly -- and if returns aren't independent period to period, even the matched multiplier is an approximation, not an exact answer.`,
    answer: `The sqrt(252) multiplier annualizes a Sharpe computed from DAILY returns specifically -- 252 is the count of trading periods per year, and the square-root scaling only holds relative to whatever period the returns are actually measured in. Weekly returns have about 52 periods per year, so the correct multiplier is sqrt(52), not sqrt(252); applying sqrt(252) to a weekly Sharpe overstates it by roughly sqrt(252/52), about 2.2 times too large. General rule: match the square-root multiplier to the return frequency the Sharpe was computed from, and remember even the matched multiplier assumes returns are independent across periods, which weekly rebalancing doesn't guarantee.`,
    python: `import pandas as pd
import numpy as np

weekly_returns = pd.Series([0.012, -0.004, 0.018, 0.006, -0.009, 0.014])

weekly_sharpe = weekly_returns.mean() / weekly_returns.std()

# WRONG: sqrt(252) is the DAILY annualization constant, applied to weekly data
sharpe_wrong = weekly_sharpe * np.sqrt(252)

# RIGHT: weekly returns compound roughly 52 times a year
sharpe_right = weekly_sharpe * np.sqrt(52)

print("weekly Sharpe:             ", round(weekly_sharpe, 3))
print("wrongly annualized (x252): ", round(sharpe_wrong, 3))
print("correctly annualized (x52):", round(sharpe_right, 3))
print("overstatement factor:      ", round(np.sqrt(252 / 52), 3))   # ~2.2x too large`,
    trap: `Copy-pasting sqrt(252) into every Sharpe calculation as a reflex, regardless of the return frequency actually being annualized. The bug is invisible in the code -- np.sqrt(252) is a perfectly valid, no-error expression -- and only shows up as a Sharpe ratio that looks about twice as good as the strategy actually is.`,
    followUp: `The strategy's weekly returns turn out to have meaningful positive autocorrelation from serial rebalancing lag. Does that push the true annualized Sharpe above or below the naive sqrt(52) estimate, and why?`,
  },
  {
    id: "qr-analytics-20260826-sterling-ratio",
    module: "analytics",
    title: "Sterling ratio: return relative to average drawdown, and how it differs from Calmar",
    difficulty: "warmup",
    question: `You already report Calmar ratio (annualized return over max drawdown) on your tearsheet. A colleague suggests adding the Sterling ratio too, saying Calmar is "too sensitive to a single bad day." What does Sterling actually change, and is the criticism fair?`,
    thinking: `Locate exactly what each ratio divides by: Calmar uses the single WORST peak-to-trough drawdown over the whole period as its denominator, so one exceptionally bad, possibly non-representative stretch dominates the entire metric regardless of how the strategy behaved otherwise. Sterling instead uses an average of the largest few drawdowns (or average annual max drawdown across sub-periods, depending on convention), which smooths out the influence of any single worst episode and reflects a "typical bad period" rather than a "worst possible period." The criticism is fair in spirit -- Calmar's reliance on one extreme point makes it sensitive to sample length, since a longer backtest simply has more opportunities to produce one very bad drawdown that then dominates the ratio without reflecting a real change in ongoing risk. Sterling trades that for a different weakness: it's less standardized, since the exact averaging convention varies by source.`,
    answer: `Calmar divides annualized return by the single worst peak-to-trough drawdown, so one extreme episode can dominate the entire metric. Sterling divides by an average of the several largest drawdowns (or average annual max drawdown, depending on convention) instead of just the worst one, which smooths out the influence of any single bad stretch and is less sensitive to sample length -- a longer backtest has more chances to produce one very bad max drawdown, inflating Calmar's denominator without reflecting a real change in ongoing risk. The criticism is fair, but Sterling isn't a free upgrade: its exact definition varies by source, so it's less standardized than Calmar and needs its convention stated explicitly.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
returns = pd.Series(rng.normal(0.0004, 0.012, 252 * 5))   # 5 years daily
cum = (1 + returns).cumprod()
running_max = cum.cummax()
drawdown = cum / running_max - 1   # negative series

# Calmar: return over the SINGLE worst drawdown
ann_return = returns.mean() * 252
calmar = ann_return / abs(drawdown.min())

# Sterling (one common convention): return over the average of each
# year's max drawdown, smoothing out reliance on one extreme episode
yearly_max_dd = drawdown.groupby(np.arange(len(drawdown)) // 252).min()
sterling = ann_return / abs(yearly_max_dd.mean())

print(f"Calmar:   {calmar:.2f}")
print(f"Sterling: {sterling:.2f}")`,
    trap: `Comparing a Calmar and Sterling ratio pulled from two different vendors or papers without checking their exact denominator convention -- Sterling in particular has no single standardized formula (some add a fixed buffer to the denominator, some average a fixed number of worst drawdowns, some use annual max drawdowns), so an apples-to-apples comparison requires confirming both sources define it the same way.`,
  },
  {
    id: "qr-analytics-20260827-gross-vs-net-attribution",
    module: "analytics",
    title: "Separating gross alpha from net-of-cost alpha in a tearsheet",
    difficulty: "core",
    question: `A strategy's tearsheet shows a gross Sharpe of 2.1, but after transaction costs the net Sharpe is 1.3 -- a big gap. A PM asks you to break down WHERE that gap comes from: is it concentrated in a few names, a few time periods, or spread evenly? How do you attribute the cost drag rather than just reporting the two headline numbers?`,
    thinking: `Gross Sharpe and net Sharpe reported as two summary numbers hide exactly the diagnostic information a PM needs to act on -- knowing the gap exists doesn't tell you whether to fix a specific subset of trades or accept the cost structure as a fair price for the strategy's turnover. Decompose cost drag the same way you'd decompose any P&L: per name (is cost concentrated in a handful of illiquid, wide-spread names that could simply be excluded from the universe with little alpha lost?), per period (does cost spike during specific volatility regimes when spreads widen, meaning the strategy trades right when it's most expensive to trade?), and per trade size (is a small number of oversized trades eating a disproportionate share of costs via market impact, suggesting a trade-size cap rather than a universe change?). This decomposition turns a single scary headline gap into a specific, actionable finding -- "60% of the cost drag comes from 8 illiquid small-caps that contribute 4% of gross alpha" is something a PM can act on immediately; "net Sharpe is lower than gross Sharpe" is not.`,
    answer: `Don't stop at the two headline Sharpes -- decompose the cost drag the same way you'd decompose P&L: by name (is cost concentrated in a handful of illiquid names contributing little alpha?), by period (does it spike in high-vol regimes when spreads widen?), and by trade size (is a few oversized trades driving disproportionate impact cost?). That turns "net Sharpe is lower than gross" into an actionable finding the PM can act on, like excluding a specific subset of names or capping trade size, instead of accepting the whole strategy's cost structure as fixed.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 500
trades = pd.DataFrame({
    "ticker": rng.choice(["A", "B", "C", "D", "E"], size=n, p=[0.3, 0.3, 0.2, 0.1, 0.1]),
    "gross_pnl": rng.normal(50, 200, size=n),
    "cost": np.abs(rng.normal(20, 40, size=n)),
})
# a handful of trades in illiquid names D and E carry outsized cost
trades.loc[trades["ticker"].isin(["D", "E"]), "cost"] *= 4

by_ticker = trades.groupby("ticker").agg(
    gross_pnl=("gross_pnl", "sum"), total_cost=("cost", "sum")
)
by_ticker["net_pnl"] = by_ticker["gross_pnl"] - by_ticker["total_cost"]
by_ticker["cost_share_of_total_cost"] = by_ticker["total_cost"] / trades["cost"].sum()
by_ticker["alpha_share_of_gross"] = by_ticker["gross_pnl"] / trades["gross_pnl"].sum()

print(by_ticker.sort_values("cost_share_of_total_cost", ascending=False).round(3))
# D and E likely show a cost share far exceeding their alpha share --
# the actionable, name-level finding behind the aggregate Sharpe gap`,
    trap: `Reporting the gross-to-net Sharpe gap as a single aggregate number without decomposing it, which invites the PM to either accept the whole strategy's cost structure as-is or cut the entire strategy -- when the real fix might be excluding a handful of illiquid names or capping trade size in specific situations, a far less drastic and more targeted action.`,
  },
  {
    id: "qr-analytics-20260828-vol-regime-tearsheet",
    module: "analytics",
    title: "Splitting a tearsheet by volatility regime: why a good blended Sharpe can hide a bad story",
    difficulty: "core",
    question: `Your strategy's full-sample Sharpe is 1.4, which looks solid, but a colleague asks you to split the tearsheet by realized-volatility regime -- say, terciles of trailing 20-day market vol -- before presenting it to allocators. Why would they ask for that, and what's a scenario where it changes the story?`,
    thinking: `A single blended Sharpe can hide that a strategy's edge is concentrated in one regime and roughly flat or negative in others -- a mean-reversion strategy showing 1.4 overall might actually be running near 2.5 in calm, low-vol markets and near zero or negative in stressed, high-vol markets, which is exactly backwards from what an allocator is paying for, since they most need diversifying, uncorrelated performance during the stress regime, and that's precisely when a mean-reversion strategy's assumptions (stable microstructure, no regime-driven correlation breakdown) are most likely to fail. There's a subtler failure mode too: if the strategy's own position sizing doesn't delever in high-vol regimes, the same DOLLAR Sharpe in the high-vol tercile represents far more realized risk taken to earn it, so a proper regime split should compare risk-adjusted performance per bucket, not just raw returns. The real question for an allocator isn't "is the average good," it's "does this actually diversify when I need it to."`,
    answer: `A blended Sharpe can hide that the edge is concentrated in one vol regime -- a mean-reversion strategy showing 1.4 overall might be running near 2.5 in calm markets and near zero or negative in stressed ones, which is exactly backwards from what an allocator wants, since they're paying for diversification precisely during stress. Splitting by trailing-vol tercile and comparing risk-adjusted, not just raw, performance within each bucket surfaces that concentration before an allocator finds out the hard way during the next vol spike.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.bdate_range("2021-01-01", periods=1000)
mkt_returns = pd.Series(rng.normal(0.0003, 0.01, len(dates)), index=dates)
mkt_vol = mkt_returns.rolling(20).std() * np.sqrt(252)

# strategy edge decays as vol rises -- exactly the pattern a blended Sharpe hides
strat_returns = pd.Series(
    np.where(mkt_vol < mkt_vol.median(), 0.0015, 0.0001), index=dates
) + rng.normal(0, 0.008, len(dates))
strat_returns = pd.Series(strat_returns, index=dates)

def sharpe(r: pd.Series) -> float:
    return r.mean() / r.std() * np.sqrt(252)

print("full-sample Sharpe:", sharpe(strat_returns.dropna()))

# bucket by trailing MARKET vol tercile, not the strategy's own vol (see trap)
vol_tercile = pd.qcut(mkt_vol.dropna(), 3, labels=["low", "mid", "high"])
for label in ["low", "mid", "high"]:
    bucket_dates = vol_tercile[vol_tercile == label].index
    print(label, "vol Sharpe:", sharpe(strat_returns.loc[bucket_dates]))`,
    trap: `Labeling regimes using the STRATEGY's own realized vol rather than an independent market-vol signal, which is circular -- a strategy that mechanically delevers in stress will always look fine "by its own regime" even if it's badly diversifying against the market at exactly the moments the market itself is stressed.`,
    followUp: `The high-vol tercile turns out to contain too few independent periods, since vol regimes cluster in time rather than scattering randomly across the sample. How does that change how much you trust the high-vol bucket's Sharpe specifically?`,
  },
  {
    id: "qr-analytics-20260829-marginal-sharpe",
    module: "analytics",
    title: "The marginal Sharpe contribution of adding a new strategy to an existing book",
    difficulty: "hard",
    question: `A candidate strategy has a standalone Sharpe of 0.6 -- mediocre on its own. It has -0.3 correlation with your existing book, which runs at Sharpe 1.5. Is a standalone Sharpe of 0.6 a reason to reject it, and how would you actually evaluate whether it belongs in the book?`,
    thinking: `Standalone Sharpe answers the wrong question the moment you're evaluating an ADDITION to an existing portfolio rather than a strategy in isolation -- what matters is the combined book's Sharpe, and negative correlation is exactly the ingredient that lets a mediocre standalone Sharpe still improve the combination, because diversification benefit scales with how uncorrelated (or anti-correlated) the new piece is, not with how good it looks alone. The combined Sharpe of two assets weighted by w and (1-w) is a function of both individual Sharpes AND their correlation, and it's entirely possible, especially at negative correlation, for a 0.6-Sharpe strategy combined at the right weight with a 1.5-Sharpe book to produce something meaningfully above 1.5 -- so the standalone number alone should never be the accept/reject gate for a diversifier.`,
    answer: `No -- standalone Sharpe is the wrong metric for something being evaluated as an ADDITION to an existing book, because negative correlation is precisely what lets a mediocre standalone Sharpe still raise the combined Sharpe. Compute the combined book's Sharpe at the optimal blend weight using both Sharpes and the correlation between them, rather than gating on the new strategy's number in isolation -- at -0.3 correlation a 0.6-Sharpe diversifier can meaningfully improve on a 1.5-Sharpe book even though it looks weak by itself.`,
    python: `import numpy as np

sharpe_book, sharpe_new = 1.5, 0.6
corr = -0.3

# combined Sharpe at the variance-minimizing optimal blend weight, from the
# standard two-asset formula: SR_combined^2 = (SR1^2 + SR2^2 - 2*rho*SR1*SR2) / (1 - rho^2)
combined_sharpe_squared = (
    sharpe_book**2 + sharpe_new**2 - 2 * corr * sharpe_book * sharpe_new
) / (1 - corr**2)
combined_sharpe = np.sqrt(combined_sharpe_squared)

print("standalone new-strategy Sharpe:", sharpe_new)
print("existing book Sharpe:", sharpe_book)
print("optimally blended combined Sharpe:", round(combined_sharpe, 3))
# meaningfully above 1.5 despite the new strategy looking mediocre alone --
# the negative correlation is doing the work`,
    trap: `Rejecting the candidate strategy purely because its standalone Sharpe (0.6) is lower than the book's current Sharpe (1.5). That comparison only makes sense for a REPLACEMENT decision, not an ADDITION -- for an addition, a lower-Sharpe but negatively-correlated strategy can be worth substantially more to the book than a higher-Sharpe strategy that's highly correlated with what's already there.`,
    followUp: `The -0.3 correlation was estimated over the same 2-year backtest window as both Sharpes. What's the risk in trusting that correlation estimate going forward, and how would you stress-test whether the diversification benefit survives a regime where correlations across strategies tend to spike?`,
  },
  {
    id: "qr-analytics-20260830-asymmetric-beta",
    module: "analytics",
    title: "Asymmetric beta: does your book have more downside than upside market exposure?",
    difficulty: "warmup",
    question: `Your long-short book reports a full-sample beta to the market of 0.05 -- essentially neutral. A risk committee member asks you to compute beta separately on days the market was up versus days it was down. Why would that number differ from the full-sample 0.05, and what would a big gap tell you?`,
    thinking: `A single full-sample beta is one linear coefficient fit across ALL days, so it's really an average slope that can mask a book behaving very differently depending on market direction -- a full-sample beta near zero is consistent with the book having, say, beta 0.4 on down days and beta -0.3 on up days that happen to average out to roughly zero over the whole sample, which is a completely different risk profile than a genuinely flat 0.05 on every day. This asymmetry shows up naturally in strategies with convexity: a book that's effectively short volatility or carries crash-sensitive shorts often has HIGHER beta specifically on the days the market falls -- exactly when investors care about the correlation most -- while looking market-neutral or even slightly negatively correlated on calm up days. Splitting the sample into up-market and down-market days and running two separate regressions surfaces this directly, and a material gap between the two betas is a real finding a single full-sample number is structurally incapable of showing, regardless of how much data you have.`,
    answer: `A single full-sample beta is one average slope across every day, so a book can show beta near zero overall while actually carrying meaningfully different exposure on up versus down days -- for instance beta 0.4 on down days averaging against beta -0.3 on up days. Split the days by market direction (or add a down-day interaction term to the regression) and run separate betas; a material gap, especially higher beta specifically on down days, reveals hidden crash correlation that a single full-sample number structurally cannot show, and it is exactly the exposure a risk committee cares most about.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 1000
mkt_ret = rng.normal(0.0004, 0.011, n)

# construct a book with asymmetric exposure: higher beta on DOWN days
down = mkt_ret < 0
book_ret = np.where(down, 0.4 * mkt_ret, -0.3 * mkt_ret) + rng.normal(scale=0.006, size=n)

df = pd.DataFrame({"mkt": mkt_ret, "book": book_ret, "down": down})

# full-sample beta: one slope averaged across all days
full_beta = np.cov(df["book"], df["mkt"])[0, 1] / np.var(df["mkt"])

# split betas: separate regressions on up-days and down-days
up = df.loc[~df["down"]]
dn = df.loc[df["down"]]
up_beta = np.cov(up["book"], up["mkt"])[0, 1] / np.var(up["mkt"])
down_beta = np.cov(dn["book"], dn["mkt"])[0, 1] / np.var(dn["mkt"])

print("full-sample beta:", round(full_beta, 3))
print("up-day beta:", round(up_beta, 3), " down-day beta:", round(down_beta, 3))
# full-sample looks nearly flat, but the split reveals real asymmetry --
# exactly the crash-correlation a risk committee cares about most`,
    trap: `Reporting only the full-sample beta on a tearsheet and treating "near zero" as evidence of genuine market neutrality through all conditions. A book can be structurally asymmetric -- flat or negatively correlated in calm markets, meaningfully positively correlated exactly when the market sells off -- and the single-number full-sample beta is mathematically incapable of distinguishing that from true, condition-independent neutrality.`,
    followUp: `You find the down-day beta is meaningfully higher than the up-day beta. Is that necessarily a problem to hedge away, or could it be a legitimate, priced feature of the strategy's economics? (Not necessarily a problem -- if the strategy is compensated for bearing that crash risk, hedging it away could remove the source of the strategy's edge along with the risk; the question is whether the committee is being paid enough for that exposure, not whether the exposure exists.)`,
  },
  {
    id: "qr-analytics-20260831-autocorr-adjusted-vol-annualization",
    module: "analytics",
    title: "Annualizing volatility with the autocorrelation-adjusted scaling factor, not just sqrt(252)",
    difficulty: "core",
    question: `You annualize daily volatility as daily_std * sqrt(252), the standard formula. Your strategy's daily returns show meaningful positive autocorrelation -- today's return predicts tomorrow's, common when marks are stale or a signal decays slowly. Is sqrt(252) still the right scaling factor?`,
    thinking: `sqrt(252) comes from Var(sum of T i.i.d. returns) = T * var(one day), so std scales with sqrt(T). With autocorrelation, the variance of the sum also picks up cross terms: Var(sum) = T*var(1) + 2 * sum over lags k of (T-k)*cov(k). Positive autocorrelation means positive covariance terms get added in, so the TRUE annualized variance is larger than the naive T*var(1) implies -- sqrt(252) understates true annualized vol whenever autocorrelation is positive, and overstates it when autocorrelation is negative (as from bid-ask bounce). This is the same underlying mechanism as autocorrelation inflating a naive Sharpe ratio, just isolated to the volatility annualization step specifically. The honest fix is a Newey-West-style long-run variance estimate: sum the sample variance plus a weighted sum of autocovariances across several lags before annualizing, rather than assuming independence.`,
    answer: `sqrt(252) assumes i.i.d. daily returns, so it only sums variances. With positive autocorrelation, the variance of the annual sum also picks up positive covariance cross-terms across lags, making true annualized vol HIGHER than sqrt(252) times daily std suggests -- the naive formula understates risk. The fix is a Newey-West-style long-run variance estimate that adds the weighted autocovariance terms across lags before annualizing, not just scaling by the square root of the day count.`,
    python: `import numpy as np

rng = np.random.default_rng(2)
n = 1000

# build daily returns with genuine positive autocorrelation (AR(1))
eps = rng.normal(0, 0.01, n)
rets = np.zeros(n)
phi = 0.15   # positive autocorrelation coefficient
for t in range(1, n):
    rets[t] = phi * rets[t - 1] + eps[t]

daily_std = rets.std(ddof=1)
naive_annual_vol = daily_std * np.sqrt(252)

# Newey-West-style long-run variance: add weighted autocovariance terms
# across lags instead of assuming independence
max_lag = 10
demeaned = rets - rets.mean()
long_run_var = np.var(rets, ddof=1)
for lag in range(1, max_lag + 1):
    weight = 1 - lag / (max_lag + 1)              # Bartlett kernel taper
    autocov = np.dot(demeaned[lag:], demeaned[:-lag]) / len(rets)
    long_run_var += 2 * weight * autocov
adjusted_annual_vol = np.sqrt(long_run_var * 252)

print("naive sqrt(252) annualized vol:", round(naive_annual_vol, 4))
print("autocorrelation-adjusted annualized vol:", round(adjusted_annual_vol, 4))
# adjusted is higher here -- positive autocorrelation means the naive
# formula understates true annualized risk`,
    trap: `Seeing autocorrelation only through the Sharpe ratio's numerator-and-denominator lens and forgetting it also biases the volatility annualization on its own. A risk report can understate annualized vol from this mechanism alone, before any Sharpe discussion even comes up.`,
  },
  {
    id: "qr-analytics-20260901-cornish-fisher-var",
    module: "analytics",
    title: "Cornish-Fisher VaR: adjusting for skew and kurtosis instead of assuming normality",
    difficulty: "warmup",
    question: `Your parametric VaR calculation assumes returns are normally distributed, but your strategy's returns are visibly left-skewed with fat tails. What's a quick fix that doesn't require switching to full historical simulation?`,
    thinking: `Parametric (variance-covariance) VaR takes the mean, the standard deviation, and a normal-distribution z-score for the target confidence level, and combines them into a VaR number -- it works fine when returns are actually close to normal, but a strategy with negative skew (occasional large losses, more frequent small gains) and excess kurtosis (fatter tails than normal) will have its true tail risk understated by the plain normal formula, since the normal distribution doesn't know about either. The Cornish-Fisher expansion is a lightweight patch: instead of using the raw normal z-score, it adjusts that z-score using the sample skewness and excess kurtosis, via a polynomial correction, to produce a modified quantile that better reflects a skewed, fat-tailed distribution -- pushing the effective quantile further into the tail when skew is negative and kurtosis is high. It's not a full re-derivation of the distribution the way historical simulation or a fitted skew-t distribution would be; it is a fast, closed-form nudge that captures the FIRST-ORDER effect of skew and kurtosis on the tail quantile, which is usually enough to meaningfully improve on the naive normal VaR without switching methodologies entirely.`,
    answer: `Use the Cornish-Fisher expansion: instead of the raw normal z-score for your confidence level, adjust it with a polynomial correction based on the sample skewness and excess kurtosis, producing a modified quantile that shifts further into the tail when returns are negatively skewed and fat-tailed. It's a fast, closed-form correction that captures the first-order effect of non-normality on the VaR quantile, without needing to switch to full historical simulation or fit a different distribution.`,
    python: `import numpy as np
import pandas as pd
from scipy.stats import norm

rng = np.random.default_rng(0)
# simulate left-skewed, fat-tailed daily returns: mostly small gains, occasional large losses
returns = pd.Series(np.concatenate([
    rng.normal(0.0008, 0.008, 950),
    rng.normal(-0.04, 0.02, 50),   # occasional large-loss days
]))

mean, std = returns.mean(), returns.std()
skew = returns.skew()
kurt = returns.kurt()   # pandas reports EXCESS kurtosis (normal = 0)

confidence = 0.99
z = norm.ppf(1 - confidence)   # raw normal quantile, e.g. about -2.33 at 99%

# Cornish-Fisher polynomial correction to the z-score
z_cf = (
    z
    + (z ** 2 - 1) * skew / 6
    + (z ** 3 - 3 * z) * kurt / 24
    - (2 * z ** 3 - 5 * z) * skew ** 2 / 36
)

var_normal = -(mean + z * std)
var_cornish_fisher = -(mean + z_cf * std)

print("skew:", round(skew, 2), "excess kurtosis:", round(kurt, 2))
print("normal VaR (99%):", round(var_normal, 4))
print("Cornish-Fisher VaR (99%):", round(var_cornish_fisher, 4))   # larger -- captures fatter left tail`,
    trap: `Trusting the Cornish-Fisher adjustment when skew or kurtosis is extreme. The polynomial correction is a first-order approximation and can actually become non-monotonic (produce a nonsensical quantile ordering) for very large skew/kurtosis values -- past a certain point it's more honest to switch to historical simulation or a fitted skew-t distribution than to keep trusting the polynomial patch.`,
  },
  {
    id: "qr-analytics-20260902-alpha-decay-curve",
    module: "analytics",
    title: "Measuring alpha decay: does a signal survive going from daily to weekly rebalancing",
    difficulty: "hard",
    question: `Your signal has an IC of 0.04 at a 1-day holding period. How do you measure how much of that edge survives if you can only rebalance weekly instead of daily, and why does this matter for choosing a trading frequency?`,
    thinking: `Trace the signal's information coefficient (rank correlation with forward returns) as a function of the FORWARD RETURN HORIZON, holding the signal snapshot fixed -- IC at h=1 day, h=5 days, h=10 days, and so on, using the same cross-section of signal values each time and only growing the return window being predicted. A fast-decaying signal shows IC cratering by h=5, meaning it needs to be captured on close to a daily cadence or the edge is gone before you can trade it; a slow-decaying one holds up out to h=20, meaning weekly rebalancing gives up little edge while saving meaningfully on transaction costs. The trap is confusing this with the signal's own AUTOCORRELATION (how similar today's value is to yesterday's) -- a persistent signal can still have fast-decaying predictive power, and a noisy, fast-changing signal can still predict returns well out into the future; they are genuinely different curves, and only the IC-vs-horizon curve should drive the rebalance-frequency decision.`,
    answer: `Compute the signal's IC (rank correlation with forward returns) at increasing holding horizons -- 1, 5, 10, 20 days -- using the SAME signal snapshot each time and only extending the forward return window, tracing out an IC-vs-horizon decay curve. A fast-decaying curve means the edge is gone within a few days and needs near-daily execution to capture; a slow-decaying one can be traded less frequently, trading a little edge for meaningfully lower costs. Don't confuse this with the signal's own day-to-day autocorrelation, which is a different, unrelated curve.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
dates = pd.date_range("2026-01-01", periods=120, freq="B")
tickers = ["T" + str(i) for i in range(30)]

signal = pd.DataFrame(rng.normal(size=(120, 30)), index=dates, columns=tickers)
# returns are partially driven by yesterday's signal, plus noise -- a stand-in
# for a real dataset where the true decay shape is unknown ahead of time
noise = rng.normal(scale=1.0, size=(120, 30))
daily_ret = pd.DataFrame(
    0.02 * signal.shift(1).fillna(0).to_numpy() + noise, index=dates, columns=tickers
)

def ic_at_horizon(signal: pd.DataFrame, daily_ret: pd.DataFrame, h: int) -> float:
    # forward h-day return from each date, using the SAME signal snapshot each
    # time -- only the return window grows, isolating how fast edge decays
    fwd_ret = daily_ret.rolling(h).sum().shift(-h)
    ics = []
    for date in signal.index:
        s, r = signal.loc[date], fwd_ret.loc[date]
        valid = s.notna() & r.notna()
        if valid.sum() > 5:
            ics.append(s[valid].corr(r[valid], method="spearman"))
    return float(np.nanmean(ics))

for h in [1, 5, 10, 20]:
    print("horizon", h, "days -> IC:", round(ic_at_horizon(signal, daily_ret, h), 4))`,
    trap: `Measuring the signal's own autocorrelation (today's value vs yesterday's) and reporting that as "alpha decay." A signal can be highly persistent from day to day while its correlation with forward returns collapses within days, or the reverse -- persistence and predictive decay are different curves, and only the IC-vs-horizon curve should drive a rebalance-frequency decision.`,
    followUp: `How would the decay curve likely differ in shape between a slow macro-style value signal and a fast microstructure order-flow signal? (A macro/value signal typically decays slowly, since its underlying driver -- a valuation gap -- resolves over months, so weekly or even monthly rebalancing captures most of the edge; a microstructure signal decays within minutes to hours, since it reflects a transient supply/demand imbalance the whole market is racing to arbitrage away, so it only pays off near the top of the decay curve close to h=0.)`,
  },
  {
    id: "qr-analytics-20260903-carino-linking",
    module: "analytics",
    title: "Linking single-period Brinson attribution across many periods without residual error",
    difficulty: "core",
    question: `You've computed monthly Brinson attribution (allocation and selection effects) for a portfolio over a full year, and want to report cumulative annual allocation and selection effects. Just summing the twelve monthly allocation effects together doesn't equal the true multi-period allocation effect implied by the cumulative return difference. Why not, and what's the standard fix?`,
    thinking: `Think about why simple addition breaks here. Single-period attribution effects are each computed against that period's own base, but returns compound geometrically across periods, not additively -- so the true cumulative excess return (compounded portfolio return minus compounded benchmark return) is not simply the sum of each period's excess return, and by extension the sum of each period's allocation/selection effects doesn't reconcile to it either, leaving an unexplained "compounding" residual. The standard fix is Cariño smoothing (also called GRAP linking): each period's attribution effects get scaled by a period-specific logarithmic coefficient derived from that period's and the full year's compounded returns, before summing across periods. That makes the sum of adjusted effects reconcile exactly to the true cumulative excess return, distributing the compounding gap proportionally across periods rather than leaving it as an unexplained lump sum, or worse, silently mis-attributing it all to one arbitrary period.`,
    answer: `Attribution effects are each computed against that period's own base, but returns compound geometrically across periods while raw excess returns don't sum to the true compounded excess return -- so summing monthly effects directly leaves an unreconciled residual. The fix is Cariño (GRAP) linking: scale each period's effects by a logarithmic smoothing coefficient derived from that period's and the full year's compounded returns before summing, so the linked sum reconciles exactly to the true cumulative excess return, with the compounding gap distributed proportionally instead of left over.`,
    python: `import numpy as np
import pandas as pd

monthly = pd.DataFrame({
    "port_ret": [0.02, -0.01, 0.03, 0.01, -0.02, 0.015, 0.01, 0.02, -0.005, 0.01, 0.005, 0.02],
    "bench_ret": [0.015, -0.005, 0.02, 0.005, -0.015, 0.01, 0.012, 0.015, 0.0, 0.008, 0.003, 0.018],
    "allocation": [0.001, 0.0, 0.002, 0.0005, -0.001, 0.001, -0.0002, 0.001, -0.0005, 0.0003, 0.0002, 0.0007],
    "selection":  [0.0035, -0.005, 0.008, 0.0045, -0.0035, 0.0025, -0.0018, 0.0035, -0.0045, 0.0017, 0.0018, 0.0013],
})

port_cum = (1 + monthly["port_ret"]).prod() - 1
bench_cum = (1 + monthly["bench_ret"]).prod() - 1
true_cum_excess = port_cum - bench_cum

# Carino coefficient per period: relates a period's simple excess return to its
# log-return contribution, scaled against the FULL YEAR's compounded log returns --
# this is what makes the linked sum reconcile exactly to true_cum_excess
k_total = (np.log(1 + port_cum) - np.log(1 + bench_cum)) / (port_cum - bench_cum)
k_period = (np.log(1 + monthly["port_ret"]) - np.log(1 + monthly["bench_ret"])) / (
    monthly["port_ret"] - monthly["bench_ret"]
)
smoothing = k_period / k_total

linked_allocation = (monthly["allocation"] * smoothing).sum()
linked_selection = (monthly["selection"] * smoothing).sum()

naive_sum = monthly["allocation"].sum() + monthly["selection"].sum()
print("true cumulative excess return:     ", round(true_cum_excess, 5))
print("naive sum of monthly effects:      ", round(naive_sum, 5), "-- doesn't reconcile")
print("Carino-linked allocation+selection:", round(linked_allocation + linked_selection, 5))`,
    trap: `Reporting the naive sum of monthly effects as the annual attribution and treating the leftover gap to the true cumulative excess return as immaterial rounding. Over a volatile year the compounding residual can be large enough to flip which effect -- allocation or selection -- looks like the dominant driver of the year's performance, exactly the conclusion the report is supposed to get right.`,
  },
  {
    id: "qr-analytics-20260904-hit-rate-misleading",
    module: "analytics",
    title: "Hit rate as a misleading standalone performance metric",
    difficulty: "warmup",
    question: `A strategy has a 65% hit rate -- 65% of trades are profitable -- but a portfolio manager is skeptical it's actually a good strategy. Why might a high hit rate not translate to good risk-adjusted returns, and what else do you need to look at?`,
    thinking: `Hit rate alone says nothing about the size of wins versus losses -- a strategy can win 65% of the time and still lose money overall if the average loss on the losing 35% is large enough relative to the average win. This is exactly the classic "small consistent wins, occasional large loss" profile of strategies that sell tail risk or run mean-reversion into a trend -- a great hit rate right up until a large drawdown wipes out months of small gains. What actually matters is the payoff ratio (average win / average loss) combined with the hit rate: expectancy = hit_rate * avg_win - (1 - hit_rate) * avg_loss, and it's expectancy, not hit rate alone, that determines whether the strategy makes money.`,
    answer: `Hit rate says nothing about the size of wins versus losses -- a 65% hit rate strategy can still lose money if its average loss is large relative to its average win, exactly the profile of a strategy quietly picking up small gains ahead of a large tail loss. Look at expectancy (hit_rate * avg_win - (1-hit_rate) * avg_loss) and the payoff ratio together, not hit rate alone.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_trades = 1000
is_win = rng.random(n_trades) < 0.65   # 65% hit rate

# small consistent wins, rare large losses -- classic negative-skew profile
wins = rng.normal(50, 15, n_trades)
losses = rng.normal(400, 150, n_trades)   # losses are much bigger on average
pnl = np.where(is_win, wins, -np.abs(losses))

hit_rate = is_win.mean()
avg_win = pnl[pnl > 0].mean()
avg_loss = -pnl[pnl < 0].mean()
expectancy = hit_rate * avg_win - (1 - hit_rate) * avg_loss

print("hit rate:", round(hit_rate, 4))
print("avg win:", round(avg_win, 1), "avg loss:", round(avg_loss, 1))
print("expectancy per trade:", round(expectancy, 1))   # negative despite a 65% hit rate
print("total P&L:", round(pnl.sum(), 0))                 # confirms the strategy loses money`,
    trap: `Reporting hit rate on a tearsheet as if it were self-evidently good news without pairing it with the payoff ratio -- a reader who only sees "65% hit rate" will assume the strategy is strong, when the actual expectancy might be negative.`,
  },
  {
    id: "qr-analytics-20260905-implied-kelly-from-sharpe",
    module: "analytics",
    title: "Implied full-Kelly leverage from a backtested Sharpe ratio, and why it's an upper bound",
    difficulty: "core",
    question: `A strategy backtests to an annualized Sharpe of 1.5. Someone on the desk says "that means full Kelly sizing would put on about 1.5x leverage." Where does that number come from, and why should you treat it as an optimistic ceiling rather than a sizing recommendation?`,
    thinking: `For a strategy with roughly normal returns, the Kelly-optimal leverage that maximizes long-run geometric growth is approximately f* = mu / sigma^2, where mu and sigma are the strategy's own mean and standard deviation of returns (in the same units, e.g. both annualized). Since Sharpe = mu / sigma, that means f* = Sharpe / sigma -- for a strategy with a Sharpe of 1.5 and say 15% annualized vol, f* = 1.5 / 0.15 = 10x, and note it's not simply "leverage equals Sharpe" the way the desk comment implies unless sigma happens to be exactly 1 in whatever units you're using; the Sharpe alone doesn't pin down f* without also knowing the vol level. More importantly, this f* is calculated using backtested mu and sigma as if they were the true parameters, but mu is by far the noisiest thing to estimate in finance -- the backtest's Sharpe itself has a wide standard error, so plugging the point estimate into the Kelly formula and sizing to it compounds estimation error directly into leverage, and any overestimate of true mu gets doubled up in the sizing decision. This is exactly why practitioners run fractional Kelly (typically 1/4 to 1/2 of full Kelly) -- it's a deliberate haircut against parameter uncertainty, not just risk aversion.`,
    answer: `Full-Kelly leverage is approximately f* = mu / sigma^2 = Sharpe / sigma, not simply equal to the Sharpe ratio itself -- you need the vol level too. The bigger issue is that mu is estimated with a lot of noise, so plugging a backtested Sharpe straight into the Kelly formula sizes leverage off a point estimate with a wide confidence interval; that's exactly why practitioners run fractional Kelly (often 1/4 to 1/2 of full) as a deliberate haircut against overestimating true edge, not just as a risk-aversion choice.`,
    python: `import numpy as np

def full_kelly_leverage(mu_annual: float, sigma_annual: float) -> float:
    # f* = mu / sigma^2 for a normal-returns approximation --
    # equivalently Sharpe / sigma, so vol level matters, not just Sharpe alone
    return mu_annual / sigma_annual ** 2

sharpe = 1.5
sigma_annual = 0.15
mu_annual = sharpe * sigma_annual   # back out mu from the reported Sharpe and vol

f_star = full_kelly_leverage(mu_annual, sigma_annual)
print(f"full Kelly leverage: {f_star:.1f}x")   # 10.0x, not 1.5x

# now show how much f* moves if the TRUE mu is off by a plausible amount --
# a backtested Sharpe's standard error routinely spans +/- 0.3-0.5 over a few years
for mu_error_frac in [-0.3, 0.0, 0.3]:
    adjusted_mu = mu_annual * (1 + mu_error_frac)
    adjusted_f = full_kelly_leverage(adjusted_mu, sigma_annual)
    print(f"mu off by {mu_error_frac:+.0%}: full Kelly = {adjusted_f:.1f}x")
# a 30% overestimate of true mu inflates recommended leverage by 30% one-for-one --
# fractional Kelly exists specifically to blunt this sensitivity`,
    trap: `Equating "Sharpe of 1.5" with "1.5x leverage" directly, skipping the division by sigma entirely -- the Kelly formula's leverage output is highly sensitive to the vol level, and two strategies with the same Sharpe but very different volatility (a slow macro strategy vs a fast intraday one) get very different Kelly-optimal leverage.`,
    followUp: `Why does fractional Kelly reduce risk of ruin so much more than proportionally to the leverage cut? (Geometric growth rate as a function of leverage is a downward-parabola-like curve that's very flat near the true optimum but falls off steeply past it, so a modest leverage cut below the (uncertain, possibly overestimated) f* trades away very little expected growth while removing most of the tail risk of having overshot the true optimum.)`,
  },
  {
    id: "qr-analytics-20260906-implementation-shortfall-decomposition",
    module: "analytics",
    title: "Implementation shortfall: decomposing paper alpha vs realized net return",
    difficulty: "core",
    question: `Your signal's paper backtest (trading at that day's close with no cost) shows a 12% annual return. The live book, trading the same signal, realizes 7%. The PM wants the gap explained, not just accepted. How do you decompose that 5% into distinct, actionable pieces rather than lumping it all into "costs"?`,
    thinking: `Resist reporting one number for "the gap" -- implementation shortfall is specifically about separating it into pieces that point at different fixes. Anchor everything to the decision price, the price at the moment the signal fired, since that's the return the signal itself is entitled to credit for. Delay cost is the price drift between the decision moment and when the order actually starts executing -- a slow order-routing pipeline bleeds this before any trading even happens. Market impact is the cost of the execution itself moving the price against you while filling, growing with how aggressively you trade relative to available liquidity. Opportunity cost is the return given up on any portion of the order that never got filled at all -- not a cost paid but a return foregone by not being in the position. Delay plus impact plus opportunity cost should reconstruct the paper-to-realized gap; whichever term dominates points at a different owner for the fix -- delay points at infrastructure, impact points at execution algorithm and sizing, opportunity cost points at limit-order aggressiveness or participation caps that are too conservative.`,
    answer: `Decompose using the decision price as the anchor: delay cost (price drift between signal firing and execution start -- an infrastructure problem), market impact (execution moving price against you while filling -- a sizing/algo problem), and opportunity cost (return foregone on the unfilled portion of the order -- a limit-aggressiveness problem). Delay plus impact plus opportunity cost should reconstruct the paper-to-realized gap; whichever term dominates tells the PM which team owns the fix, rather than one undifferentiated "cost" number that points at nothing actionable.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "decision_price": [190.00, 410.00, 165.00],    # price when the signal fired
    "exec_start_price": [190.15, 409.80, 165.20],  # price when the order actually began working
    "avg_fill_price": [190.40, 409.70, 165.55],    # volume-weighted average price actually achieved
    "target_shares": [10_000, 8_000, 12_000],
    "filled_shares": [10_000, 8_000, 9_000],       # GOOG order was only partially filled
    "close_price": [190.60, 409.50, 165.80],       # end-of-day price, for the unfilled remainder
    "side": [1, -1, 1],   # +1 buy, -1 sell -- sign convention for "against you"
})

t = trades
# delay cost: price drift from decision to the start of execution, signed so a
# move AGAINST the trade direction is a positive (bad) cost
t["delay_cost"] = t["side"] * (t["exec_start_price"] - t["decision_price"]) * t["filled_shares"]

# market impact: price drift DURING execution, separate from the delay leg
t["impact_cost"] = t["side"] * (t["avg_fill_price"] - t["exec_start_price"]) * t["filled_shares"]

# opportunity cost: unfilled shares priced at end-of-day vs decision price --
# a foregone RETURN, not an execution cost, since that position was never taken
unfilled = t["target_shares"] - t["filled_shares"]
t["opportunity_cost"] = t["side"] * (t["close_price"] - t["decision_price"]) * unfilled

print(t[["ticker", "delay_cost", "impact_cost", "opportunity_cost"]])
print("total shortfall:", round((t["delay_cost"] + t["impact_cost"] + t["opportunity_cost"]).sum(), 0))`,
    trap: `Reporting a single blended "slippage" number (avg fill price vs decision price) without separating delay, impact, and opportunity cost. A book dominated by opportunity cost (orders not getting filled) needs a completely different fix -- more aggressive limits, wider participation caps -- than one dominated by market impact, which needs smaller clips or a slower execution schedule; one blended number can't tell the PM which lever to pull.`,
  },
  {
    id: "qr-analytics-20260907-rolling-factor-correlation-crowding",
    module: "analytics",
    title: "Rolling correlation to a common factor: catching a market-neutral book quietly picking up exposure",
    difficulty: "hard",
    question: `A market-neutral book is constructed to be beta-neutral at construction time (net beta ~0 on rebalance day), but over the following weeks between rebalances, the PM suspects it's drifting into a de facto momentum or value bet without anyone changing the intended factor tilts. How would you use a rolling correlation to actually catch this happening, rather than just re-checking beta on rebalance days?`,
    thinking: `Point-in-time neutrality checked only at rebalance doesn't say anything about what happens between rebalances -- individual position weights drift with price moves even with no new trades, and if the drift happens to correlate with how a common factor is behaving, the book can develop real, unintended factor exposure that a snapshot check on the NEXT rebalance date would only catch after the fact, once it's already been running that way for weeks. A rolling correlation between the book's daily P&L series and a candidate factor's daily returns, computed over a trailing window (e.g. 60 days) and updated daily rather than only on rebalance days, turns this into a continuously monitored diagnostic instead of a periodic snapshot. A rolling correlation that drifts away from roughly zero and stays there, rather than a single noisy day, is the actual signal worth acting on -- distinguishing a real emerging exposure from one noisy day's coincidental correlation is exactly why it needs to be a rolling window and a persistence check, not a single correlation computed once.`,
    answer: `Compute a trailing rolling correlation (e.g. 60-day window) between the book's daily P&L and each candidate factor's daily returns, updated every day rather than checked only at rebalance -- point-in-time beta-neutrality at construction says nothing about drift accumulating between rebalances. A rolling correlation that moves away from roughly zero and stays there over multiple weeks, rather than one noisy day, is the actionable signal that unintended factor exposure has crept in and needs an off-cycle rebalance or hedge, not just a note for the next scheduled rebalance.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 120
factor_ret = pd.Series(rng.normal(0, 0.01, n))

# simulate a book that STARTS neutral but gradually picks up momentum-factor
# exposure over time as position weights drift between rebalances
true_exposure = np.linspace(0.0, 0.4, n)   # 0 exposure early, drifting to 0.4 by the end
book_pnl = pd.Series(true_exposure * factor_ret.values + rng.normal(0, 0.008, n))

window = 60
rolling_corr = book_pnl.rolling(window).corr(factor_ret)

print(rolling_corr.dropna().tail(10))
# correlation near 0 early in the series, drifting meaningfully positive
# and STAYING there by the end -- the persistence is what makes it actionable

# a simple persistence flag: correlation exceeds a threshold for most of
# the last N observations, not just a single noisy day
threshold, persistence_days = 0.25, 15
recent = rolling_corr.dropna().tail(persistence_days)
flag = (recent.abs() > threshold).mean() > 0.7   # >70% of recent days over threshold
print("persistent factor drift flagged:", flag)`,
    trap: `Checking factor exposure only at each scheduled rebalance and treating a clean reading there as proof the book stayed neutral the whole period in between. The whole point of the drift is that it accumulates between rebalance checks -- a snapshot metric structurally cannot see it until the next scheduled check, by which point it may have been running for weeks.`,
    followUp: `How would you distinguish genuine factor drift from a temporary correlation spike caused by one or two large, idiosyncratic P&L days coinciding by chance with a factor move? (Require the elevated correlation to persist across a meaningful fraction of the trailing window, as the persistence check above does, rather than reacting to the rolling correlation crossing a threshold on any single day -- a real drift shows up as a sustained shift in the rolling series, not an isolated spike.)`,
  },
  {
    id: "qr-analytics-20260908-annualization-factor-mismatch",
    module: "analytics",
    title: "Annualizing with the wrong sqrt(N): mismatched observation frequency",
    difficulty: "warmup",
    question: `Your strategy trades a weekly-rebalanced signal, so you have weekly returns, but the number of weekly observations per calendar year varies and occasionally you're missing a week due to a data gap. A teammate annualizes Sharpe with a hardcoded multiply by the square root of 52. When is that wrong, and what should you use instead?`,
    thinking: `The square-root-of-52 constant embeds an assumption -- exactly 52 independent observations occur per year -- that is only ever approximately true, similar to the daily square-root-of-252 convention, but weekly data has a sharper version of the same problem: a strategy with occasional missing weeks (a data gap, a holiday-shortened week silently dropped by an upstream join) has FEWER real observations feeding the Sharpe estimate than the annualization constant assumes, so the reported annualized number scales a mean-over-n calculation by a fixed external constant that has drifted away from the actual n implicitly used. The correct approach ties the annualization factor to the ACTUAL average number of observations per year in the specific sample being reported, computed directly from the data's own date index, rather than a textbook value -- so a report built from a sample with several dropped weeks doesn't quietly overstate the annualized Sharpe relative to what the true weekly cadence would give.`,
    answer: `The square root of 52 assumes exactly 52 real, evenly-spaced weekly observations feed your Sharpe estimate every year, which silently breaks when the sample has occasional missing weeks -- the reported Sharpe is scaled by a constant that no longer matches the actual observation cadence in your sample. Compute the real annualization factor directly from the data: count actual return observations, divide by the number of years the sample spans, and use the square root of that empirical rate instead of a textbook constant.`,
    python: `import pandas as pd
import numpy as np

# weekly returns with a couple of gaps (holiday weeks silently dropped upstream)
dates = pd.date_range("2024-01-05", "2025-12-26", freq="W-FRI")
rets = pd.Series(np.random.default_rng(0).normal(0.001, 0.02, len(dates)), index=dates)
rets = rets.drop(rets.sample(6, random_state=0).index)   # simulate 6 missing weeks

sr_weekly = rets.mean() / rets.std(ddof=1)

# WRONG: hardcoded constant assumes a cadence the sample doesn't actually have
sr_ann_hardcoded = sr_weekly * np.sqrt(52)

# RIGHT: derive the annualization factor from the sample's OWN observation rate
years_spanned = (rets.index[-1] - rets.index[0]).days / 365.25
obs_per_year = len(rets) / years_spanned
sr_ann_empirical = sr_weekly * np.sqrt(obs_per_year)

print("obs/year actually in sample:", round(obs_per_year, 1))
print(round(sr_ann_hardcoded, 3), round(sr_ann_empirical, 3))`,
    trap: `Assuming this correction only matters when gaps are large. Even a handful of missing weeks per year (a common, easy-to-miss upstream data issue) creates a persistent few-percent bias in every annualized statistic derived from the series -- small individually, but it compounds across every report that reuses the same hardcoded constant on a series that keeps accumulating small gaps over time.`,
    followUp: `If the missing weeks are not random but cluster around known market-holiday weeks (which tend to be lower-volatility), does dropping them bias the Sharpe estimate itself, separately from the annualization-constant issue?`,
  },
  {
    id: "qr-analytics-20260909-cvar-expected-shortfall",
    module: "analytics",
    title: "Expected Shortfall (CVaR) vs VaR: why risk managers prefer the tail average",
    difficulty: "core",
    question: `Your risk report shows 95% VaR of -2.3% for the book's daily return. A risk manager asks for the 95% Expected Shortfall too, and says VaR alone isn't a reliable risk measure to base limits on. What's the difference, and why is VaR the weaker measure?`,
    thinking: `VaR at the 95% level just asks "what's the 5th percentile of the return distribution" -- it's a single quantile, and it says NOTHING about how bad things get once you're past that threshold. Two distributions can have the identical -2.3% VaR while one has a tail that stops right there and the other has a fat tail that occasionally craters to -15% -- VaR can't tell them apart, but they represent very different actual risk. Expected Shortfall (CVaR) fixes this by averaging over the entire tail beyond the VaR threshold instead of just reporting the cutoff -- it directly answers "given that we're in the bad 5% of days, how bad on average is it," which is the number that actually matters for capital adequacy. There's also a mathematical reason risk managers prefer it: VaR fails to be SUBADDITIVE in general (diversifying two positions can, in pathological cases, make combined VaR HIGHER than the sum of individual VaRs, nonsensical for a measure meant to reward diversification), whereas Expected Shortfall is a coherent risk measure and always subadditive.`,
    answer: `VaR is a single quantile -- it tells you the cutoff below which returns fall X% of the time, but nothing about how severe those tail losses actually are once you're past it. Expected Shortfall averages the losses IN the tail beyond that cutoff, so it captures tail severity and distinguishes a distribution that stops at the VaR threshold from one with a much fatter tail beyond it. VaR can also fail to be subadditive (diversification can pathologically increase it), while Expected Shortfall is a coherent risk measure that always rewards diversification -- which is why regulators and risk managers increasingly use ES/CVaR as the primary tail-risk limit.`,
    python: `import numpy as np
import pandas as pd

np.random.seed(1)
returns = pd.Series(np.random.standard_t(df=3, size=5000) * 0.01)   # fat-tailed

confidence = 0.95
var_95 = returns.quantile(1 - confidence)   # the 5th percentile, a single cutoff

# Expected Shortfall: average of everything WORSE than the VaR cutoff,
# not just the cutoff itself -- captures how bad the tail actually is
tail_losses = returns[returns <= var_95]
es_95 = tail_losses.mean()

print(f"95% VaR:  {var_95:.4f}")
print(f"95% ES:   {es_95:.4f}")   # noticeably worse than VaR under fat tails
print(f"tail obs used for ES: {len(tail_losses)}")`,
    trap: `Treating VaR as a complete risk summary because it's the more commonly quoted headline number. A VaR limit alone can be satisfied by a portfolio whose tail, just past the cutoff, is catastrophically fat -- VaR gives no signal about that until you specifically compute the tail average (ES) or look at higher moments.`,
    followUp: `How would you compute a PARAMETRIC (not just historical/empirical) Expected Shortfall assuming returns are Student-t distributed, and why might that matter for a book with limited historical data?`,
  },
  {
    id: "qr-analytics-20260910-sterling-burke-ratio",
    module: "analytics",
    title: "Sterling and Burke ratios: smoothing out Calmar's single-worst-drawdown problem",
    difficulty: "core",
    question: `You have already flagged that Calmar's max-drawdown denominator is a single extreme statistic that grows with track length. A colleague suggests the Sterling ratio or Burke ratio instead. What do they change about the denominator, and what new problem does averaging multiple drawdowns introduce?`,
    thinking: `Start from what made Calmar fragile: its denominator is the single worst peak-to-trough loss in the sample, an extreme-value statistic whose expectation keeps deepening the longer you observe, so one unlucky historical episode dominates the whole ratio forever after. Sterling and Burke both respond by averaging over SEVERAL of the worst drawdowns instead of using only the single deepest one -- Sterling typically averages the N largest drawdowns, Burke uses the square root of the sum of squared drawdowns among the N largest, which penalizes a cluster of several large drawdowns more than one isolated one of the same size. Averaging multiple episodes makes the denominator less dominated by one extreme, unlucky sequence and more reflective of the strategy's typical bad-case behavior -- but it introduces its own choice, N, the number of drawdowns to include, and that choice is itself a free parameter that can be tuned, consciously or not, to flatter a specific track record, echoing the same window-choice discipline problem you have already seen with lookback windows.`,
    answer: `Both average over the N largest drawdowns instead of using Calmar's single worst one -- Sterling as a simple average, Burke as the square root of the sum of their squares, which penalizes multiple large drawdowns more than Calmar's single-worst measure would. That makes the denominator less dominated by one unlucky episode and more representative of typical bad-case behavior, but it trades one fragility for another: the choice of N is a free parameter, and picking it after seeing the results is the same in-sample tuning risk as any other lookback-window choice.`,
    python: `import numpy as np
import pandas as pd

def drawdown_series(net: pd.Series) -> pd.Series:
    equity = (1.0 + net.fillna(0.0)).cumprod()
    peak = equity.cummax()
    return equity / peak - 1.0

def largest_n_drawdowns(net: pd.Series, n: int) -> np.ndarray:
    dd = drawdown_series(net)
    # find LOCAL troughs: a drawdown "episode" ends where dd returns to
    # zero (a new high) -- take the worst point within each episode
    is_new_high = dd == 0
    episode_id = is_new_high.cumsum()
    worst_per_episode = dd.groupby(episode_id).min()
    return worst_per_episode.nsmallest(n).to_numpy()   # most negative first

def calmar(net: pd.Series) -> float:
    ann_ret = (1 + net).prod() ** (252 / len(net)) - 1
    return ann_ret / abs(drawdown_series(net).min())

def sterling(net: pd.Series, n: int = 5) -> float:
    ann_ret = (1 + net).prod() ** (252 / len(net)) - 1
    worst = largest_n_drawdowns(net, n)
    return ann_ret / abs(worst.mean())

def burke(net: pd.Series, n: int = 5) -> float:
    ann_ret = (1 + net).prod() ** (252 / len(net)) - 1
    worst = largest_n_drawdowns(net, n)
    return ann_ret / np.sqrt((worst ** 2).sum())

net = pd.Series(np.random.default_rng(0).normal(0.0004, 0.01, 1260))
print(round(calmar(net), 3), round(sterling(net, 5), 3), round(burke(net, 5), 3))`,
    trap: `Picking N after looking at which value produces the most flattering ratio for this particular track record. N should be fixed by policy -- e.g. "always use the 5 worst drawdowns" across every strategy the desk evaluates -- before looking at any specific strategy's numbers, exactly like any other backtest parameter chosen in-sample.`,
    followUp: `A strategy with one catastrophic drawdown and four mild ones, versus a strategy with five moderately bad drawdowns of similar total magnitude -- does Sterling or Burke distinguish between those two shapes, and which of the two ratios is more sensitive to that difference?`,
  },
  {
    id: "qr-analytics-20260911-treynor-mazuy-timing",
    module: "analytics",
    title: "Treynor-Mazuy: testing whether a strategy dynamically times its market exposure",
    difficulty: "hard",
    question: `A strategy shows a strong Sharpe ratio and a market beta near zero from a standard single-factor regression. Your PM asks: is this genuine stock-selection alpha, or is the manager secretly increasing market exposure right before up-moves and cutting it before down-moves -- timing skill that a plain linear regression can't distinguish from selection skill? How do you actually test for that?`,
    thinking: `A standard regression, strategy return on market return, estimates ONE beta averaged over the whole sample -- by construction it can't tell you whether that beta is constant or secretly varying in a way correlated with the market's own direction. Market-timing skill specifically means beta itself moves with the market: higher right before up days, lower or negative right before down days. The Treynor-Mazuy test operationalizes this directly by adding a squared market-return term to the regression. The squared term is always non-negative, so it only contributes when the market move is large in EITHER direction, and a genuinely time-varying beta that tilts up ahead of big moves produces convex-looking payoffs relative to a fixed-beta line -- which shows up as a positive, significant coefficient on the squared term. The intercept in this two-factor regression is then a cleaner read on stock-selection skill specifically, separated from the timing component a plain single-factor alpha would have wrongly folded in as if it were pure selection.`,
    answer: `Treynor-Mazuy adds a squared market-return term to the standard market-model regression: strategy_return ~ alpha + beta * market_return + gamma * market_return^2. A significant positive gamma means realized beta effectively rises with the magnitude of market moves in either direction -- the convexity signature of genuine market-timing skill -- while a near-zero gamma means the single-factor beta already described the exposure and standard alpha is a clean selection-skill estimate. This separates two things a plain linear regression conflates: a manager who is actually timing the market can show an inflated, misleadingly high single-factor alpha that Treynor-Mazuy correctly reallocates to the gamma (timing) term instead.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 756
mkt = rng.normal(0.0003, 0.01, n)

# simulate a manager who scales UP exposure on large moves in either
# direction -- true timing skill, not stock selection
true_beta, true_gamma = 0.3, 8.0
noise = rng.normal(0, 0.006, n)
strat = 0.0002 + true_beta * mkt + true_gamma * mkt**2 + noise

# plain single-factor regression: beta alone can't separate timing from alpha
X1 = sm.add_constant(mkt)
single_factor = sm.OLS(strat, X1).fit()

# Treynor-Mazuy: add the squared market-return term
X2 = sm.add_constant(np.column_stack([mkt, mkt**2]))
tm = sm.OLS(strat, X2).fit()

print(round(single_factor.params[0], 5))                  # single-factor alpha: inflated
print(round(tm.params[0], 5))                              # TM alpha: closer to the true 0.0002
print(round(tm.params[2], 2), round(tm.tvalues[2], 2))     # gamma, and its t-stat`,
    trap: `Reading a high single-factor alpha alone as proof of stock-selection skill without ever testing for timing. A manager who is purely timing the market with zero genuine selection skill can still show a statistically significant single-factor alpha, because the convex payoff from timing partially masquerades as a stable positive intercept when you force a straight line through it.`,
    followUp: `Gamma comes back positive and significant, but the strategy's actual holdings never change gross exposure -- it's a fixed long-short book. What non-timing explanation could still produce a significant Treynor-Mazuy gamma, and how would you rule it out? (A genuinely nonlinear payoff from the underlying positions themselves, e.g. embedded optionality or a convex factor tilt, can produce the same convexity signature without any actual market-timing decision -- check the holdings and factor exposures directly before concluding it's timing.)`,
  },
  {
    id: "qr-analytics-20260912-risk-free-rate-choice",
    module: "analytics",
    title: "Which risk-free rate, and why it matters more since rates rose",
    difficulty: "warmup",
    question: `For years your desk computed Sharpe ratios using raw returns with no risk-free subtraction, since short rates were near zero it barely mattered. Rates are now well above 4%. A colleague says just keep doing it the old way "for consistency." What's the actual mistake, and why does it matter more now than it did a decade ago?`,
    thinking: `Sharpe's numerator is meant to be EXCESS return -- compensation for risk taken, over and above what an investor earns holding a riskless asset for free. Skipping the subtraction implicitly assumes the risk-free rate is zero, an approximation that was nearly harmless when short rates genuinely sat near zero for over a decade, but is no longer a rounding error once cash itself yields four to five percent a year. Concretely, a strategy earning six percent total return with negligible risk looks like a healthy Sharpe under the old no-subtraction convention, but its TRUE excess return over cash is only one to two percent -- a far less impressive number once you account for what doing nothing would have earned. The mistake compounds for any long-only or cash-heavy book, and even a nominally self-funding long-short book is not exempt: financing and borrow costs on the short side already embed something close to the risk-free rate, so failing to net it out consistently quietly overstates every headline Sharpe on the desk by roughly the risk-free rate itself -- worth several full points of Sharpe difference now versus during the near-zero-rate decade.`,
    answer: `Sharpe's numerator should be excess return over the risk-free rate, and skipping that subtraction implicitly assumes the risk-free rate is zero -- an approximation that was nearly harmless for over a decade of near-zero rates but is no longer negligible now that cash yields four to five percent a year. A long-only strategy returning six percent with low risk looks impressive under the no-subtraction convention but has true excess return of only one to two percent once financing is properly netted. Fix by subtracting a matched-maturity risk-free proxy, such as a T-bill or OIS rate, from returns before computing Sharpe, and apply it consistently across every strategy on the desk so comparisons stay fair now that the omission is no longer small.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 252
daily_ret = pd.Series(rng.normal(0.0002, 0.006, n))   # a low-vol, low-return book

# two eras: near-zero rates versus today's elevated rates
rf_annual_old_era = 0.001    # ~0.1%/yr, roughly 2015-2021
rf_annual_now = 0.045        # ~4.5%/yr, roughly 2023 onward
rf_daily_old = rf_annual_old_era / 252
rf_daily_now = rf_annual_now / 252

sharpe_no_subtraction = daily_ret.mean() / daily_ret.std() * np.sqrt(252)
sharpe_old_era = (daily_ret.mean() - rf_daily_old) / daily_ret.std() * np.sqrt(252)
sharpe_now = (daily_ret.mean() - rf_daily_now) / daily_ret.std() * np.sqrt(252)

print(round(sharpe_no_subtraction, 2))   # the flattering, wrong-by-omission number
print(round(sharpe_old_era, 2))          # nearly identical -- the old omission was minor
print(round(sharpe_now, 2))              # meaningfully lower -- the omission is no longer minor`,
    trap: `Using a single stale annual risk-free rate as a constant across a multi-year backtest instead of the actual time-varying rate. Rates moved from near-zero to over four percent within a couple of years, so a backtest spanning both eras with one fixed rf assumption misstates excess return substantially in whichever era the constant doesn't match.`,
    followUp: `Your long-short book is nominally self-funding and a teammate argues no risk-free subtraction is needed at all since there's no cash sitting idle. Is that right, or does the short side's financing already embed something that needs netting out consistently against the long side?`,
  },
  {
    id: "qr-analytics-20260913-capacity-decay-sharpe",
    module: "analytics",
    title: "Projecting how Sharpe degrades as you scale a strategy's AUM",
    difficulty: "core",
    question: `A strategy backtests at a Sharpe of 2.5 running $50M of gross exposure. Your PM wants to know what Sharpe to expect running it at $500M instead, before committing capital. You already have a square-root market-impact model calibrated for this universe. How do you turn that into a capacity-adjusted Sharpe projection, and why doesn't the answer scale linearly with the fee-free backtest?`,
    thinking: `Separate what does and doesn't change with AUM. Gross alpha capture per dollar is roughly scale-invariant if you keep the same relative weights, so the return you'd earn before costs looks similar at any size. Cost doesn't scale that way: under a square-root impact model, cost grows like the square root of trade size relative to ADV, so scaling AUM by k scales each position's dollar size by k but scales its cost by only sqrt(k) -- costs grow sublinearly in absolute terms, but they still grow FASTER than the roughly constant per-dollar alpha rate, so net return per dollar shrinks as AUM grows. Volatility is largely unaffected by your own footprint at any size a backtest would realistically consider, so the whole Sharpe degradation flows through the cost-adjusted numerator, not the risk side -- and it won't be spread evenly across the book, it concentrates in whichever names have the least ADV headroom relative to their new position size.`,
    answer: `Net alpha per dollar shrinks as AUM grows because market impact cost under a square-root model scales like the square root of position size relative to ADV, which grows faster than the roughly constant gross alpha rate per dollar, while volatility is essentially unaffected by your own footprint -- so the whole Sharpe degradation flows through the cost-adjusted return, not the risk side. Rerun the backtest with position sizes scaled to the target AUM, replace the flat-cost assumption with the calibrated sqrt-impact cost per name at that larger size, and recompute net Sharpe; expect the degradation to concentrate in the handful of least-liquid names where the new size becomes a large fraction of ADV, not spread evenly across the book.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_names = 50
adv_dollars = rng.uniform(2e6, 80e6, n_names)     # average daily dollar volume per name
gross_alpha_bps = rng.normal(15, 5, n_names)      # daily gross alpha, in bps of position

def net_sharpe_at_aum(aum: float, weight: np.ndarray, impact_coef: float = 0.1) -> float:
    position_dollars = aum * weight
    participation = position_dollars / adv_dollars
    # square-root impact cost, in bps of position, per round trip
    cost_bps = impact_coef * np.sqrt(participation) * 1e4
    net_bps = gross_alpha_bps - cost_bps
    # crude book-level Sharpe proxy: mean net edge over its cross-sectional spread
    return net_bps.mean() / net_bps.std() * np.sqrt(252)

weight = np.full(n_names, 1 / n_names)
print(round(net_sharpe_at_aum(50e6, weight), 2))    # small AUM: cost barely bites
print(round(net_sharpe_at_aum(500e6, weight), 2))   # 10x AUM: cost eats into net edge`,
    trap: `Assuming the impact coefficient calibrated at your current size extrapolates cleanly to 10x AUM. Square-root impact coefficients are typically fit on a range of observed trade sizes, and extrapolating an order of magnitude beyond that calibration range is itself a modeling assumption, not a measurement -- especially once your own trading starts to BE a meaningful share of a name's liquidity.`,
    followUp: `Capacity headroom is wildly uneven across the book -- a few illiquid names hit their impact wall first. Does that argue for capping position size per name, at the cost of concentration, or just accepting a lower book-level Sharpe as AUM grows?`,
  },
  {
    id: "qr-analytics-20260914-combined-sharpe-not-additive",
    module: "analytics",
    title: "Why two strategies' Sharpe ratios don't average (or add) to give the combined book's Sharpe",
    difficulty: "warmup",
    question: `Strategy A runs at a Sharpe of 1.5, Strategy B at a Sharpe of 1.0, each at equal capital. A PM asks what Sharpe to expect running both together. Is it just the average of 1.5 and 1.0, or somewhere close to it?`,
    thinking: `Sharpe is a ratio of mean to standard deviation, and standard deviations of a SUM of two return streams don't add linearly except in the special case of perfect correlation -- combined variance is Var(A) plus Var(B) plus twice the covariance of A and B, so combined volatility grows slower than a simple average whenever the two streams aren't perfectly correlated, because some of each one's risk is diversified away by the other. Combined mean return, in contrast, DOES average linearly regardless of correlation, since expectation is always additive. So the combined Sharpe is the average mean divided by a less-than-proportionally-scaled combined volatility -- meaning the combined Sharpe is generally HIGHER than the simple average of the two individual Sharpes whenever correlation is below one, and the lower the correlation, the bigger that diversification bonus. This is the entire economic case for running uncorrelated strategies together rather than picking only the single best one.`,
    answer: `No -- because volatility diversifies with correlation below one while expected return simply averages, the combined Sharpe is typically HIGHER than the average of the two individual Sharpes, not equal to it. The exact number depends on the correlation between the two streams: the lower the correlation, the bigger the boost above a naive average, which is precisely why running several only-decent, low-correlation strategies together can beat running one great one alone.`,
    trap: `Assuming Sharpe combines the same simple way portfolio WEIGHTS do (a weighted average). Weights on expected return really do average linearly; Sharpe doesn't, because its denominator (volatility) diversifies nonlinearly with correlation while its numerator doesn't -- conflating the two is a common and costly modeling shortcut.`,
    followUp: `If A and B were perfectly correlated (correlation = 1) instead, what would the combined Sharpe equal, and does that match the "simple average" intuition as a special case?`,
  },
  {
    id: "qr-analytics-20260915-profit-factor-gaming",
    module: "analytics",
    title: "Profit factor: gross profits over gross losses, and how position sizing games it",
    difficulty: "core",
    question: `A strategy reports a profit factor of 3.5 -- gross profits are 3.5 times gross losses -- and the researcher presents this as strong evidence of an edge. What does profit factor actually measure, and why should you immediately ask how position sizes were set before trusting that number?`,
    thinking: `Profit factor is simply the sum of winning trade P&L divided by the absolute sum of losing trade P&L -- notice immediately that this is a ratio of DOLLAR sums, not of average trade P&L or of a risk-adjusted quantity, so it says nothing on its own about win rate, trade count, or variance. That makes it trivially easy to inflate through position sizing alone: size up your highest-conviction (typically your best-performing, in-sample) trades and size down or skip the marginal ones, and you mechanically shift gross profit dollars upward without adding any real skill -- the strategy's underlying hit rate and per-trade edge can be completely unchanged while profit factor moves a lot. It's also silent about tail risk: one enormous loss can be buried by many small wins and still show a high profit factor, right up until it isn't. Always ask for hit rate, average win/average loss, and trade count alongside it -- profit factor alone is a dollar-weighted summary that position sizing can manipulate without any change in the strategy's actual signal quality.`,
    answer: `Profit factor is gross winning P&L divided by gross losing P&L in absolute value -- a ratio of dollar sums, not of average trade quality or anything risk-adjusted. It's easy to inflate by sizing up historically-winning trades and sizing down losers (a form of in-sample position-size overfitting) without any real improvement in signal quality, and it says nothing about how concentrated the losses are -- a single catastrophic loss can be masked by many small wins. Always pair it with hit rate, average win/loss size, trade count, and a look at loss-distribution concentration before trusting it as evidence of edge.`,
    python: `import pandas as pd

trades = pd.DataFrame({"pnl": [50, -20, 30, -15, 200, -10, 40, -25]})

gross_profit = trades.loc[trades["pnl"] > 0, "pnl"].sum()
gross_loss = trades.loc[trades["pnl"] < 0, "pnl"].sum()   # negative
profit_factor = gross_profit / abs(gross_loss)
print(round(profit_factor, 2))   # looks strong

# but ONE trade (the 200) is doing almost all the work -- check concentration
pnl_share = trades.loc[trades["pnl"] > 0, "pnl"].sort_values(ascending=False)
top_trade_share = pnl_share.iloc[0] / gross_profit
print(round(top_trade_share, 2))   # if this is large, profit factor is fragile

# always report alongside it: hit rate and average win/loss size,
# which profit factor alone completely hides
hit_rate = (trades["pnl"] > 0).mean()
avg_win = trades.loc[trades["pnl"] > 0, "pnl"].mean()
avg_loss = trades.loc[trades["pnl"] < 0, "pnl"].mean()
print(round(hit_rate, 2), round(avg_win, 1), round(avg_loss, 1))`,
    trap: `Comparing two strategies purely on profit factor without normalizing for trade count or size. A strategy with 10 trades and one lucky huge winner can post a higher profit factor than a robust strategy with 1000 consistent trades, and the metric alone gives you no way to tell them apart.`,
    followUp: `You compute profit factor on a strategy where losing trades are twice as frequent as winners but much smaller in size. How does that combination push profit factor relative to a 50/50 hit-rate strategy with the same total gross profit, and what does that tell you about relying on profit factor versus expectancy per trade?`,
  },
  {
    id: "qr-analytics-20260916-fundamental-law-breadth",
    module: "analytics",
    title: "The Fundamental Law of Active Management: IR ~ IC x sqrt(breadth)",
    difficulty: "core",
    question: `Two signals both have an information coefficient of 0.03. Signal A rebalances the full 3,000-stock universe monthly. Signal B trades the same universe but effectively re-bets on only about 50 independent names at a time because most of its positions are highly correlated with each other. Which one should you expect to produce a better information ratio, and why does IC alone not answer that?`,
    thinking: `IC measures the quality of a single bet -- how well the signal ranks stocks, on average, in one shot. It says nothing about how many genuinely INDEPENDENT bets you're compounding across, and that second quantity, breadth, matters just as much for the strategy-level Sharpe/information ratio you actually collect. The intuition mirrors basic statistics: averaging more independent noisy signals shrinks the noise relative to the signal, which is exactly the sqrt(N) law behind a standard error. The fundamental law formalizes this as IR ~ IC x sqrt(breadth), where breadth is the number of independent bets per year, not just the raw position count. Signal A's 3,000 names monthly sounds like huge breadth, but if those names cluster into, say, 40 correlated sector/style groups, the EFFECTIVE independent breadth is much closer to 40 than 3,000 -- correlated positions don't each contribute a fresh independent bet, they mostly repeat the same underlying bet. Signal B's explicit ~50 independent names, if genuinely uncorrelated with each other, can out-earn a much "wider-looking" but highly correlated Signal A despite identical IC, because breadth here means independent information, not headcount.`,
    answer: `IC alone doesn't answer this because the fundamental law of active management says IR is approximately IC times the square root of BREADTH -- the number of independent bets, not just the number of positions. Signal A's 3,000 monthly positions look wide, but if they're highly correlated within sectors or styles, the effective independent breadth is far smaller than 3,000. Signal B's ~50 genuinely independent bets, despite trading fewer names, can produce a better information ratio at the same IC if its effective breadth is actually higher. You need to estimate effective breadth (e.g. via the average pairwise correlation or an eigenvalue-based measure), not just count positions, before comparing.`,
    python: `import numpy as np

ic = 0.03

# naive breadth: just count positions
breadth_A_naive = 3000
breadth_B_naive = 50

ir_A_naive = ic * np.sqrt(breadth_A_naive)
ir_B_naive = ic * np.sqrt(breadth_B_naive)
# by naive position count, A looks like it should crush B

# EFFECTIVE breadth: correlated bets don't each add independent information.
# A rough approximation for N positions with average pairwise correlation rho:
#   effective_breadth ~ N / (1 + (N - 1) * rho)
def effective_breadth(n_positions: int, avg_pairwise_corr: float) -> float:
    return n_positions / (1 + (n_positions - 1) * avg_pairwise_corr)

eff_breadth_A = effective_breadth(3000, avg_pairwise_corr=0.35)   # heavily correlated
eff_breadth_B = effective_breadth(50, avg_pairwise_corr=0.02)     # near-independent

ir_A_effective = ic * np.sqrt(eff_breadth_A)
ir_B_effective = ic * np.sqrt(eff_breadth_B)

print(round(eff_breadth_A, 1), round(eff_breadth_B, 1))
print(round(ir_A_effective, 3), round(ir_B_effective, 3))
# B's smaller but near-independent bet set can win despite far fewer positions`,
    trap: `Equating breadth with "number of positions" or "number of trades per year" without adjusting for correlation between them. A strategy that trades 3,000 names but reduces to a handful of correlated sector or macro bets has nowhere near 3,000 independent bets, and reporting IR gains from adding more positions inside an already-correlated cluster is largely an illusion.`,
    followUp: `You increase Signal A's rebalance frequency from monthly to weekly, quadrupling the number of trades per year without changing which names it holds. Does that meaningfully increase its effective breadth? What would have to be true about the signal's autocorrelation for it to actually help?`,
  },
  {
    id: "qr-analytics-20260917-m-squared",
    module: "analytics",
    title: "M-squared (Modigliani-Modigliani): comparing Sharpe ratios on a common risk footing",
    difficulty: "core",
    question: `Strategy A has an annualized Sharpe of 1.5 at 8% volatility. Strategy B has a Sharpe of 1.2 at 20% volatility. Which one is "better," and how does M-squared express that comparison in units a PM actually cares about, like a return number, instead of a dimensionless ratio?`,
    thinking: `Sharpe already risk-adjusts, so the two are comparable in principle and A's higher Sharpe means it's more efficient per unit of volatility taken. But a raw Sharpe ratio doesn't directly answer the question a PM intuitively asks: "if I actually ran this at MY target risk level, what return would I get?" M-squared answers exactly that -- take a strategy's Sharpe and its ability to be levered up or down (via cash or leverage) to match a common benchmark's volatility, then read off the return it would deliver at that common volatility. Since M2 = Sharpe times the benchmark's volatility plus the risk-free rate, it's a strictly increasing linear transform of Sharpe, so it preserves the exact same ranking -- the value is that it reframes the comparison in percentage-return terms everyone intuitively understands, at the cost of assuming leverage is actually available and free of financing frictions.`,
    answer: `Sharpe already ranks them -- A's 1.5 beats B's 1.2, so A is more risk-efficient per unit of volatility. M-squared translates that ranking into a number a PM can act on directly: scale each strategy's volatility, via leverage or cash, to match a common benchmark volatility, then compare the resulting annualized RETURN rather than the abstract ratio. Since M2 equals Sharpe times the benchmark's volatility plus the risk-free rate, it preserves the exact same ranking as Sharpe but expresses the gap in return terms, at the cost of assuming leverage is actually available and free of financing frictions.`,
    python: `import numpy as np

sharpe_a, vol_a = 1.5, 0.08
sharpe_b, vol_b = 1.2, 0.20
risk_free = 0.03
benchmark_vol = 0.15   # e.g. the vol of a benchmark index both are compared against

def m_squared(sharpe: float, benchmark_vol: float, risk_free: float) -> float:
    # lever/delever the strategy to the benchmark's volatility, then read
    # off the return that leverage level would have produced
    return sharpe * benchmark_vol + risk_free

m2_a = m_squared(sharpe_a, benchmark_vol, risk_free)
m2_b = m_squared(sharpe_b, benchmark_vol, risk_free)
print(round(m2_a, 4), round(m2_b, 4))
# A's M2 > B's M2 -- same ranking as Sharpe, now expressed as "if both ran
# at 15% vol, A would return this many percentage points more"

# M2 is a strictly increasing linear transform of Sharpe at a fixed
# benchmark_vol, so it can never flip the ranking Sharpe already gave
assert (m2_a > m2_b) == (sharpe_a > sharpe_b)`,
    trap: `Concluding Strategy B is "better" just because its raw, unadjusted annualized return happens to be higher, before accounting for the extra volatility it took to get there -- comparing raw returns across strategies with different volatilities compares apples to oranges. M-squared exists precisely to strip that out, but forgetting the leverage-feasibility assumption underneath it is its own trap: real leverage carries financing costs and margin constraints neither Sharpe nor M2 models.`,
    followUp: `If Strategy A's edge only exists at small size and its Sharpe collapses once levered up 2x to match the benchmark's volatility because capacity constraints kick in, does M-squared's assumed ranking still hold in practice?`,
  },
  {
    id: "qr-analytics-20260918-sortino-ratio",
    module: "analytics",
    title: "Sortino ratio: downside deviation instead of full-sample volatility",
    difficulty: "warmup",
    question: `A strategy has decent Sharpe but a teammate wants to also report its Sortino ratio, arguing Sharpe unfairly penalizes it. What does Sortino actually change relative to Sharpe, and when does that change the story?`,
    thinking: `Sharpe divides excess return by the FULL standard deviation of returns, which treats upside and downside surprises as equally bad -- a big positive return day inflates the volatility denominator exactly the same as a big negative one, even though investors don't actually mind upside surprises. Sortino keeps the same numerator, excess return over some target (often zero or the risk-free rate), but replaces the denominator with downside deviation: the standard deviation computed using only returns that fall BELOW that target, treating everything at or above it as contributing zero deviation. So the question that decides whether Sortino tells a meaningfully different story than Sharpe is: does this strategy's return distribution have a lot of large POSITIVE outliers alongside modest downside variation? If the return distribution is roughly symmetric, Sortino and Sharpe will rank strategies almost identically, and swapping to Sortino is just relabeling the same story with a fancier name. If the strategy has positive skew -- frequent small losses, occasional big gains -- Sortino will look meaningfully better than Sharpe, because Sharpe's denominator was inflated by upside the investor never actually minded.`,
    answer: `Sortino keeps Sharpe's numerator but replaces full-sample standard deviation with downside deviation -- volatility computed only from returns below a target, ignoring upside dispersion entirely. For a roughly symmetric return distribution the two ratios tell nearly the same story. Sortino diverges meaningfully, and looks better than Sharpe, specifically when a strategy has positive skew: frequent modest losses punctuated by occasional large gains, since Sharpe's denominator gets needlessly inflated by that upside volatility while Sortino's does not.`,
    python: `import pandas as pd
import numpy as np

rets = pd.Series([0.01, -0.005, 0.008, -0.003, 0.09, -0.004, 0.006, -0.002])
target = 0.0

excess = rets - target
sharpe = excess.mean() / rets.std() * np.sqrt(252)

# downside deviation: std computed ONLY over returns below the target,
# with above-target returns treated as zero deviation, not excluded from n
downside = np.minimum(rets - target, 0)
downside_dev = np.sqrt((downside ** 2).mean())
sortino = excess.mean() / downside_dev * np.sqrt(252)

print(round(sharpe, 2), round(sortino, 2))
# Sortino > Sharpe here: the one big +9% day inflates Sharpe's full std
# but contributes zero to downside deviation`,
    trap: `Reporting Sortino instead of Sharpe without disclosing why, when a strategy happens to have one or two lucky large-gain days driving the improvement. Cherry-picking whichever ratio flatters a specific return history, rather than reporting both and explaining the skew that separates them, is a common way small return samples get oversold.`,
    followUp: `With only 8 return observations in this example, how much do you trust either ratio's point estimate, and what would you want to see before believing the Sortino improvement is a real property of the strategy rather than one lucky outlier day?`,
  },
  {
    id: "qr-analytics-20260919-leverage-vol-drag",
    module: "analytics",
    title: "Volatility drag: why doubling leverage doesn't double CAGR",
    difficulty: "core",
    question: `A strategy has an arithmetic mean daily return of 10bp and daily volatility of 150bp, for a healthy unlevered Sharpe. A PM asks: "if we lever this 2x, does the Sharpe stay about the same and CAGR just double?" What's your answer?`,
    thinking: `Separate two different things that both scale with leverage but at different rates: Sharpe ratio (mean return over volatility, both first-moment-ish quantities) is approximately leverage-invariant before financing costs, since both the numerator and denominator scale linearly with the leverage multiple and the ratio cancels it out. CAGR, on the other hand, is a GEOMETRIC compounding quantity, and geometric growth is penalized by variance -- the well-known relationship is that geometric return is approximately arithmetic return minus half the variance. Since volatility doubles under 2x leverage but that variance penalty scales with the SQUARE of volatility, the drag term grows four-fold, not two-fold, while the arithmetic mean return only doubles. So CAGR does NOT simply double: the volatility drag eats into it disproportionately, and past some leverage multiple the drag term can dominate the mean term entirely, making CAGR fall even as the Sharpe ratio, an arithmetic and non-compounding measure, looks unchanged. This is exactly why naive Sharpe-based sizing overstates how much leverage actually helps long-run compounded returns.`,
    answer: `Sharpe stays roughly the same under leverage, before financing costs, because both mean return and volatility scale linearly and the ratio cancels the leverage factor out. CAGR does NOT simply double, though: geometric growth is approximately arithmetic mean minus half the variance, and variance scales with the SQUARE of the leverage multiple, so the volatility drag grows four-fold under 2x leverage while the mean return only doubles -- CAGR grows by less than 2x, and past some leverage level can actually fall even while Sharpe looks unchanged.`,
    python: `import numpy as np

daily_mean = 0.0010     # 10bp
daily_vol = 0.0150      # 150bp

def approx_cagr(mean_daily, vol_daily, leverage=1.0, periods=252):
    # geometric growth rate ~= arithmetic mean - 0.5 * variance,
    # both scaled by leverage BEFORE annualizing
    m = mean_daily * leverage
    v = (vol_daily * leverage) ** 2
    daily_geo = m - 0.5 * v
    return (1 + daily_geo) ** periods - 1

def sharpe(mean_daily, vol_daily, periods=252):
    return (mean_daily / vol_daily) * np.sqrt(periods)   # leverage cancels out

for lev in [1.0, 2.0, 3.0]:
    cagr = approx_cagr(daily_mean, daily_vol, leverage=lev)
    sr = sharpe(daily_mean * lev, daily_vol * lev)   # unchanged across lev
    print(lev, round(cagr, 4), round(sr, 3))
# CAGR does NOT scale linearly with leverage; Sharpe barely moves`,
    trap: `Sizing a strategy's leverage purely off its Sharpe ratio, treating "Sharpe is leverage-invariant" as license to lever up arbitrarily for more return. Sharpe being flat says nothing about the geometric compounding penalty -- it's entirely possible to increase leverage, keep the same Sharpe, and still shrink your realized long-run CAGR because the variance drag grows faster than the mean.`,
    followUp: `At what leverage multiple does the variance-drag term start to exceed the leverage-scaled mean return term entirely, making the expected CAGR negative even though the underlying unlevered strategy has a perfectly healthy positive expected return? What does that tell you about a "maximize Sharpe, then lever to target vol" sizing process?`,
  },
  {
    id: "qr-analytics-20260920-capm-alpha-beta",
    module: "analytics",
    title: "CAPM alpha and beta from a rolling regression, and why short-window alpha is nearly meaningless",
    difficulty: "warmup",
    question: `Compute a strategy's alpha and beta against a market benchmark from its daily return series, and explain why quoting alpha from a 3-month rolling window is a much shakier number than quoting beta from the same window.`,
    thinking: `Set up the regression: strategy return equals alpha plus beta times market return plus noise, where beta is the strategy's sensitivity to market moves and alpha is the average return left over once that market exposure is stripped out -- the part attributable to actual skill rather than just holding a leveraged or diluted version of the market. Beta is a SLOPE, estimated from how the strategy co-moves with the market across many days within the window, so even a short window has plenty of within-window variation to pin it down reasonably. Alpha is an INTERCEPT -- essentially a MEAN of the residual returns -- and means of daily return data are notoriously slow to converge, needing years of data for a tight estimate, the same one-over-square-root-of-time problem that makes Sharpe ratios noisy over short samples. So a 3-month beta is usually trustworthy while a 3-month alpha is mostly noise dressed up as a number.`,
    answer: `Regress daily strategy return on market return: beta is the slope (market sensitivity), alpha is the intercept (average return net of that market exposure). Beta is well-estimated even over a few months because it's identified from day-to-day co-movement within the window. Alpha is essentially a mean of noisy daily residuals, and means of return data converge painfully slowly -- the same reason short-sample Sharpe ratios are unreliable -- so a 3-month alpha is mostly noise, while the same window's beta is comparatively solid.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({"strategy_ret": strat_ret, "market_ret": mkt_ret})

# rolling beta from cov/var -- vectorized, no need for rolling.apply with
# a python-level OLS call (which would be slow and is the tempting-but-wrong way)
WIN = 63  # ~3 trading months
roll_cov = df["market_ret"].rolling(WIN).cov(df["strategy_ret"])
roll_var = df["market_ret"].rolling(WIN).var()
beta = roll_cov / roll_var

roll_mean_strat = df["strategy_ret"].rolling(WIN).mean()
roll_mean_mkt = df["market_ret"].rolling(WIN).mean()
alpha_daily = roll_mean_strat - beta * roll_mean_mkt
alpha_annualized = alpha_daily * 252

out = pd.DataFrame({"beta": beta, "alpha_annualized": alpha_annualized})
print(out.tail())
# beta typically stabilizes within the window; alpha_annualized swings
# wildly month to month -- that instability IS the point being illustrated`,
    trap: `Reporting a rolling 3-month alpha as if it were as stable a measure as beta. A strategy can show +15% annualized alpha in one rolling window and -10% in the next purely from noise, with no change in actual skill -- multi-year alpha estimates are needed before the number means much, exactly as with Sharpe ratio confidence intervals.`,
    followUp: `Your rolling beta estimate swings from 0.3 to 1.1 over the past year even though the strategy's stated mandate is "market neutral." Is that evidence the estimation window is too short and noisy, or evidence the strategy actually isn't market neutral -- how would you tell the difference?`,
  },
  {
    id: "qr-analytics-20260921-drawdown-nav-vs-log-return",
    module: "analytics",
    title: "Max drawdown from the NAV curve vs from cumulative log-returns: why they diverge",
    difficulty: "warmup",
    question: `You compute max drawdown two ways on the same strategy: once from the NAV curve directly (peak-to-trough percentage decline), and once from cumulative log-returns (peak-to-trough decline in the cumulative sum of log returns). For a strategy with a large drawdown, the two numbers disagree noticeably. Which one is right, and why do they diverge?`,
    thinking: `Percentage drawdown on the NAV curve answers "how much of my actual capital did I lose from the peak," which is the number that matters for capital-at-risk and investor-facing reporting -- it's computed multiplicatively, since a 50% loss followed by a 100% gain gets you back to even in NAV terms. Cumulative log-returns are ADDITIVE by construction (that's their whole appeal for compounding math), so a "drawdown" measured as a decline in summed log-returns is measuring something closer to a continuously-compounded loss, and the two measures only closely agree for SMALL drawdowns, where log(1+x) is approximately x; for a large drawdown they diverge meaningfully because log-return space compresses large percentage losses relative to the NAV scale. The NAV-based percentage drawdown is the one to report and risk-manage against, since it reflects actual capital lost, not a log-transformed proxy for it -- log-cumulative drawdown is a convenient intermediate for some calculations but shouldn't be the headline number.`,
    answer: `NAV-based percentage drawdown measures actual capital lost from the peak and is multiplicative, so it's the number to report and risk-manage against. Cumulative log-return drawdown is additive by construction and only approximates the NAV-based number for small losses -- for a large drawdown, log(1+x) compresses relative to x enough that the two diverge meaningfully. Always report drawdown off the NAV curve, not off summed log-returns.`,
    python: `import numpy as np
import pandas as pd

returns = pd.Series([0.02, -0.15, -0.30, -0.10, 0.05, 0.08])   # a rough sequence, big drawdown mid-series

# NAV-based: multiplicative compounding, the actual capital path
nav = (1 + returns).cumprod()
nav_drawdown = nav / nav.cummax() - 1
nav_max_dd = nav_drawdown.min()

# log-cumulative-based: additive, NOT the same path as actual NAV
log_cum = np.log1p(returns).cumsum()
log_drawdown = log_cum - log_cum.cummax()
log_max_dd = log_drawdown.min()   # this number is in log-space, not a %

print("NAV max drawdown:", round(nav_max_dd, 4))
print("log-cumulative max decline:", round(log_max_dd, 4), "(not directly a %)")
# converting the log figure back with expm1 gets closer, but the PATH
# of peaks and troughs can still differ from the true NAV path`,
    trap: `Treating cumulative log-return drawdown as directly interchangeable with percentage NAV drawdown, or worse, reporting the raw log-space number as if it were a percentage. The peak and trough dates can even land on different days between the two measures once losses get large, since additive and multiplicative compounding don't preserve the same relative ordering of cumulative values.`,
    followUp: `A risk report needs "drawdown in dollar terms" for a strategy that also has periodic capital additions and withdrawals from investors, not just compounding P&L. Does NAV percentage drawdown still mean the same thing once external cash flows are mixed into the NAV curve?`,
  },
  {
    id: "qr-analytics-20260923-rolling-vs-since-inception-drawdown",
    module: "analytics",
    title: "Rolling max drawdown vs since-inception max drawdown for live risk monitoring",
    difficulty: "warmup",
    question: `A tearsheet reports "max drawdown: -18%" for a strategy that's been live for five years. Is that number still useful for monitoring risk day to day right now, and what would you look at instead on a live dashboard?`,
    thinking: `A single since-inception max drawdown is a fixed historical fact -- it happened once, on one specific date range, and stays frozen at -18% forever afterward even if the strategy has been calm for the last three years. That makes it close to useless as a live risk signal: it can't get worse without a new record-setting drawdown, so a currently-building, still-modest drawdown of -9% produces zero change in the headline number and no warning. What a live dashboard actually needs is a ROLLING max drawdown over a recent trailing window (say the last 6 or 12 months), which resets its reference point as time moves forward and therefore actually reacts to what's happening now. The since-inception number still matters, but for a different job: it tells you the worst case the strategy has ever shown, useful for sizing and investor expectations, not for spotting today's problem.`,
    answer: `Since-inception max drawdown is a static historical record -- useful for setting expectations about the worst case ever observed, but it can't respond to what's happening right now, since a smaller ongoing drawdown never changes it. A live dashboard should track a rolling max drawdown over a recent trailing window (e.g. trailing 12 months), recomputed each day, so it actually reflects current conditions and can flag a new drawdown building well before it would ever threaten the all-time record.`,
    python: `import pandas as pd
import numpy as np

np.random.seed(0)
returns = pd.Series(np.random.normal(0.0003, 0.01, 1000))
nav = (1 + returns).cumprod()

def max_drawdown(nav_slice: pd.Series) -> float:
    running_max = nav_slice.cummax()
    dd = nav_slice / running_max - 1
    return dd.min()

since_inception_mdd = max_drawdown(nav)          # one frozen number, computed once

window = 252   # trailing ~1 year of daily bars
rolling_mdd = nav.rolling(window).apply(max_drawdown, raw=False)

print("since-inception:", round(since_inception_mdd, 4))
print("rolling 1y, last value:", round(rolling_mdd.iloc[-1], 4))
# rolling_mdd moves every day and can flag a new problem long before
# it ever approaches the frozen since-inception record`,
    trap: `Reporting only the since-inception max drawdown on a live risk dashboard and treating "we're still within historical max drawdown" as reassurance. A currently-building drawdown that's merely smaller than the historical worst case can still be a serious, actionable problem happening right now.`,
    followUp: `The rolling window is 252 days, but the historical -18% drawdown happened 4 years ago and has long since rolled out of every trailing window. Should a risk report still surface that old drawdown at all, and if so, in what form alongside the rolling metric?`,
  },
  {
    id: "qr-analytics-20260924-pnl-by-holding-period",
    module: "analytics",
    title: "Decomposing P&L by holding-period length to find where the edge lives",
    difficulty: "core",
    question: `Your tearsheet shows an overall Sharpe of 1.8, and the PM wants to know whether that edge comes from fast trades or from names you hold for a while. You have entry and exit timestamps for every closed round trip. How do you decompose the book's P&L by holding-period length to answer that, and what's the catch in only looking at closed trades?`,
    thinking: `The decomposition itself is a straightforward groupby: for each closed round trip, compute the holding period as exit time minus entry time, bucket it into same-day, short, and long, and sum P&L and count within each bucket -- that tells you where the dollars come from. But "closed trades only" silently drops every position still open at the analysis date, and that's not a random sample: a strategy with a slow, working thesis will systematically have its best long-held winners still open, since you haven't taken profit yet, while its losers get stopped out and closed quickly. A closed-trades-only view can understate the long-holding bucket's contribution and overstate how much of the edge is fast. The fix is either to include unrealized P&L on currently-open positions marked at the analysis date, treating holding period so far as still open-ended, or to explicitly flag the bucket-level stats as conditional on trades that have concluded, so the PM doesn't over-read a fast-trades-dominant picture that's partly a censoring artifact.`,
    answer: `Group each closed round trip by holding-period bucket and sum P&L and trade count per bucket to see where the dollars come from. The catch: closed trades aren't a random sample -- winners you're still letting run stay open and invisible to this view while losers get stopped out and closed fast, so a closed-only decomposition can make the edge look more short-holding-driven than it really is. Include open positions' unrealized P&L marked to the analysis date, or explicitly caveat the numbers as conditional on trades that have concluded.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "entry": pd.to_datetime(["2024-01-02", "2024-01-03", "2024-01-08"]),
    "exit":  pd.to_datetime(["2024-01-02", "2024-01-10", "2024-01-25"]),
    "pnl":   [1200, -800, 5400],
    "status": ["closed", "closed", "open"],   # open: no exit yet, unrealized only
})
as_of = pd.Timestamp("2024-01-26")

# holding period so far: exit date for closed trades, as_of for open ones
trades["end"] = trades["exit"].where(trades["status"] == "closed", as_of)
trades["holding_days"] = (trades["end"] - trades["entry"]).dt.days

bucket_edges = [-1, 0, 5, float("inf")]
bucket_labels = ["same-day", "short (1-5d)", "long (5d+)"]
trades["bucket"] = pd.cut(trades["holding_days"], bins=bucket_edges, labels=bucket_labels)

# closed-only vs including the still-open position shows how much the
# "long" bucket's contribution depends on what's still running
closed_only = trades[trades["status"] == "closed"].groupby("bucket", observed=True)["pnl"].sum()
with_open = trades.groupby("bucket", observed=True)["pnl"].sum()
print(closed_only)
print(with_open)`,
    trap: `Reporting the closed-trades-only breakdown as if it's the whole picture. A strategy that lets winners run and cuts losers fast will always look artificially fast-trades-dominant in a closed-only view, right up until the long-held winners eventually close and the historical bucket weights shift -- so the same book can tell two different stories depending purely on when you happen to run the report.`,
    followUp: `How would you adjust this analysis for a book that's still ramping up, where most positions are recent and "long-held" trades barely exist yet simply because not enough time has passed?`,
  },
  {
    id: "qr-analytics-20260925-christoffersen-independence",
    module: "analytics",
    title: "Christoffersen's independence test: catching clustered VaR breaches Kupiec's test misses",
    difficulty: "hard",
    question: `Your daily 99% VaR model breaches its threshold on exactly 1% of days over a 3-year sample, so it passes Kupiec's proportion-of-failures test cleanly. A risk committee member is still uneasy and asks you to check whether the breaches are CLUSTERED in time rather than scattered randomly. Why does that matter beyond what Kupiec's test already checks, and how do you test for it?`,
    thinking: `Pin down exactly what Kupiec's POF test checks: only the FREQUENCY of breaches -- does the observed breach rate match the model's stated confidence level -- and it is completely blind to their TIMING. A model whose 1% of breaches are scattered uniformly through three years, and a model with the identical total breach count but every single one crammed into two 10-day stretches during one volatility spike, can both pass Kupiec perfectly, yet they represent very different failures: clustering means the model is slow to adapt once volatility regime shifts, staying wrong for a run of consecutive days rather than recalibrating day to day -- exactly the failure that matters most for capital planning during a real crisis, when losses compound while the model is still catching up. The test for this is Christoffersen's independence test: fit a 2-state Markov chain to the breach/no-breach sequence and run a likelihood-ratio test of whether P(breach today | breach yesterday) differs from the unconditional breach rate. Clustering shows up as breaches predicting breaches. Combined with Kupiec, the two together give the full conditional-coverage test.`,
    answer: `Kupiec's test only checks whether the breach COUNT matches the model's stated rate; it is blind to whether breaches are scattered or clustered in time. A model whose breaches bunch into a couple of volatility-spike weeks can pass Kupiec perfectly while failing to adapt during exactly the periods capital planning cares about most. Christoffersen's independence test checks this directly: fit a 2-state Markov chain to the breach sequence and run a likelihood-ratio test of whether P(breach | yesterday was a breach) differs from the unconditional rate -- clustering shows up as breaches predicting breaches. Report Kupiec and Christoffersen together for full conditional coverage.`,
    python: `import numpy as np
from scipy import stats

def christoffersen_independence(breaches: np.ndarray) -> tuple[float, float]:
    # breaches: 0/1 array, 1 = VaR breach that day
    prev, curr = breaches[:-1], breaches[1:]
    n00 = int(((prev == 0) & (curr == 0)).sum())
    n01 = int(((prev == 0) & (curr == 1)).sum())
    n10 = int(((prev == 1) & (curr == 0)).sum())
    n11 = int(((prev == 1) & (curr == 1)).sum())

    pi01 = n01 / (n00 + n01) if (n00 + n01) > 0 else 0.0   # P(breach | no breach yesterday)
    pi11 = n11 / (n10 + n11) if (n10 + n11) > 0 else 0.0   # P(breach | breach yesterday)
    pi = (n01 + n11) / (n00 + n01 + n10 + n11)              # unconditional breach rate

    def ll(p01, p11, p_uncond):
        terms = []
        if n00: terms.append(n00 * np.log(max(1 - p01, 1e-12)))
        if n01: terms.append(n01 * np.log(max(p01, 1e-12)))
        if n10: terms.append(n10 * np.log(max(1 - p11, 1e-12)))
        if n11: terms.append(n11 * np.log(max(p11, 1e-12)))
        return sum(terms)

    ll_indep = ll(pi, pi, pi)          # null: same rate regardless of yesterday
    ll_markov = ll(pi01, pi11, pi)     # alternative: rate depends on yesterday
    lr_stat = -2.0 * (ll_indep - ll_markov)
    p_value = 1.0 - stats.chi2.cdf(lr_stat, df=1)
    return lr_stat, p_value

n = 756   # 3 years of daily observations, both series with 1% breach rate
scattered = np.zeros(n); scattered[np.linspace(5, n - 5, 8).astype(int)] = 1
clustered = np.zeros(n); clustered[300:304] = 1; clustered[301+50:305+50] = 1

lr_s, p_s = christoffersen_independence(scattered)
lr_c, p_c = christoffersen_independence(clustered)
print("scattered:", round(lr_s, 2), round(p_s, 4))
print("clustered:", round(lr_c, 2), round(p_c, 4))
# same total breach count, same Kupiec verdict -- very different Christoffersen p-value`,
    trap: `Reporting Kupiec's p-value alone as "the VaR model passed backtesting." A clustered-breach model and a genuinely well-calibrated model can produce an identical Kupiec p-value while representing very different real risks, and Kupiec's test has no way to distinguish them because it discards all information about breach ORDER, keeping only the count.`,
    followUp: `Your Christoffersen LR statistic rejects independence at the 5% level. Does that tell you the VaR model itself is mis-specified, or could it instead mean the underlying return volatility is regime-switching in a way a constant-volatility VaR model was never built to track?`,
  },
  {
    id: "qr-analytics-20260926-k-ratio",
    module: "analytics",
    title: "K-ratio: rewarding a smooth equity curve, not just its endpoint",
    difficulty: "warmup",
    question: `Two strategies end the year at the identical cumulative return. Strategy A climbs in a nearly straight line all year. Strategy B is flat for ten months, then makes almost the entire year's gain in one lumpy two-month burst. Daily-return Sharpe on the two might not clearly separate them. What single metric specifically rewards "the straight line," and how is it built?`,
    thinking: `Notice Sharpe and total return are both answering questions this scenario doesn't fully address: total return only sees the endpoint, and Sharpe measures day-to-day volatility, which can look similar for A and B if B's ten quiet months have low daily variance and its burst isn't actually that much more volatile day to day. What's really different between A and B is the SHAPE of the cumulative path over time, which neither metric directly targets. The K-ratio does: take the cumulative log-equity curve and regress it against a simple time index, one, two, three, and so on. The resulting slope's precision -- the slope divided by its own standard error, scaled to normalize for how many observations the track record has -- is the K-ratio. A curve that climbs consistently fits its own best-fit trend line tightly, giving a small standard error relative to the slope and a high K-ratio; a curve that's flat for months then jumps has a much noisier fit around that same trend line, dragging the K-ratio down even at an identical total return and a superficially similar Sharpe.`,
    answer: `Regress the cumulative LOG-equity curve against a simple time index (1, 2, 3, ...); the K-ratio scales the resulting trend slope by the precision of that fit -- slope divided by its standard error, normalized for track-record length. A steadily climbing curve fits its own trend line tightly (high K-ratio); a curve that's flat for months and then jumps fits that same trend line far more noisily, even at an identical total return, so it scores a lower K-ratio. It is a popular smoothness metric among trend-following and CTA strategies precisely because it penalizes lumpy compounding that Sharpe alone can miss.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)

# A: steady daily gains all year. B: flat for 10 months, then a two-month burst.
# constructed so both compound to roughly the same total return
steady = pd.Series(np.full(252, np.log(1.30) / 252))
lumpy = pd.Series(np.r_[np.zeros(210), np.full(42, np.log(1.30) / 42)])

def k_ratio(log_rets: pd.Series) -> float:
    cum_log_equity = log_rets.cumsum()
    t = np.arange(1, len(cum_log_equity) + 1)
    slope, intercept = np.polyfit(t, cum_log_equity, 1)
    fitted = slope * t + intercept
    resid_se = np.sqrt(np.sum((cum_log_equity - fitted) ** 2) / (len(t) - 2))
    slope_se = resid_se / np.sqrt(np.sum((t - t.mean()) ** 2))
    return (slope / slope_se) * np.sqrt(len(t))   # length-normalized for comparability

print(round(k_ratio(steady), 2))   # high -- tight fit to a straight trend line
print(round(k_ratio(lumpy), 2))    # much lower -- same endpoint, far noisier path`,
    trap: `Computing this on the cumulative SIMPLE return curve instead of the cumulative LOG-return (log-equity) curve. A strategy compounding at a genuinely constant percentage rate traces a straight line in log space but a curving, accelerating line in level space -- so the level-space version penalizes a smooth, consistently compounding strategy for a curvature that isn't lumpiness at all, purely an artifact of not taking logs first.`,
    followUp: `How does the K-ratio behave with a short track record -- say six months -- compared to Calmar, which only ever looks at the single worst peak-to-trough move? Which one is more unstable on a small sample, and why?`,
  },
  {
    id: "qr-analytics-20260927-gross-vs-net-notional-sharpe",
    module: "analytics",
    title: "Sharpe on gross vs net notional: why the denominator can change the number by 2x",
    difficulty: "warmup",
    question: `A market-neutral long-short book runs 100% long and 100% short -- 200% gross notional, 0% net notional. Two people on the desk quote different Sharpe ratios for the same P&L series because one scales returns by gross exposure and the other by net exposure. Walk through why the choice of denominator matters here and which convention you would default to.`,
    thinking: `Sharpe needs a return, and a return needs a base to divide dollar P&L by -- for a directional long-only book that base is unambiguous (your net investment), but a market-neutral book breaks the assumption that net notional is a meaningful denominator at all, since net is close to zero by design. Dividing the SAME dollar P&L by net notional (near zero) explodes the percentage return into something enormous and unstable; dividing by gross notional (the actual capital at risk across both legs) gives a return series on a sensible, stable scale that reflects how much exposure was actually deployed to generate that P&L. This isn't just a scaling convention -- it changes what number you're actually estimating precision on, and it is why gross-notional-scaled returns are the standard for market-neutral books, while net notional remains the right denominator for a directional book where net IS the capital actually at risk. Whichever convention you pick, the critical discipline is consistency: comparing your Sharpe to a peer's or a benchmark's is meaningless unless both sides agree on the same denominator.`,
    answer: `For a market-neutral book, net notional is close to zero by design, so scaling P&L by net exposure produces a wildly unstable, often nonsensical return series -- small P&L divided by a near-zero base explodes. Gross notional (total capital deployed across both the long and short legs) is the sensible, stable denominator for a market-neutral book's Sharpe, since it reflects the capital actually at risk. Directional long-only books use net notional instead, since net IS the capital at risk there. The number itself is meaningless without stating which convention was used -- always compare Sharpes computed the same way.`,
    python: `import pandas as pd
import numpy as np

# daily_pnl: dollar P&L series for the long-short book.
# gross: daily gross notional (sum of abs(long) + abs(short)).
# net: daily net notional (long minus short, near zero by design
#      for a market-neutral book).

ret_on_gross = daily_pnl / gross
ret_on_net = daily_pnl / net    # unstable -- net near zero

sharpe_gross = ret_on_gross.mean() / ret_on_gross.std() * np.sqrt(252)

# Net-notional Sharpe is included here only to demonstrate why
# it's the wrong choice for a market-neutral book -- watch how
# it behaves when net notional drifts near zero on some days:
sharpe_net = ret_on_net.mean() / ret_on_net.std() * np.sqrt(252)
near_zero_net_days = (net.abs() < net.abs().quantile(0.05)).sum()
# on those days, ret_on_net can spike to enormous magnitudes for
# perfectly ordinary P&L, inflating ret_on_net's own volatility
# in a way that has nothing to do with the strategy's real risk

print(round(sharpe_gross, 2), round(sharpe_net, 2))
# gross-based Sharpe is the one that's actually comparable across
# rebalance periods and against other market-neutral strategies`,
    trap: `Reporting a Sharpe without stating the denominator convention at all, and then comparing it directly to a benchmark or a peer fund's Sharpe that was computed on a different base. A 1.5 Sharpe on gross notional and a 1.5 Sharpe on net notional for a market-neutral book are not remotely the same claim about strategy quality -- always state (or ask) which exposure base a quoted Sharpe was scaled by before treating the number as comparable to anything else.`,
    followUp: `Your book isn't perfectly neutral -- it drifts to a small net long or short tilt over time depending on market conditions. Does that make net-notional-scaled Sharpe usable again? (Only partially -- as long as net notional stays reliably away from zero it stops exploding, but it now conflates the strategy's alpha with whatever the drifting net exposure happens to be capturing from market beta, so gross-notional scaling, alongside a separate net exposure or beta report, usually remains the cleaner choice.)`,
  },
  {
    id: "qr-analytics-20260928-capacity-vs-alpha-decay",
    module: "analytics",
    title: "Capacity-driven Sharpe decay vs genuine alpha decay",
    difficulty: "hard",
    question: `A strategy's live Sharpe has drifted down from 2.1 to 1.1 over three years, tracking almost exactly the period over which AUM allocated to it grew from $20M to $400M. Is this alpha decay -- the signal stopped working -- or something else, and how would you tell the difference?`,
    thinking: `Separate two very different failure modes that produce the identical symptom, a falling Sharpe. Alpha decay means the underlying predictive relationship weakened -- something an out-of-sample IC or rank-IC computed on a size-neutral basis (e.g. paper-traded at constant small size) would reveal directly. Capacity decay means the signal is exactly as predictive as ever, but executing it at larger size moves prices against you -- market impact and slippage eat a growing share of the same gross alpha as AUM scales, a pure execution-cost story, not a forecasting one. The diagnostic is to decompose realized Sharpe into a gross (pre-cost, or cost held fixed at the original small-size level) component and a net-of-actual-cost component tracked separately over time: gross Sharpe holding roughly flat while net Sharpe falls implicates capacity/cost, not the signal; both falling together implicates the signal itself. AUM and time are confounded here, both grew together, so the correlation alone can't distinguish the two -- only the cost decomposition can.`,
    answer: `The AUM growth and Sharpe decline being confounded in time means you can't tell from the timeline alone. Decompose: compute the same-period Sharpe at gross (pre-transaction-cost, or cost held fixed at the original small-size level) versus net of the strategy's actual realized costs at its current size. Gross Sharpe roughly flat while net Sharpe falls implicates capacity/market-impact decay -- the signal is fine, execution at scale is the problem. Gross Sharpe itself falling implicates genuine alpha decay -- the signal's predictive power eroded independent of size. The two call for opposite remedies: capacity decay says cap AUM or slow execution; alpha decay says the signal needs rework or retirement.`,
    trap: `Concluding "the signal stopped working" and retiring or rebuilding it, when the real fix was capping AUM or spreading execution over more time -- a capacity problem misdiagnosed as an alpha problem wastes research effort rebuilding something that was never broken, while a genuine alpha problem misdiagnosed as capacity just delays the inevitable at growing cost.`,
    followUp: `Even the "gross Sharpe held flat" diagnostic has a subtlety: gross of what cost assumption? If your gross-Sharpe calculation still uses a market-impact model that scales with size, you've smuggled some capacity effect back into what you're calling "gross." How do you construct a gross measure that's genuinely capacity-independent?`,
  },
  {
    id: "qr-analytics-20260929-trade-vs-mtm-pnl-reconciliation",
    module: "analytics",
    title: "Reconciling trade-based P&L against mark-to-market P&L to the penny",
    difficulty: "warmup",
    question: `Your tearsheet computes daily P&L two independent ways: trade-based (sum of realized P&L from each executed trade) and mark-to-market (change in position value using start- and end-of-day prices, plus cash flows). For a clean day with no data issues, should these two numbers match exactly, and what does it mean if they don't?`,
    thinking: `On a day with accurate prices and complete trade records, both methods are computing the same economic quantity from different accounting identities, so they should reconcile to (near) the penny -- mark-to-market P&L is just trade-based P&L re-derived from position value changes instead of individual fills. When they don't match, the gap itself is diagnostic: a consistent small drift suggests a stale or wrong closing price feeding the MTM leg; a gap that scales with trade count suggests missing or duplicated trades in the trade-based leg; a gap only on days with corporate actions suggests a dividend or split not being applied to one side but not the other. Treat the reconciliation as a standing production check, not a one-off audit -- a real trading desk runs this every single day precisely because a silent break in either P&L pipeline (a missed fill, a stale price) is exactly the kind of bug that erodes trust in every other number on the tearsheet.`,
    answer: `Yes -- on a clean day they should match to the penny, since they're two accounting identities for the same underlying economic P&L. A persistent mismatch points to a specific bug class: stale/wrong marks if the gap tracks price staleness, missing or duplicated fills if it tracks trade volume, or unapplied corporate actions if it only appears around ex-dates. Run this reconciliation as a daily automated check, not a manual spot-check.`,
    python: `# a single position across the day: start qty, one buy trade, end qty
start_qty = 1000
start_price = 185.00
end_price = 186.50
trade_qty = 200          # bought mid-day
trade_price = 186.00
end_qty = start_qty + trade_qty

# --- MTM leg: value change of what you held, plus value change on
# the new trade from execution price to close ---
mtm_pnl = (
    start_qty * (end_price - start_price)     # existing position re-marked
    + trade_qty * (end_price - trade_price)     # new shares, execution to close
)

# --- trade-based leg, computed independently: end-of-day value minus
# total cost basis reconstructed straight from the fills blotter ---
cost_basis = start_qty * start_price + trade_qty * trade_price
end_value = end_qty * end_price
trade_based_pnl = end_value - cost_basis

reconciliation_gap = mtm_pnl - trade_based_pnl
assert abs(reconciliation_gap) < 1e-9, "P&L break: check prices and fills"
# gap == 0.0 here (clean day); in production, run this per name, per
# day, and alert instead of asserting when the gap breaches a tolerance`,
    trap: `Building the two P&L legs off pipelines that secretly share the same buggy input (e.g. both read the same wrong closing price), which reconciles perfectly while hiding the underlying error -- reconciliation catches divergence between the two methods, not a bug common to both.`,
  },
  {
    id: "qr-analytics-20260930-futures-pnl-decomposition",
    module: "analytics",
    title: "Decomposing futures P&L into price return, roll yield, and collateral return",
    difficulty: "core",
    question: `Your tearsheet for a commodity futures overlay strategy reports "return" as simply the front-month contract's price change. A PM asks why the strategy's realized P&L doesn't match that price-return number even when directionally right. What components of futures P&L is the price-return number missing, and how do you decompose it correctly?`,
    thinking: `A futures position's economic return has at least three separate sources, and price change alone captures only one of them. First, price return: the change in the contract's own price, the piece everyone thinks of. Second, roll yield: because futures contracts expire, staying in the trade means periodically selling the expiring contract and buying the next one out, and if the curve is in contango (further-dated contracts priced higher) that roll costs you money even with zero net price movement, while backwardation (further-dated contracts priced lower) pays you to roll -- roll yield can dominate total return over a full contango or backwardation regime, independent of any directional call. Third, collateral return: futures are mostly unfunded, so the notional you're not putting up as margin typically earns the risk-free rate on posted collateral, a real, positive contribution to a fully-collateralized futures position's total return that a bare price-change number omits entirely. Treating "price return" as "the return" silently drops two of three components, which is exactly the gap the PM is noticing.`,
    answer: `Futures total return decomposes into three pieces: price return (the contract's own price change), roll yield (the cost or benefit of rolling the expiring contract into the next one, negative in contango, positive in backwardation), and collateral return (the risk-free yield earned on posted margin, since futures are largely unfunded). A tearsheet reporting only price change silently omits roll and collateral, which can each be as large as the price-return component over a full regime -- decompose and report all three separately so P&L differences from the naive price-return number are explainable rather than mysterious.`,
    python: `# two consecutive contract legs around a monthly roll, plus collateral
front_price_start = 78.20     # near-month contract, start of month
front_price_end = 79.10       # near-month contract, just before roll
next_price_at_roll = 79.55    # next-month contract, priced HIGHER --
                               # contango, so rolling costs money here
roll_month_end_price = 80.00  # the (now-front) contract, month end

collateral_rate_monthly = 0.004   # ~4.8% annualized, one month's worth

price_return = (front_price_end - front_price_start) / front_price_start

# roll yield: selling the expiring contract, buying the next one,
# at a WORSE price purely because of the curve shape (contango) --
# this cost exists even if spot price never moves at all
roll_yield = (front_price_end - next_price_at_roll) / front_price_start

# continuing price return in the new front contract after rolling
post_roll_return = (roll_month_end_price - next_price_at_roll) / next_price_at_roll

collateral_return = collateral_rate_monthly   # earned regardless of direction

total_return = price_return + roll_yield + post_roll_return + collateral_return
# reporting only "price_return" would badly understate this month's
# real economic return by omitting a positive collateral component
# and mischaracterizing the roll cost as part of "price" instead`,
    trap: `Reporting a futures strategy's return as pure price change and then trying to explain any gap versus realized P&L as "slippage" or "a data error." Most of the gap is usually structural -- roll yield and collateral return -- not execution noise, and lumping it into a generic cost bucket hides a real, decomposable, and often forecastable source of return.`,
    followUp: `Your strategy is long a contango-heavy commodity and short a backwardated one, both via futures. Does netting the two roll yields together in a single "strategy roll yield" number lose anything a PM would want to see separately? (Yes -- netting hides that one leg is structurally bleeding roll yield every month while the other is structurally earning it, which matters for understanding whether the strategy's P&L is coming from genuine spread views or just riding the curve shape on one side.)`,
  },
  {
    id: "qr-analytics-20261001-deflated-sharpe-ratio",
    module: "analytics",
    title: "Deflated Sharpe Ratio: discounting a backtested Sharpe for the number of trials and non-normal return moments",
    difficulty: "warmup",
    question: `A researcher reports a backtested Sharpe ratio of 2.1 for their best strategy. You find out they actually tried 80 different signal variations before landing on this one, and the strategy's returns are notably skewed and fat-tailed, not close to normal. Should you trust the 2.1 Sharpe at face value, and if not, what adjustment accounts for both problems at once?`,
    thinking: `Two separate problems are stacked here, and they compound rather than cancel. First, trying 80 variations and reporting only the best one is a multiple-testing problem: even if every variation were pure noise with zero true skill, the MAXIMUM observed Sharpe across 80 random trials is expected to be comfortably positive just from the luck of the best draw, so the single best-of-80 number overstates how good the UNDERLYING strategy actually is. Second, the standard Sharpe ratio's own distribution and standard error assume normally distributed returns; real strategy returns with skew and excess kurtosis have a sampling distribution for the Sharpe estimate that's wider (less reliable) than the normal-theory formula assumes, so even a single honest Sharpe estimate from skewed, fat-tailed returns carries more uncertainty than it looks like on the surface. The Deflated Sharpe Ratio (Bailey and Lopez de Prado) addresses both in one framework: it computes the probability that the observed Sharpe is genuinely above zero after (a) adjusting the Sharpe's standard error for the return series's actual skewness and kurtosis, and (b) raising the bar for "significant" based on the expected maximum Sharpe you'd see by chance across however many independent trials were actually run.`,
    answer: `No -- the raw 2.1 is inflated by two compounding effects: reporting the best of 80 trials means the number benefits from selection bias (the expected best-of-many Sharpe is positive even under pure noise), and the normal-theory Sharpe standard error understates uncertainty when returns are skewed and fat-tailed. The Deflated Sharpe Ratio corrects for both at once -- it computes the probability the true Sharpe exceeds zero after inflating the standard error for the series's actual skew/kurtosis and raising the bar for significance based on the number of trials actually run, giving an honest post-selection confidence level rather than a single inflated point estimate.`,
    python: `import numpy as np
from scipy import stats

returns = np.random.default_rng(1).standard_t(df=4, size=1000) * 0.01 + 0.0008
sharpe_hat = returns.mean() / returns.std(ddof=1)
n = len(returns)
skew = stats.skew(returns)
kurt = stats.kurtosis(returns, fisher=False)  # non-excess kurtosis (normal = 3)

# variance of the Sharpe estimator, adjusted for skew/kurtosis
# (reduces to the normal-theory 1/n only when skew=0, kurt=3)
sr_variance = (1 - skew * sharpe_hat + (kurt - 1) / 4 * sharpe_hat ** 2) / n

n_trials = 80
# expected maximum Sharpe across n_trials independent noise draws --
# the benchmark you must beat, not zero, given how many were tried
euler_gamma = 0.5772
expected_max_sr = (
    np.sqrt(sr_variance) * (
        (1 - euler_gamma) * stats.norm.ppf(1 - 1 / n_trials)
        + euler_gamma * stats.norm.ppf(1 - 1 / (n_trials * np.e))
    )
)

dsr = stats.norm.cdf((sharpe_hat - expected_max_sr) / np.sqrt(sr_variance))
print(round(sharpe_hat, 2), round(expected_max_sr, 2), round(dsr, 3))
# dsr is the probability the TRUE Sharpe exceeds zero, after
# penalizing both for 80 trials and for non-normal return moments`,
    trap: `Treating "I only ever report the single best result" as if it avoids the multiple-testing problem because only one number ever gets shown. The selection happened upstream, during the 80 trials, whether or not the other 79 numbers are ever disclosed -- the deflation has to account for every trial actually run, not just the ones written up.`,
    followUp: `Your colleague suggests simply using a Bonferroni-corrected significance threshold instead of the full Deflated Sharpe Ratio. What does that simpler approach miss? (Bonferroni corrects for the number of trials but still assumes a normal-theory standard error for each individual Sharpe estimate, so it does nothing about the skew/fat-tail problem -- it fixes one of the two compounding issues and leaves the other one silently in place.)`,
  },
  {
    id: "qr-analytics-20261002-historical-vs-parametric-var",
    module: "analytics",
    title: "Historical simulation VaR vs parametric VaR when returns have fat tails",
    difficulty: "warmup",
    question: `Your risk team computes daily VaR two ways for the same book: parametric VaR assumes returns are normally distributed and uses the book's estimated mean and standard deviation directly in a closed-form formula; historical simulation VaR instead takes the actual historical daily P&L outcomes and reads off the empirical percentile directly, no normality assumed. On a book with a history including a few sharp crash days, the two methods disagree substantially. Which one do you trust more, and why?`,
    thinking: `The comparison comes down to one assumption: does the book's return distribution actually look like a bell curve, or does it have fatter tails than normal -- real financial return series almost always do, because extreme moves happen far more often than a normal distribution would predict. Parametric VaR only ever uses two numbers, the mean and the standard deviation, to describe the entire shape of the distribution, so it is mathematically blind to any fat-tail risk beyond what those two numbers capture; it effectively extrapolates a smooth bell curve into the tail even if the real tail is much heavier. Historical simulation instead reads the ACTUAL worst days that happened, so if a sharp crash is in your sample window, it directly shows up in the empirical percentile with no distributional assumption required. The real limitation of historical sim is the flip side: it only knows about scenarios already in your sample -- if your lookback window happens to be quiet, historical sim will understate risk just as badly, in the other direction, with equal confidence.`,
    answer: `Trust historical simulation more when you suspect fat tails, which real return series almost always have -- parametric VaR compresses the entire distribution's shape into just a mean and a standard deviation, so it's structurally blind to fat-tail risk beyond what those two numbers imply, and will understate the true loss at extreme percentiles. Historical sim reads the actual empirical percentile, so a real crash day in your sample shows up directly with no distributional assumption. Its own weakness: it only knows what's in the lookback window, so a quiet-history sample understates risk by the same amount in the opposite direction -- neither method is unconditionally right, so sanity-check one against the other.`,
    python: `import numpy as np
from scipy import stats

rng = np.random.default_rng(7)
# simulate a return series: mostly normal days, with a few fat-tail crash days
normal_days = rng.normal(0, 0.01, 950)
crash_days = rng.normal(-0.08, 0.02, 50)   # rare, much larger negative moves
daily_pnl_pct = np.concatenate([normal_days, crash_days])

mean, std = daily_pnl_pct.mean(), daily_pnl_pct.std()

# parametric VaR: assumes normality, uses ONLY mean and std
var_95_parametric = -(mean + stats.norm.ppf(0.05) * std)

# historical VaR: reads the actual empirical 5th percentile, no shape assumed
var_95_historical = -np.percentile(daily_pnl_pct, 5)

print(round(var_95_parametric, 4), round(var_95_historical, 4))
# historical VaR comes out noticeably LARGER -- it directly captures the
# crash days' weight in the tail; parametric VaR smooths them away into
# a thin normal tail that understates how bad the 5th percentile really is`,
    trap: `Treating the parametric method as "more rigorous" because it has a closed-form formula and a named distributional assumption. The formula's rigor is irrelevant if its core assumption -- normality -- is wrong for the data; a simpler, assumption-free empirical read of history is often the more honest number precisely when the underlying process is non-normal.`,
    followUp: `Your historical simulation window is only the last 250 days, and it happens to contain zero crash days. What does that do to your historical VaR estimate, and how would you guard against mistaking a quiet sample for a genuinely safe book? (It understates risk just as badly as parametric VaR did in the fat-tail case, but silently -- the fix is a longer lookback spanning at least one stress period, or supplementing with stress-test/scenario VaR using crash days from other assets or periods, rather than trusting a short, possibly-lucky empirical window alone.)`,
  },
  {
    id: "qr-analytics-20261003-brinson-attribution-allocation-selection",
    module: "analytics",
    title: "Brinson attribution: splitting active return into allocation and selection effects",
    difficulty: "core",
    question: `Your portfolio beat its benchmark by 150 basis points last quarter. The PM wants to know how much of that came from overweighting the right SECTORS versus picking the right STOCKS within sectors. How do you decompose it?`,
    thinking: `This is the classic Brinson attribution setup, and the key move is to construct hypothetical combinations that isolate each effect by holding one dimension fixed at the benchmark's value. The allocation effect asks: if you'd held the benchmark's own stock picks within each sector but YOUR sector weights, how much outperformance comes purely from over- or underweighting sectors? That's (your sector weight minus benchmark sector weight) times the benchmark's sector return, summed across sectors. The selection effect asks the mirror question: holding the benchmark's sector weights fixed, how much comes from picking better stocks WITHIN each sector -- the benchmark's sector weight times (your sector return minus the benchmark's sector return). There's also a small interaction term capturing the part that's neither pure allocation nor pure selection: being overweight a sector AND picking better stocks within it simultaneously, a cross effect a two-way split can't cleanly assign to either bucket alone.`,
    answer: `Decompose active return into three pieces per sector: allocation effect, (your sector weight minus benchmark weight) times the benchmark's sector return -- did you overweight sectors that did well, independent of stock picking; selection effect, the benchmark's sector weight times (your sector return minus the benchmark's sector return) -- did you pick better stocks within each sector; and an interaction term, (your weight minus benchmark weight) times (your sector return minus benchmark sector return), capturing doing both at once. Summed across sectors, the three effects reconstruct the total 150bp active return exactly.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector":  ["Tech", "Energy", "Healthcare"],
    "w_port":  [0.50, 0.10, 0.40],    # your sector weights
    "w_bench": [0.35, 0.20, 0.45],    # benchmark sector weights
    "r_port":  [0.08, -0.02, 0.05],   # your sector-level return
    "r_bench": [0.07, -0.04, 0.04],   # benchmark sector-level return
})

df["allocation"] = (df["w_port"] - df["w_bench"]) * df["r_bench"]
df["selection"] = df["w_bench"] * (df["r_port"] - df["r_bench"])
df["interaction"] = (df["w_port"] - df["w_bench"]) * (df["r_port"] - df["r_bench"])

total_active = (df["allocation"] + df["selection"] + df["interaction"]).sum()
bench_total = (df["w_bench"] * df["r_bench"]).sum()
port_total = (df["w_port"] * df["r_port"]).sum()

print(df[["sector", "allocation", "selection", "interaction"]].round(4))
print(f"reconstructed active return: {total_active:.4f}")
print(f"actual active return (port - bench): {port_total - bench_total:.4f}")
# the three effects sum to EXACTLY the actual active return`,
    trap: `Folding the interaction term into either allocation or selection to produce a cleaner two-bucket story for a PM presentation. That makes the arithmetic no longer reconstruct the true active return exactly, and worse, it silently attributes credit for a joint bet (overweighting a sector you were ALSO better at picking within) entirely to one skill, overstating either your allocation or your selection ability.`,
    followUp: `Your benchmark and portfolio sector classifications don't quite match -- a stock your vendor tags "Tech" the benchmark provider tags "Communication Services." What does a sector classification mismatch do to each of the three attribution terms, and why is it worse than it sounds?`,
  },
  {
    id: "qr-analytics-20261004-sharpe-bridge-return-vol-effect",
    module: "analytics",
    title: "Bridging a Sharpe ratio from one period to the next: return effect vs volatility effect",
    difficulty: "warmup",
    question: `Last quarter's annualized Sharpe was 1.4; this quarter it dropped to 0.75. A PM asks you to explain the drop in one sentence beyond "returns were worse." How do you decompose the change in Sharpe into how much came from weaker returns versus how much came from higher volatility?`,
    thinking: `Sharpe is a ratio, so a change in it is driven by changes in both its numerator (excess return) and denominator (volatility), and the two don't contribute equally just because they're both "worse" -- you want to isolate each effect the way a performance-attribution bridge isolates a price effect from an FX effect. A clean way to do it: compute what Sharpe WOULD have been this quarter if volatility had stayed at last quarter's level (isolating the pure return effect), then take the remaining gap between that hypothetical and the actual new Sharpe as the pure volatility effect. Because you're holding vol fixed at the OLD level for the first step, the two pieces telescope and sum exactly back to the real change -- but that exactness is specific to the order you picked; computing the volatility effect first (holding return fixed at the NEW level) gives a slightly different split, the same order-dependence that shows up in Brinson-style attribution bridges.`,
    answer: `Hold volatility fixed at last period's level and recompute Sharpe using only this period's return -- that isolates the return effect. The remaining gap between that hypothetical Sharpe and the actual new Sharpe is the volatility effect, and the two pieces sum exactly back to the real change. The split is order-dependent (fixing vol at the old vs. new level gives a slightly different breakdown), but either way it tells the PM whether the drop came mostly from weaker returns, mostly from a rougher ride, or a mix of both, instead of just restating the two headline numbers.`,
    python: `r_old, vol_old = 0.14, 0.10   # last quarter, annualized
r_new, vol_new = 0.09, 0.12   # this quarter, annualized

sharpe_old = r_old / vol_old
sharpe_new = r_new / vol_new

# isolate the return effect: hold vol at last period's level, swap in this period's return
sharpe_return_effect_only = r_new / vol_old
return_effect = sharpe_return_effect_only - sharpe_old

# whatever's left over, from vol moving from vol_old to vol_new, is the vol effect
vol_effect = sharpe_new - sharpe_return_effect_only

print(f"old Sharpe: {sharpe_old:.2f}  ->  new Sharpe: {sharpe_new:.2f}")
print(f"return effect: {return_effect:+.2f}")
print(f"vol effect:    {vol_effect:+.2f}")
print(f"sum vs actual change: {return_effect + vol_effect:+.2f} vs {sharpe_new - sharpe_old:+.2f}")
# the two effects sum EXACTLY to the real change -- no residual left unexplained`,
    trap: `Reporting the drop as "Sharpe went from 1.4 to 0.75" without decomposing it. Two very different books -- one that got genuinely worse at generating returns, one that got choppier but made similar money -- can land on very different mixes of return effect and volatility effect, and the PM needs to know which story they're actually looking at.`,
  },
  {
    id: "qr-analytics-20261005-active-return-not-cagr-difference",
    module: "analytics",
    title: "Active return over a multi-year horizon isn't portfolio CAGR minus benchmark CAGR",
    difficulty: "warmup",
    question: `A PM asks for "our active return since inception" and a junior analyst reports portfolio CAGR minus benchmark CAGR over the three-year period. Is subtracting the two compounded annual growth rates the right way to measure cumulative active return, and if not, what should they compute instead?`,
    thinking: `CAGR is already a geometric, compounding quantity -- it's the single constant annual rate that would compound to the actual multi-year total return -- and subtracting two compounding rates doesn't give you a quantity that itself compounds to anything meaningful, because compounding is multiplicative, not additive, and the gap between two different compounding paths depends on the ORDER and SIZE of each period's return, not just their annualized endpoints. The honest way to measure true cumulative active performance is to compound each period's ACTIVE return (portfolio return minus benchmark return, each period) over the full horizon, which correctly captures how a period of outperformance compounds on top of (or is eroded by) a period of underperformance. The CAGR-difference approximation is reasonably close when both series have low volatility and similar paths, but it can diverge meaningfully when either series is volatile, because CAGR itself understates a volatile series' arithmetic average return (volatility drag) in a way that doesn't cancel cleanly between portfolio and benchmark.`,
    answer: `No -- subtracting two CAGRs doesn't equal compounding the period-by-period active returns, because compounding is multiplicative and CAGR is already a compressed single-rate summary that loses the path. The correct approach is to compute each period's active return (portfolio minus benchmark, same period) and compound THOSE over the full horizon. The CAGR-difference shortcut is a reasonable approximation only when both series are low-volatility with similar paths; it can diverge meaningfully once either series is volatile, since volatility drag affects each series' CAGR differently and doesn't cancel between them.`,
    python: `import pandas as pd

port_returns = pd.Series([0.08, -0.15, 0.25, 0.05, -0.10, 0.20])   # volatile path
bench_returns = pd.Series([0.05, -0.05, 0.08, 0.04, -0.03, 0.07])  # calmer path

port_cagr = (1 + port_returns).prod() ** (1 / len(port_returns)) - 1
bench_cagr = (1 + bench_returns).prod() ** (1 / len(bench_returns)) - 1
wrong_active = port_cagr - bench_cagr
print(f"CAGR-difference 'active return':      {wrong_active:.4f}")

# RIGHT: compound each period's own active return over the full horizon
active_returns = port_returns - bench_returns
compounded_active_total = (1 + active_returns).prod() - 1
correct_cagr_active = (1 + compounded_active_total) ** (1 / len(active_returns)) - 1
print(f"true compounded active return (total): {compounded_active_total:.4f}")
print(f"true active CAGR:                      {correct_cagr_active:.4f}")
# the two measures of "active return" disagree once the paths are volatile enough`,
    trap: `Treating CAGR as if it were just an average return that's safe to add and subtract across series. CAGR is a GEOMETRIC summary of a specific, already-realized path, and two different paths can have very different geometric-vs-arithmetic gaps (volatility drag), so differencing their CAGRs silently bakes in a mismatch that has nothing to do with genuine active performance.`,
    followUp: `If the PM instead wants active return reported as an ANNUALIZED figure for a clean multi-year headline number, should that annualization be done on the compounded active-return series directly, or by annualizing portfolio and benchmark separately and then subtracting?`,
  },
  {
    id: "qr-analytics-20261006-sortino-vs-sharpe-asymmetric-returns",
    module: "analytics",
    title: "Sortino ratio vs Sharpe: why penalizing only downside volatility matters for an options-selling strategy",
    difficulty: "warmup",
    question: `A short-volatility options-selling strategy has a Sharpe ratio of 1.2, but its return distribution is heavily asymmetric: frequent small gains from collected premium, with rare large losses when the underlying gaps. A colleague argues Sharpe understates how risky this strategy really is, and prefers the Sortino ratio. What does Sortino actually change about the risk measure, and does it support or undercut the colleague's worry?`,
    thinking: `Sharpe's denominator is total standard deviation, which treats upside and downside deviations from the mean symmetrically -- a strategy with lots of small positive surprises and a strategy with lots of small negative surprises of the same magnitude get penalized identically by std, even though only one of those returns profiles is something an investor actually dislikes. Sortino instead uses DOWNSIDE deviation only (the standard deviation of returns below some threshold, often zero or the risk-free rate), explicitly not penalizing the upside volatility at all. For a short-vol strategy specifically, the return profile is the mirror image of the usual worry about Sortino overstating a strategy's appeal: Sortino's numerator and downside-only denominator can actually look BETTER than Sharpe's for a strategy with frequent small gains, because the frequent small gains barely touch the downside-deviation calculation at all, which would make Sortino alone UNDERSTATE this specific strategy's risk if used in isolation, not reveal a hidden risk the way it does for more typical asymmetric strategies. The real flaw in this strategy isn't something either single summary ratio captures well -- it's tail risk (rare, large losses), which neither Sharpe nor Sortino is designed to measure; something like a drawdown measure, a tail-risk statistic (CVaR/expected shortfall), or explicit scenario stress testing is the right tool, not a choice between these two ratios.`,
    answer: `Sortino only penalizes downside deviation, ignoring upside volatility entirely, versus Sharpe's symmetric treatment of both. For THIS specific strategy -- frequent small gains, rare large losses -- that actually makes Sortino look relatively BETTER than Sharpe, not worse, since the frequent gains barely affect the downside-only denominator. The colleague's actual worry (rare catastrophic losses) is a tail-risk problem that neither Sharpe nor Sortino is built to capture -- the right tools are something like expected shortfall / CVaR or explicit drawdown and stress-scenario analysis, not switching between these two ratios.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(6)
n = 2000
# frequent small gains (premium collection), rare large losses (gap risk)
gains = rng.normal(0.003, 0.004, n)
is_blowup = rng.random(n) < 0.01
losses = np.where(is_blowup, rng.normal(-0.15, 0.05, n), 0.0)
returns = pd.Series(np.where(is_blowup, losses, gains))

sharpe = returns.mean() / returns.std() * np.sqrt(252)

downside = returns[returns < 0]
downside_dev = np.sqrt((downside ** 2).sum() / len(returns))  # zero-filled denominator convention
sortino = returns.mean() / downside_dev * np.sqrt(252)

print(f"Sharpe:  {sharpe:.2f}")
print(f"Sortino: {sortino:.2f}")
# Sortino can come out HIGHER here -- the frequent small gains barely touch
# the downside-only denominator, so this ratio alone understates the tail risk

cvar_5pct = returns[returns <= returns.quantile(0.05)].mean()
print(f"5% CVaR (expected shortfall): {cvar_5pct:.3%}")
# THIS is the number that actually surfaces the colleague's real concern`,
    trap: `Assuming Sortino is always the "more conservative" or "more honest" risk-adjusted ratio because it's often pitched that way for generic asymmetric-return strategies. For a strategy whose asymmetry runs the OPPOSITE direction (frequent small gains, rare large losses, rather than frequent small losses with rare large gains), Sortino can look better than Sharpe, not worse -- the direction of the effect depends entirely on which side of the distribution has the fat tail.`,
    followUp: `If you had to defend using Sharpe, Sortino, or neither as the single headline risk-adjusted metric for allocating capital to this specific strategy versus a smooth, symmetric-return strategy, which would you pick and what would you insist on reporting alongside it?`,
  },
  {
    id: "qr-analytics-20261007-beta-frequency-mismatch",
    module: "analytics",
    title: "Beta estimation breaks when your asset and benchmark return frequencies don't match",
    difficulty: "core",
    question: `You want your strategy's beta to the S&P 500. Your strategy only rebalances and marks P&L monthly, but you have the S&P 500's daily closes. A teammate resamples the index to monthly too, then regresses strategy returns on index returns. Is matching the frequency enough, or is there a subtler issue in how the monthly benchmark return gets computed?`,
    thinking: `Matching frequency (both monthly) is necessary but not sufficient -- you also need matching WINDOW ALIGNMENT, the exact same start and end dates for each period, not just "some month." Downsampling daily closes to calendar month-ends gives calendar-month returns; if the strategy's actual rebalance dates don't land on month-ends, you're regressing calendar-month index returns against strategy returns measured over an offset window. That mismatch shows up as attenuation -- a beta biased toward zero -- because part of what should count as "the same period's" co-movement actually falls into the adjacent measured window on one side but not the other, diluting the correlation like added noise. Fix it by resampling the benchmark using the strategy's own period boundaries, computed from the daily series, rather than a generic calendar-month convention.`,
    answer: `Matching frequency alone isn't enough -- you need the benchmark's return windows to start and end on the SAME dates as the strategy's actual rebalance periods, not generic calendar month-ends. If they're offset, part of the true co-movement falls into the wrong side of each window, which attenuates the beta estimate toward zero rather than biasing it in some other obvious direction. Build the benchmark's monthly return series from the daily closes using the strategy's own period boundaries, then regress -- a calendar-month resample is only correct if the strategy happens to rebalance on calendar month-ends.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2024-01-01", periods=500, freq="B")
spx_close = pd.Series(100 * np.cumprod(1 + rng.normal(0.0003, 0.01, len(dates))), index=dates)

# strategy rebalances on the 15th of each month, NOT calendar month-end
rebalance_dates = pd.date_range("2024-01-15", periods=16, freq="MS") + pd.Timedelta(days=14)
rebalance_dates = rebalance_dates[rebalance_dates <= dates[-1]]
strat_ret = pd.Series(rng.normal(0.004, 0.02, len(rebalance_dates) - 1),
                       index=rebalance_dates[1:])

# WRONG: resample benchmark to generic calendar month-end, ignoring the 15th cutoff
spx_calendar_monthly = spx_close.resample("ME").last().pct_change().dropna()
aligned_wrong = spx_calendar_monthly.reindex(strat_ret.index, method="nearest")

# RIGHT: resample the benchmark using the STRATEGY's own period boundaries
spx_on_strategy_dates = spx_close.reindex(rebalance_dates, method="ffill")
spx_matched = spx_on_strategy_dates.pct_change().dropna()

beta_wrong = np.polyfit(aligned_wrong, strat_ret, 1)[0]
beta_right = np.polyfit(spx_matched, strat_ret, 1)[0]
print("beta (calendar-month mismatch):", beta_wrong)
print("beta (aligned to rebalance dates):", beta_right)`,
    trap: `Confirming the fix by checking that both series are now "monthly" (same number of rows, same frequency string) and stopping there. Row count and frequency label matching says nothing about whether the two series' period boundaries actually line up -- that requires checking the actual index values, not just the inferred frequency.`,
    followUp: `Your strategy's rebalance dates themselves drift over time because they're tied to a signal construction lag that sometimes slips a few business days. Does that non-fixed misalignment make the attenuation worse, better, or just different in kind compared to a fixed, constant offset?`,
  },
  {
    id: "qr-analytics-20261008-treynor-ratio-systematic-risk-only",
    module: "analytics",
    title: "Treynor ratio: dividing by beta instead of total volatility",
    difficulty: "warmup",
    question: `Sharpe divides excess return by total volatility. The Treynor ratio instead divides excess return by beta. When would you reach for Treynor over Sharpe, and what is it assuming about the portfolio being evaluated?`,
    thinking: `Sharpe's denominator (total standard deviation) penalizes ALL volatility, systematic and idiosyncratic alike, which makes sense for a standalone portfolio where total risk is what the holder actually bears. Treynor's denominator (beta) only penalizes SYSTEMATIC risk, which makes sense only when idiosyncratic risk is assumed to be diversified away elsewhere -- the right lens for evaluating one sleeve or manager inside a much larger, already-diversified book, where what matters to the allocator is how much market exposure they're buying per unit of excess return, not how volatile that one sleeve looks in isolation. Using Treynor on a standalone, concentrated strategy with lots of idiosyncratic risk would reward it for having low beta even if its idiosyncratic risk is enormous, which is backwards if nothing else in the book is actually offsetting that risk.`,
    answer: `Treynor only penalizes systematic (beta) risk, which is the right lens when evaluating one sleeve inside a larger, already-diversified allocation -- the allocator cares about market exposure bought per unit of excess return, since idiosyncratic risk is assumed to wash out across the rest of the book. Sharpe penalizes total volatility and is the right lens for a standalone portfolio where nothing else offsets idiosyncratic risk. Using Treynor on a concentrated standalone strategy rewards low beta even if its idiosyncratic risk is huge, which is backwards if there's no broader book to diversify it away.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 500
mkt_ret = rng.normal(0.0004, 0.01, n)
rf = 0.00008

# sleeve A: low beta, but large IDIOSYNCRATIC risk -- not actually diversified by anything
beta_a = 0.2
sleeve_a = beta_a * mkt_ret + rng.normal(0.0003, 0.03, n)   # big idiosyncratic noise term

# sleeve B: higher beta, but small idiosyncratic risk
beta_b = 0.8
sleeve_b = beta_b * mkt_ret + rng.normal(0.0002, 0.005, n)

def sharpe(r, rf):
    excess = r - rf
    return excess.mean() / excess.std() * np.sqrt(252)

def treynor(r, rf, beta):
    excess = r - rf
    return excess.mean() / beta * 252   # annualize the excess-return numerator only

print(f"Sleeve A -- Sharpe: {sharpe(sleeve_a, rf):.2f}  Treynor: {treynor(sleeve_a, rf, beta_a):.4f}")
print(f"Sleeve B -- Sharpe: {sharpe(sleeve_b, rf):.2f}  Treynor: {treynor(sleeve_b, rf, beta_b):.4f}")
# Treynor can favor A (low beta) despite A's Sharpe being worse (high idiosyncratic noise) --
# the right read depends entirely on whether A's idiosyncratic risk gets diversified elsewhere`,
    trap: `Reporting the Treynor ratio as a universal "better" risk-adjusted metric because it's beta-based and "beta is what CAPM says matters." For a standalone strategy or a book with real concentration risk, ignoring idiosyncratic volatility entirely can make a genuinely risky sleeve look attractive purely because its systematic exposure happens to be small.`,
    followUp: `If a sleeve's beta is estimated with a lot of noise (short history, unstable rolling beta), how does that estimation error in the DENOMINATOR distort the Treynor ratio compared to how return-estimation noise affects Sharpe's denominator?`,
  },
  {
    id: "qr-analytics-20261009-grs-joint-alpha-test",
    module: "analytics",
    title: "GRS test: jointly testing whether an entire set of strategies' alphas are all zero, not eyeballing each one's t-stat",
    difficulty: "hard",
    question: `You've built 15 sector-neutral sub-strategies, each with its own CAPM alpha regression against the market. Individually, three of the fifteen show a significant alpha t-stat at the 5% level. A skeptical PM asks: "with 15 tries, wouldn't you expect about one false positive by chance alone -- how do I know these three are real and not just noise?" What's the right joint test here, rather than re-running multiple-testing corrections on the individual t-stats one more time?`,
    thinking: `Multiple-testing corrections like Bonferroni or Benjamini-Hochberg are built for exactly the PM's framing -- controlling the false-positive rate across many separate tests -- but they test each alpha's significance one at a time, adjusted for how many tries there were; they don't ask the single joint question that's actually most informative here: are ALL fifteen alphas simultaneously zero, as a group? The Gibbons-Ross-Shanken (GRS) test answers precisely that, by comparing the full vector of estimated alphas against the covariance structure of the regression residuals in one F-statistic, testing the null that every alpha in the set is jointly zero against the alternative that at least one genuinely isn't. The key insight the PM's framing misses: GRS doesn't need you to decide WHICH three alphas are real first -- it tests the whole 15-strategy system at once, and because it accounts for how correlated the strategies' residuals are with each other (sector-neutral sub-strategies sharing systematic risk likely have correlated residuals), it's a materially different, more efficient use of the same data than stacking 15 separate corrected t-tests, which implicitly treat the residuals as independent.`,
    answer: `Multiple-testing corrections adjust each alpha's own significance for how many tries there were, but they still test each strategy one at a time. The GRS test instead asks the single joint question directly -- are all 15 alphas simultaneously zero as a group -- using one F-statistic built from the full alpha vector and the covariance of the regression residuals across strategies, which also properly accounts for correlation between the sub-strategies' residuals rather than assuming independence. Run GRS on the full set first: if it rejects the joint null, that's stronger, more efficient evidence something real is in there than three individually-corrected t-stats, and it doesn't require picking which three to trust in advance.`,
    python: `import numpy as np

rng = np.random.default_rng(3)
n_obs, n_strats = 500, 15

# simulate 15 strategies' excess returns regressed on one market factor;
# true alphas are mostly zero, three genuinely have a small positive edge
true_alpha = np.zeros(n_strats)
true_alpha[[2, 7, 11]] = 0.0003   # three genuinely non-zero, in daily terms
market = rng.normal(0.0004, 0.01, n_obs)
betas = rng.uniform(0.6, 1.1, n_strats)
resid_cov = 0.0001 * (np.eye(n_strats) * 0.8 + 0.2)   # correlated residuals
residuals = rng.multivariate_normal(np.zeros(n_strats), resid_cov, n_obs)
excess_ret = true_alpha + np.outer(market, betas) + residuals

alpha_hat = excess_ret.mean(axis=0) - betas * market.mean()
sigma_hat = np.cov(excess_ret - np.outer(market, betas), rowvar=False)
mkt_var = market.var(ddof=1)
mkt_mean = market.mean()

# GRS F-statistic: joint test that the whole alpha vector is zero
T, N = n_obs, n_strats
grs_stat = ((T - N - 1) / N) / (1 + (mkt_mean ** 2) / mkt_var) * \\
    (alpha_hat @ np.linalg.inv(sigma_hat) @ alpha_hat)
print("GRS F-statistic:", round(grs_stat, 3), "  (df:", N, ",", T - N - 1, ")")`,
    trap: `Treating "3 of 15 significant at 5%" as already roughly consistent with pure chance (0.05 * 15 is about 1, so 3 "feels high but not crazy") and stopping the analysis there with a gut-feel comparison. That intuition ignores both the correlation between the strategies' residuals, which changes how surprising 3-of-15 actually is, and the fact that a joint test uses strictly more information (the full covariance structure) than counting how many individual p-values cleared a threshold.`,
    followUp: `GRS assumes the regression residuals are jointly normal and homoskedastic across time. If the strategies' residuals are actually fat-tailed, as daily equity residuals often are, which direction does that bias the GRS test's rejection rate, and what would you use instead?`,
  },
  {
    id: "qr-analytics-20261010-gain-to-pain-ratio",
    module: "analytics",
    title: "Gain-to-Pain ratio: a smoother alternative to Sharpe for lumpy P&L",
    difficulty: "warmup",
    question: `A strategy trades infrequently -- long stretches of flat P&L punctuated by occasional big moves -- and its Sharpe ratio swings wildly depending on the exact sample window because the standard deviation is dominated by just a few days. A risk manager mentions the Gain-to-Pain ratio instead. What is it, and why might it behave better here?`,
    thinking: `Sharpe's denominator is the standard deviation of ALL returns, so with mostly-zero days and a few large ones, that denominator is almost entirely determined by whichever few extreme days happen to fall inside your sample window -- add or drop one of them and the ratio swings hard. Gain-to-Pain instead divides the sum of all returns by the sum of the ABSOLUTE VALUE of only the negative returns -- it never squares anything, so a single large loss contributes proportionally to the denominator rather than quadratically the way it would in a variance calculation. That makes it less sensitive to exactly how many extreme days you happen to have sampled, and directly interpretable: a Gain-to-Pain of 2 literally means total gains are twice total losses, no normality or symmetry assumption required. The tradeoff is it says nothing about volatility or smoothness of the equity curve directly, so pair it with a drawdown-based risk metric rather than using it alone.`,
    answer: `Gain-to-Pain is the sum of all returns divided by the sum of absolute negative returns only. Unlike Sharpe, it never involves squaring deviations, so it's driven linearly by the magnitude of gains and losses rather than quadratically by variance -- a lumpy, infrequently-trading strategy's ratio is far less whipsawed by whether a sample window happens to include one extra big day. It's easy to interpret directly, a ratio of 2 means total gains are twice total losses, but says nothing about drawdown or volatility, so pair it with a tail or drawdown metric rather than using it alone.`,
    python: `import numpy as np

rng = np.random.default_rng(1)
# lumpy: 180 flat/small days, a handful of large moves (both signs)
rets = np.concatenate([
    rng.normal(0.0002, 0.001, 180),
    np.array([0.08, -0.05, 0.06, -0.03]),
])

sharpe = rets.mean() / rets.std() * np.sqrt(252)
gain_to_pain = rets.sum() / np.abs(rets[rets < 0]).sum()

print("Sharpe:       ", round(sharpe, 2))
print("Gain-to-Pain: ", round(gain_to_pain, 2))

# drop just the single largest gain and recompute -- Sharpe's variance-based
# denominator reacts far more than Gain-to-Pain's linear one
rets_dropped = np.delete(rets, np.argmax(rets))
sharpe2 = rets_dropped.mean() / rets_dropped.std() * np.sqrt(252)
gtp2 = rets_dropped.sum() / np.abs(rets_dropped[rets_dropped < 0]).sum()
print("Sharpe after dropping top day:       ", round(sharpe2, 2))
print("Gain-to-Pain after dropping top day: ", round(gtp2, 2))`,
    trap: `Treating a high Gain-to-Pain ratio as evidence of a smooth, low-risk strategy -- it says nothing about drawdown depth or path, so a strategy with one rare catastrophic loss offset by many tiny gains can still post an attractively high ratio right up until the catastrophic day arrives.`,
    followUp: `How would Gain-to-Pain behave differently from Sharpe if the strategy's losing days are rare but each one is extremely large, a fat left tail -- does it still fully capture that tail risk, or just partially?`,
  },
  {
    id: "qr-analytics-20261011-cvar-vs-var-subadditivity",
    module: "analytics",
    title: "CVaR vs VaR: why Expected Shortfall is coherent (subadditive) and VaR isn't",
    difficulty: "warmup",
    question: `Your risk report shows 95% 1-day VaR for two uncorrelated sleeves, A and B, each $1M. A PM assumes the combined book's VaR is at most $2M, "since diversification can only help." You check the actual numbers and the combined VaR comes out to $2.3M -- more than the simple sum. Is that a bug, or does this reveal something fundamental about VaR?`,
    thinking: `This is the textbook demonstration of VaR failing to be SUBADDITIVE -- a risk measure rho is subadditive if rho(A+B) is always at most rho(A) + rho(B), formalizing the idea that diversification can never make risk worse than just adding the pieces. VaR, defined as a single PERCENTILE of the loss distribution, doesn't have to satisfy this in general, because a percentile is a threshold, not an average, and combining two distributions can shift exactly where that threshold percentile falls in a way that isn't bounded by the pieces' own percentiles -- particularly with fat-tailed or skewed distributions, which is exactly the regime finance lives in. CVaR (Expected Shortfall), defined as the AVERAGE loss beyond the VaR threshold, is provably subadditive for any distribution, because averages behave additively under combination in a way percentiles don't -- precisely why modern regulatory frameworks have shifted toward reporting it.`,
    answer: `Not a bug -- VaR is not guaranteed to be subadditive, meaning rho(A+B) <= rho(A)+rho(B) can fail, especially with skewed or fat-tailed distributions. VaR is a single percentile of the loss distribution, and combining two distributions can shift where that percentile lands in a way that isn't bounded by the pieces' own percentiles. CVaR (Expected Shortfall) -- the average loss beyond the VaR threshold -- is provably subadditive for any distribution, which is the main reason regulators and serious risk frameworks have shifted toward reporting it alongside or instead of VaR.`,
    python: `import numpy as np

rng = np.random.default_rng(2)
n = 200_000

# two uncorrelated but SKEWED loss distributions where VaR
# can fail to be subadditive -- a mixture with a rare large joint tail
a = rng.normal(0, 1, n)
b = np.where(rng.random(n) < 0.03, rng.normal(8, 1, n), rng.normal(0, 1, n))
combined = a + b

def var_95(losses):
    return np.percentile(losses, 95)

def cvar_95(losses):
    threshold = var_95(losses)
    return losses[losses >= threshold].mean()

print("VaR A:", round(var_95(a), 2), " VaR B:", round(var_95(b), 2),
      " sum:", round(var_95(a) + var_95(b), 2))
print("VaR combined:", round(var_95(combined), 2))   # can exceed the sum above

print("CVaR A:", round(cvar_95(a), 2), " CVaR B:", round(cvar_95(b), 2),
      " sum:", round(cvar_95(a) + cvar_95(b), 2))
print("CVaR combined:", round(cvar_95(combined), 2))   # stays within the sum`,
    trap: `Assuming any report showing diversification "making VaR worse" must indicate a data or calculation error, and spending time debugging the pipeline instead of recognizing this as a known mathematical property of percentile-based risk measures under skewed distributions.`,
  },
  {
    id: "qr-analytics-20261012-systematic-idiosyncratic-vol-decomposition",
    module: "analytics",
    title: "Decomposing portfolio variance into systematic and idiosyncratic pieces",
    difficulty: "core",
    question: `Your book's realized annualized vol is 18%. The PM wants to know how much of that is coming from your intentional factor bets (market, value, momentum) versus genuine idiosyncratic stock-picking risk you didn't intend to take. How do you split total portfolio variance into those two pieces, and why can't you just add up each stock's own idiosyncratic vol?`,
    thinking: `Start from a factor-model covariance: Sigma = B F B' + D, where B is each stock's factor loadings, F is the factor covariance, and D is a diagonal matrix of purely idiosyncratic variances assumed uncorrelated across names. Plug that into portfolio variance w' Sigma w and it splits cleanly into two additive pieces: w' B F B' w, the SYSTEMATIC variance coming through your net factor exposures, and w' D w, the IDIOSYNCRATIC variance from stock-specific risk. The reason you can't just sum each stock's idiosyncratic vol, even weighted, is that idiosyncratic risk is assumed UNCORRELATED across names by construction, so it diversifies away with scale -- spreading the SAME capital over more uncorrelated names shrinks w'Dw, while a linear sum of individual vols ignores that cancellation entirely and overstates the true idiosyncratic contribution.`,
    answer: `With a factor-model covariance Sigma = B F B' + D, portfolio variance w'Sigma w splits additively into w'BFB'w, systematic, from your net factor exposures, and w'Dw, idiosyncratic, from stock-specific risk assumed uncorrelated across names. You can't just sum each stock's own idiosyncratic vol because that ignores diversification: spreading the same capital over more uncorrelated idiosyncratic bets shrinks w'Dw, while a linear sum of individual vols overstates it by ignoring the cancellation.`,
    python: `import numpy as np

B = np.array([[1.1, 0.3], [0.9, -0.2], [1.0, 0.5], [0.8, 0.1]])   # factor loadings (mkt, value)
F = np.array([[0.04, 0.005], [0.005, 0.02]])                      # factor covariance
D = np.diag([0.09, 0.07, 0.05, 0.11])                              # idiosyncratic variances

w = np.array([0.3, -0.2, 0.25, -0.15])   # net long-short weights

systematic_var = w @ B @ F @ B.T @ w
idiosyncratic_var = w @ D @ w
total_var = w @ (B @ F @ B.T + D) @ w

print(systematic_var, idiosyncratic_var, systematic_var + idiosyncratic_var, total_var)
# the two pieces sum exactly to total variance -- that's the point of the split

# WRONG: summing each name's idiosyncratic vol weighted by |weight| ignores
# that uncorrelated idiosyncratic risk partially cancels across names
naive_wrong_sum = np.sum(np.abs(w) * np.sqrt(np.diag(D)))
print(naive_wrong_sum, np.sqrt(idiosyncratic_var))   # naive sum overstates it`,
    trap: `Approximating total idiosyncratic risk as a weighted sum of each stock's individual idiosyncratic vol instead of the quadratic form w'Dw. The sum ignores that uncorrelated risks partially cancel across a diversified book, so it systematically overstates true idiosyncratic exposure, sometimes by a lot once you hold more than a handful of names.`,
    followUp: `Your D matrix was estimated assuming idiosyncratic returns are uncorrelated across names. What's one realistic reason that assumption could fail for two stocks in the same tightly-linked supply chain, and what would it do to your decomposition if it did?`,
  },
  {
    id: "qr-analytics-20261013-cvar-marginal-contribution",
    module: "analytics",
    title: "Decomposing portfolio CVaR into each position's marginal contribution",
    difficulty: "hard",
    question: `Your risk report shows portfolio CVaR (Expected Shortfall) at the 95% level is 2.1% of NAV. The desk head wants to know which positions are actually driving that tail risk, not just the headline number. How do you decompose CVaR by position?`,
    thinking: `The key fact that makes this tractable is that CVaR, unlike VaR, is a COHERENT risk measure, specifically subadditive and homogeneous of degree 1, which means it admits an exact additive decomposition (Euler's theorem for homogeneous functions): portfolio CVaR equals the sum, across positions, of each position's own exposure times its CONDITIONAL expected contribution to loss GIVEN that the portfolio is in its tail scenarios -- not given that position's own tail, the portfolio's. Concretely, you identify the scenarios (historical or simulated) that fall in the worst 5% of PORTFOLIO outcomes, then for each position compute its average P&L specifically within those portfolio-tail scenarios; that conditional average, scaled by position size, is its CVaR contribution, and these contributions sum exactly to total portfolio CVaR with no residual, unlike a standalone-vol-based risk decomposition which generally doesn't add up cleanly. A position can have low standalone volatility but a large CVaR contribution if it's specifically correlated with what goes wrong in the portfolio's own worst scenarios.`,
    answer: `Because CVaR is subadditive and homogeneous of degree one, it has an exact Euler decomposition: identify the historical or simulated scenarios in the portfolio's worst 5% tail, then each position's CVaR contribution is its own average P&L within exactly those portfolio-tail scenarios, scaled by position size. These contributions sum exactly to total portfolio CVaR. A position looks dangerous here if it specifically loses money in the scenarios where the WHOLE portfolio loses money, regardless of its standalone volatility.`,
    python: `import numpy as np

np.random.seed(0)
n_scenarios = 10000
# simulated daily P&L for 3 positions (correlated to the broader market factor)
market = np.random.normal(0, 1, n_scenarios)
pnl_a = 0.5 * market + np.random.normal(0, 0.3, n_scenarios)
pnl_b = -0.2 * market + np.random.normal(0, 0.2, n_scenarios)   # hedges the market a bit
pnl_c = 0.9 * market + np.random.normal(0, 0.1, n_scenarios)    # highly market-sensitive

portfolio_pnl = pnl_a + pnl_b + pnl_c
alpha = 0.05
var_threshold = np.percentile(portfolio_pnl, alpha * 100)
tail_mask = portfolio_pnl <= var_threshold   # the portfolio's own worst 5% of scenarios

cvar_total = portfolio_pnl[tail_mask].mean()
cvar_contrib_a = pnl_a[tail_mask].mean()
cvar_contrib_b = pnl_b[tail_mask].mean()
cvar_contrib_c = pnl_c[tail_mask].mean()

print(cvar_total, cvar_contrib_a + cvar_contrib_b + cvar_contrib_c)  # sums exactly, by construction
print(cvar_contrib_a, cvar_contrib_b, cvar_contrib_c)  # C is the biggest tail driver despite similar size`,
    trap: `Ranking positions by standalone volatility or standalone VaR as a proxy for "tail risk contribution." A position that's small and low-vol on its own can still be a major CVaR driver if it's specifically correlated with the portfolio's own bad scenarios, and a hedge position with meaningfully negative CVaR contribution can be entirely missed by a standalone-risk ranking.`,
    followUp: `Position B has negative CVaR contribution in this example. What does a negative contribution mean economically, and should the desk head read that as "this position is risk-free"?`,
  },
  {
    id: "qr-analytics-20261014-vol-forecast-calibration-ratio",
    module: "analytics",
    title: "Realized-to-forecast volatility ratio: is your risk model actually calibrated?",
    difficulty: "warmup",
    question: `Your risk model forecasts a portfolio's volatility each day before it's realized. Six months in, a risk manager asks: how do you actually check whether this forecast is any good, rather than just trusting that the model "looks reasonable"? What's the simple diagnostic, and what does it look like when the model is miscalibrated?`,
    thinking: `The natural check is a ratio: realized volatility over the forecast period, divided by the volatility the model predicted going into that period. If the model is well-calibrated, that ratio should average out to roughly 1.0 across many periods -- the model is neither systematically too timid nor too jumpy. A ratio consistently above 1 means the model UNDERSTATES risk (realized vol keeps coming in higher than predicted, which is the dangerous direction -- you're running more risk than your numbers say), while a ratio consistently below 1 means it OVERSTATES risk (you're probably sizing too conservatively and leaving return on the table). The single biggest practical trap is computing this ratio once, over one calm or one volatile stretch, and drawing a conclusion -- you need it tracked over many non-overlapping periods and ideally split by volatility regime, because a model can be well-calibrated on average while badly miscalibrated specifically in the regime that matters most (right before a drawdown).`,
    answer: `Compute the ratio of realized volatility to forecast volatility over many non-overlapping periods; a well-calibrated model averages close to 1.0. A ratio persistently above 1 means the model understates risk (the dangerous direction -- you're exposed to more risk than your numbers show), persistently below 1 means it overstates risk (overly conservative sizing). Check it across volatility regimes separately, not just in aggregate, since a model can look calibrated on average while being badly wrong specifically during the high-vol periods that matter most.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(4)
n_periods = 250
# forecast vol understates truth specifically when true vol itself is elevated --
# a realistic failure mode: the model is fine in calm regimes, bad exactly when it matters
true_vol = np.where(rng.random(n_periods) < 0.15, 0.35, 0.12)  # occasional vol spikes
forecast_vol = np.where(true_vol > 0.2, 0.18, 0.12)             # model under-forecasts spikes only
realized_vol = true_vol * rng.lognormal(0, 0.15, n_periods)      # noisy realization around truth

ratio = realized_vol / forecast_vol
df = pd.DataFrame({"forecast_vol": forecast_vol, "realized_vol": realized_vol, "ratio": ratio})

print("overall mean ratio:", df["ratio"].mean())  # might look close to 1 -- seems fine in aggregate

# split by regime: this is where the miscalibration actually shows up
by_regime = df.groupby(forecast_vol > 0.15)["ratio"].mean()
print(by_regime)  # calm regime near 1.0, high-vol regime well above 1.0 -- model fails when it counts`,
    trap: `Reporting a single overall average ratio across the full backtest and calling the model "calibrated" because it's close to 1.0. Averaging across regimes can mask a model that's fine 85% of the time and badly understates risk during the 15% of periods that actually drive drawdowns -- exactly the periods a risk model exists to protect you in.`,
    followUp: `Kupiec's POF test formally checks VaR breach rates rather than a vol ratio. How would you adapt that same regime-split logic to a VaR-breach backtest instead of a volatility-forecast ratio, and would you expect it to catch the same kind of regime-specific failure?`,
  },
  {
    id: "qr-analytics-20261015-crash-beta-vs-unconditional-beta",
    module: "analytics",
    title: "Crash beta: market exposure conditional on large down-days",
    difficulty: "hard",
    question: `Your strategy's unconditional beta to the market, estimated over the full backtest, comes out near zero -- it looks market-neutral. But in the worst 5% of market down-days, your strategy's losses track the market almost one-for-one. How can both of these be true, and which one actually matters for risk management?`,
    thinking: `A full-sample OLS beta is a single average slope across every regime in the data, dominated by the many calm and ordinary days that make up most of any sample. A strategy can have mildly NEGATIVE beta in calm or up markets while having sharply positive beta specifically during large down-moves, and if the calm-market beta is negative enough (or the crash days are rare enough not to move the regression much), the two can net out to something near zero overall. That near-zero number is real, but it averages away exactly the thing a PM cares about: whether the strategy is actually exposed when it matters most, in the tail scenario a hedge or diversifier exists to protect against. The fix is to condition the beta estimate on the market's worst days specifically -- restrict the regression to days below some threshold (or the bottom 5% of market returns) -- rather than reporting one number computed over the whole sample.`,
    answer: `A single full-sample beta averages across every regime, and a strategy can be mildly negative-beta in calm markets while being sharply positive-beta specifically on large down-days, netting out to near zero overall. The unconditional number is real but hides exactly the exposure a PM cares about. Compute a crash beta by restricting the same regression to the market's worst days (e.g. the bottom 5% of market returns) -- that's the number that tells you whether the strategy actually protects you when it matters.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(11)
n = 2000
mkt = rng.normal(0.0004, 0.01, n)

# strategy return: mildly NEGATIVE beta in calm markets, but tracks the market
# almost 1:1 specifically when the market has a big down day -- built in on purpose
strat = np.where(
    mkt < -0.02,
    0.9 * mkt + rng.normal(0, 0.002, n),      # crash days: high positive beta
    -0.15 * mkt + rng.normal(0, 0.004, n),    # everything else: mildly negative beta
)
df = pd.DataFrame({"mkt": mkt, "strat": strat})

# unconditional beta -- the single number a standard tearsheet reports
full_beta = np.polyfit(df["mkt"], df["strat"], 1)[0]

# crash beta -- same regression, restricted to the worst market days only
crash_mask = df["mkt"] < df["mkt"].quantile(0.05)
crash_beta = np.polyfit(df.loc[crash_mask, "mkt"], df.loc[crash_mask, "strat"], 1)[0]

print(full_beta, crash_beta)
# full_beta lands near zero -- "market neutral" by the usual metric
# crash_beta comes out close to 0.9 -- exactly the exposure that matters in a drawdown`,
    trap: `Reporting a single full-sample beta on a tearsheet and calling the strategy "market neutral" because that number is near zero. A near-zero unconditional beta is an average over many regimes and says nothing about stability across them -- it can hide a strategy that's negatively exposed most of the time and devastatingly exposed in exactly the tail scenario a hedge exists to protect against.`,
    followUp: `How would you build this into an ongoing risk check rather than a one-time backtest diagnostic -- what would make you flag a LIVE strategy's crash beta as a problem before the next actual crash reveals it?`,
  },
  {
    id: "qr-analytics-20261016-drawdown-duration-vs-depth",
    module: "analytics",
    title: "Max drawdown DURATION (time spent underwater) vs max drawdown DEPTH -- two different risk numbers that get conflated",
    difficulty: "warmup",
    question: `Strategy A has a max drawdown of -8% that took 14 months to fully recover from. Strategy B has a max drawdown of -15% that recovered in 3 months. An allocator says Strategy B is "riskier" because -15% is the bigger number. Is that the full picture?`,
    thinking: `Depth (the peak-to-trough percentage loss) and duration (how long the strategy stays below its prior high-water mark, including the time needed to recover) measure genuinely different kinds of risk, and they don't have to move together at all -- a strategy can have a shallow but very long drawdown, or a deep but short one, as these two examples do. A tearsheet that reports only max drawdown DEPTH, which is the conventional default, throws away the duration dimension entirely, even though time spent underwater matters enormously on its own: it's capital that can't be redeployed, a long stretch of investor patience being tested, and real redemption risk for an allocator with liquidity needs, independent of how deep the trough ever got. The reframe: report both numbers, and treat "how long was I underwater" as its own distinct risk metric, not as something max drawdown depth already captures.`,
    answer: `No. Depth (peak-to-trough %) and duration (time spent below the prior high-water mark, including recovery) are two separate risk dimensions that don't have to move together. Strategy A's shallower-but-longer drawdown means capital sat underwater for over a year -- a real risk for an allocator worried about redemptions or opportunity cost -- which a single "max drawdown" number completely hides. Report both, and treat underwater duration as its own risk metric, not a side effect of depth.`,
    python: `import numpy as np
import pandas as pd

def drawdown_stats(equity: pd.Series):
    running_max = equity.cummax()
    drawdown = equity / running_max - 1
    max_depth = drawdown.min()

    # duration: longest stretch where the strategy stayed below its prior high-water mark
    underwater = drawdown < 0
    run_id = (~underwater).cumsum()
    run_lengths = underwater.groupby(run_id).cumsum()
    max_duration = run_lengths.max()
    return max_depth, max_duration

idx = pd.date_range("2024-01-01", periods=400, freq="D")
equity_a = pd.Series(np.linspace(100, 92, 400) + 2 * np.sin(np.arange(400) / 30), index=idx)
equity_b = pd.Series(100 - 15 * np.exp(-np.arange(400) / 60) + 15, index=idx)

depth_a, dur_a = drawdown_stats(equity_a)
depth_b, dur_b = drawdown_stats(equity_b)

print("Strategy A -- depth:", round(depth_a * 100, 2), "% duration:", dur_a, "days")
print("Strategy B -- depth:", round(depth_b * 100, 2), "% duration:", dur_b, "days")
# depth alone would flag B as the "riskier" one -- duration tells a very different story`,
    trap: `Reporting only max drawdown depth on a tearsheet, as is conventional, and treating it as a complete risk summary -- it throws away the underwater-duration dimension entirely, which can matter just as much to an allocator as the depth number does.`,
    followUp: `How would you turn "time underwater" into a forward-looking risk control -- something that flags a LIVE strategy as concerning before it has even set a new max-drawdown record?`,
  },
  {
    id: "qr-analytics-20261017-fundamental-law-active-management-breadth",
    module: "analytics",
    title: "The Fundamental Law of Active Management: why a mediocre signal with high breadth can beat a brilliant one with low breadth",
    difficulty: "hard",
    question: `Two signals are being compared. Signal A trades 500 independent bets a year with a modest forecasting skill. Signal B trades 5 independent bets a year with a much higher forecasting skill per bet. Which one is actually easier to make into a strong strategy, and what's the quantitative relationship that tells you that?`,
    thinking: `Grinold's Fundamental Law of Active Management gives IR approximately equal to IC times the square root of breadth, where IC (information coefficient) is the correlation between your forecast and the realized outcome -- a measure of per-bet skill -- and breadth is the number of INDEPENDENT bets per year. The square root means breadth is a much more forgiving lever than skill: doubling your number of independent bets gives the same IR boost as increasing IC by only about 41% (the square root of 2 is about 1.41), but going from 5 bets to 500 bets is a 100x increase in breadth, which alone multiplies your achievable IR by 10x even with zero improvement in forecasting skill. This is WHY high-frequency, broad-coverage strategies with modest per-bet edges, skill barely above a coin flip, can be enormously more valuable than a low-frequency "high conviction" strategy with much better individual calls -- the breadth term compounds while per-bet IC has diminishing returns and is also much harder to actually increase. The critical catch that trips people up: breadth means INDEPENDENT bets, not just "number of trades." Trading the same signal on 500 highly correlated stocks, or trading one signal every day when the underlying driver only changes once a month, doesn't give you anywhere close to 500 independent bets -- it gives you the EFFECTIVE breadth after accounting for correlation, which can be far smaller and is usually the real bottleneck.`,
    answer: `IR is approximately IC times the square root of breadth, where breadth is the number of INDEPENDENT bets per year. Because of the square root, breadth is far more forgiving to improve than skill -- going from 5 to 500 bets multiplies achievable IR by 10x with zero skill improvement, while doubling skill alone only multiplies IR by about 1.4x. Signal A (high breadth, modest skill) is usually the more scalable strategy. The catch: breadth must be INDEPENDENT bets, so correlated trades on similar names or a slow-moving underlying driver give far less effective breadth than the raw trade count suggests.`,
    python: `import numpy as np

def expected_ir(ic: float, breadth: int) -> float:
    # Grinold's Fundamental Law: IR ~ IC * sqrt(breadth of INDEPENDENT bets)
    return ic * np.sqrt(breadth)

signal_a = expected_ir(ic=0.03, breadth=500)   # modest skill, high breadth
signal_b = expected_ir(ic=0.15, breadth=5)     # high skill, low breadth
print(round(signal_a, 3), round(signal_b, 3))
# 0.671 0.335 -- A's breadth advantage dominates despite 5x lower per-bet skill

# effective breadth collapses fast under correlation between "independent" bets:
# trading the same idea across n names with average pairwise correlation rho
def effective_breadth(n_bets: int, avg_corr: float) -> float:
    return n_bets / (1 + (n_bets - 1) * avg_corr)

print(round(effective_breadth(500, 0.3), 1))
# 3.3 -- 500 "bets" with just 0.3 average correlation behave like roughly 3 truly
# independent ones, which is the real bottleneck most desks actually run into`,
    trap: `Counting raw trade frequency as breadth without checking the correlation between those trades is the single most common way this law gets misapplied -- a strategy that fires 500 times a year on one slow-moving macro driver has an effective breadth closer to 1 or 2, not 500, and no amount of trade-count scaling fixes that.`,
    followUp: `Your desk's IC estimate of 0.03 for signal A was itself measured in-sample across those same 500 bets. How does the multiple-testing problem from the deflated Sharpe ratio question interact with trusting that IC estimate at face value?`,
  },
  {
    id: "qr-analytics-20261018-twr-vs-mwr-dollar-weighted-return",
    module: "analytics",
    title: "Time-weighted return vs dollar-weighted (money-weighted) return: why an investor's experienced return can differ from the strategy's own",
    difficulty: "hard",
    question: `Your backtest reports a clean time-weighted annual return of 14%. The actual investor in the fund, who added a large chunk of new capital right before a strong month and pulled money out right before a weak one, says their own account only grew 9% over the same period. Both numbers can be correct at once -- what's the difference, and which one does the backtest actually measure?`,
    thinking: `Time-weighted return (TWR) measures the performance of the STRATEGY itself, period by period, deliberately removing the effect of cashflow timing -- it's computed by compounding each sub-period's return, and it's exactly what a backtest naturally produces, because a backtest has no concept of an investor adding or withdrawing capital at an inconvenient moment. Dollar-weighted (money-weighted) return, usually computed as an internal rate of return (IRR) over the actual cashflow stream, measures what a SPECIFIC INVESTOR actually experienced, and it's sensitive to exactly when money moved in and out. If an investor's money happened to be under-weighted in the fund during the best month and over-weighted during a weak one, their dollar-weighted return can be meaningfully lower than the fund's own time-weighted return, even though the fund manager did nothing wrong and the backtest is reporting an entirely accurate TWR. This distinction matters anywhere a backtest's clean per-period return gets compared against a real account's experienced P&L -- the gap isn't a bug in either number, it's measuring two genuinely different things, and conflating them is a common, specific source of "why doesn't my live P&L match the backtest" confusion that has nothing to do with slippage or costs at all.`,
    answer: `Time-weighted return compounds each period's return and strips out cashflow-timing effects entirely -- it's what a backtest naturally computes, and it measures the STRATEGY's performance. Dollar-weighted (money-weighted) return is an IRR over the investor's actual cashflow stream, and it measures what a SPECIFIC INVESTOR experienced, which depends on exactly when their capital moved in and out. A real account trailing the backtested TWR isn't necessarily evidence of a modeling error -- it can be entirely explained by unlucky cashflow timing, a distinct phenomenon from slippage, costs, or any backtest bug.`,
    python: `import numpy as np

# monthly returns the STRATEGY actually earned (what a backtest reports, compounded)
monthly_returns = [0.02, 0.05, -0.03, 0.04, 0.01, -0.02]
twr = np.prod([1 + r for r in monthly_returns]) - 1

def irr(cashflows: np.ndarray, guess: float = 0.05) -> float:
    # Newton's method on the net-present-value function, so we don't need an
    # extra finance library just to find the rate that zeroes out the NPV
    rate = guess
    periods = np.arange(len(cashflows))
    for _ in range(100):
        npv = np.sum(cashflows / (1 + rate) ** periods)
        d_npv = np.sum(-periods * cashflows / (1 + rate) ** (periods + 1))
        rate -= npv / d_npv
    return rate

# one investor's actual cashflows: a big deposit right BEFORE the weak month,
# a big withdrawal right BEFORE the strong month -- same fund, worse timing
cashflows = np.array([-1_000_000.0, 0, -4_000_000, 2_000_000, 0, 0, 3_200_000])
mwr = irr(cashflows)

print(round(twr, 4), round(mwr, 4))
# the fund's TWR and this specific investor's dollar-weighted return can
# land far apart -- both numbers are "correct," they just measure different things`,
    trap: `Investigating a real account's shortfall against the backtested TWR by re-checking slippage, fees, and execution assumptions, when the entire gap is explained by cashflow timing -- a dollar-weighted-vs-time-weighted mismatch looks exactly like a backtest-vs-live discrepancy if you don't separate the two concepts first.`,
    followUp: `A second investor added capital at the exact START of the period and never touched it again. Would you expect their dollar-weighted return to be closer to, or further from, the fund's time-weighted return than the first investor's, and why?`,
  },
  {
    id: "qr-analytics-20261019-sortino-vs-sharpe-downside-deviation",
    module: "analytics",
    title: "Sortino ratio vs Sharpe ratio: penalizing only downside deviation",
    difficulty: "warmup",
    question: `A strategy has a mediocre Sharpe ratio because of a few sharp UPSIDE days that make its return distribution choppy, even though it almost never has a bad down day. Someone suggests reporting Sortino ratio instead. What does Sortino actually change relative to Sharpe, and is swapping to it here a legitimate improvement or cherry-picking a better-looking number?`,
    thinking: `Sharpe ratio penalizes total volatility -- it divides mean excess return by the standard deviation of ALL returns, upside and downside treated identically, so a strategy with occasional big good days gets dinged for that upside volatility exactly as much as it would for downside volatility of the same magnitude, even though no investor minds large positive surprises. Sortino ratio fixes exactly this asymmetry: it divides mean excess return by downside deviation only -- volatility computed using only returns below some target, often zero -- so upside swings don't count against it at all. Whether switching to it here is legitimate or cherry-picking depends on WHY you're reporting it: if the strategy's actual risk profile genuinely is "rarely loses, occasionally has a big up day," Sortino is simply the metric that correctly describes that profile, and Sharpe is arguably the misleading one in this specific case. It becomes cherry-picking only if Sortino is reported SPECIFICALLY because it flatters this strategy, without disclosing Sharpe alongside it -- the honest move is reporting both and explaining the gap, not quietly swapping metrics.`,
    answer: `Sharpe penalizes all return volatility equally, including big upside days, which can unfairly drag down a strategy that's actually low-risk in the sense investors care about. Sortino divides mean excess return by downside deviation only -- volatility below a target, usually zero -- so upside swings don't count against it. Reporting Sortino here is legitimate if the strategy genuinely has this asymmetric shape and you disclose both numbers with the reasoning; it becomes cherry-picking only if Sortino is reported alone, specifically because it's the flattering one, with no explanation of why it diverges from Sharpe.`,
    python: `import numpy as np

rng = np.random.default_rng(2)
# mostly small positive/negative noise, plus a few large UPSIDE-only days
base_returns = rng.normal(0.0003, 0.004, 250)
upside_days = rng.choice(250, size=8, replace=False)
returns = base_returns.copy()
returns[upside_days] += rng.uniform(0.02, 0.05, size=8)  # big up days only

rf_daily = 0.0
excess = returns - rf_daily
sharpe = excess.mean() / excess.std(ddof=1) * np.sqrt(252)

# downside deviation: shortfall below target (0 here) squared for every
# observation, treating days ABOVE target as a zero shortfall, over the full n
downside = np.minimum(excess, 0)
downside_deviation = np.sqrt((downside ** 2).mean())
sortino = excess.mean() / downside_deviation * np.sqrt(252)

print(round(sharpe, 2), round(sortino, 2))
# Sortino comes out noticeably higher -- the big up days inflate Sharpe's
# denominator without ever being a downside risk the Sortino ratio penalizes`,
    trap: `Computing downside deviation over only the subset of below-target observations and dividing by that subset's count, rather than squaring the shortfall for EVERY observation (treating above-target days as a zero shortfall) and dividing by the full sample size n -- the two conventions give different numbers, and most published Sortino formulas use the full-n version.`,
    followUp: `Two strategies have identical Sortino ratios, but one of them has a much FATTER downside tail -- rare, severe drawdowns -- that the downside-deviation calculation doesn't fully capture at this sample size. What other risk metric would you want to see alongside Sortino specifically to catch tail risk that a standard-deviation-based measure can still miss?`,
  },
  {
    id: "qr-analytics-20261020-brinson-allocation-vs-selection",
    module: "analytics",
    title: "Brinson-style attribution: splitting active return into allocation effect vs selection effect",
    difficulty: "hard",
    question: `Your portfolio beat its benchmark by 150 bps last quarter. The PM wants to know how much of that came from being overweight the right sectors versus picking the right stocks within each sector. What's the standard decomposition for this, and what does each piece actually isolate?`,
    thinking: `Brinson-style attribution splits total active return into an allocation effect and a selection effect by constructing hypothetical hybrid returns that isolate each decision. The allocation effect asks: if you'd held the benchmark's own stock picks within each sector, but used YOUR sector weights, how much extra return would that weighting decision alone have generated -- (your sector weight minus benchmark weight) times (that sector's benchmark return minus the overall benchmark return), summed across sectors. The selection effect asks the complementary question using the BENCHMARK's own sector weights: how much extra return did your actual stock picks within each sector generate versus the benchmark's picks in that same sector -- benchmark weight times (your return minus the benchmark's return) in that sector. A residual interaction term captures the two decisions acting together, keeping the three pieces summing exactly to total active return. The practical value: a PM good at picking sectors but mediocre at stock-picking looks completely different from the reverse, even with an identical headline number.`,
    answer: `Brinson attribution splits active return into an allocation effect -- (your sector weight minus benchmark weight) times (that sector's benchmark return minus the total benchmark return), capturing the value of your sector bets alone -- and a selection effect -- benchmark sector weight times (your return minus the benchmark's return within that sector), capturing the value of your stock picks alone, holding sector weights fixed at the benchmark's. A residual interaction term keeps the three pieces summing exactly to the total 150bps. The same headline number can come from very different skill mixes, and the decomposition tells the PM which one actually drove it.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["Tech", "Energy", "Financials"],
    "port_weight": [0.50, 0.10, 0.40],
    "bench_weight": [0.35, 0.20, 0.45],
    "port_return": [0.08, -0.02, 0.03],
    "bench_return": [0.07, -0.01, 0.025],
})

bench_total_return = (df["bench_weight"] * df["bench_return"]).sum()

# allocation: value of YOUR sector weights, using the BENCHMARK's own stock
# returns within each sector -- isolates the weighting decision alone
df["allocation"] = (df["port_weight"] - df["bench_weight"]) * (df["bench_return"] - bench_total_return)

# selection: value of YOUR stock picks, using the BENCHMARK's own sector
# weights -- isolates the picking decision alone, weights held fixed
df["selection"] = df["bench_weight"] * (df["port_return"] - df["bench_return"])

# interaction: what's left over from the two effects acting together
df["interaction"] = (df["port_weight"] - df["bench_weight"]) * (df["port_return"] - df["bench_return"])

total_active = (df["port_weight"] * df["port_return"]).sum() - bench_total_return
print(df[["sector", "allocation", "selection", "interaction"]])
print("sums to total active return:", abs(
    df[["allocation", "selection", "interaction"]].sum().sum() - total_active
) < 1e-9)`,
    trap: `Reporting only the allocation and selection effects and dropping the interaction term as "rounding," when it's actually a legitimate third component -- ignoring it (or folding it entirely into one of the other two under a different weighting convention) changes how much credit the PM's sector calls versus stock calls appear to get.`,
    followUp: `Your benchmark changes its sector classification scheme mid-quarter (a GICS sector realignment), so "the same sector" doesn't mean quite the same universe of names at the start versus end of the period. What does that do to the validity of a single-period Brinson decomposition computed straight through the realignment?`,
  },
  {
    id: "qr-analytics-20261021-kappa-ratio-lower-partial-moment",
    module: "analytics",
    title: "Kappa ratio: generalizing Sortino's downside deviation to higher-order lower partial moments for skew-sensitive risk ranking",
    difficulty: "hard",
    question: `Sortino ratio penalizes only downside deviation below some minimum acceptable return. For a strategy that sells options and has a return profile with a thin, usually-fine left tail but an occasional severe blowup, does Sortino actually capture what makes that strategy risky, or is it missing something?`,
    thinking: `Sortino's downside deviation is the square root of the SECOND lower partial moment -- the average SQUARED shortfall below the minimum acceptable return. Squaring already punishes a big shortfall more than a small one, the same way ordinary variance does, but it isn't specifically tuned to the kind of SKEW an options seller's return profile has: frequent small premium collection against rare, large, left-tail blowups. The general family is Kappa ratios, built on the n-th order lower partial moment: Kappa-2 is exactly Sortino's denominator, while Kappa-3 and higher raise each shortfall to a higher power before averaging, which further amplifies the weight a FEW severe tail events get relative to many small ones -- a better match for how a risk manager actually feels about a short-options book's asymmetry. Sortino doesn't ignore the blowup, it just doesn't weight it any more aggressively than ordinary variance already would.`,
    answer: `Sortino is the n=2 case of the Kappa family, built on the n-th order lower partial moment of shortfalls below the minimum acceptable return. Higher orders like Kappa-3 raise each shortfall to a higher power before averaging, weighting rare, severe tail events more heavily relative to frequent, modest ones -- a better match for a short-options book's thin-but-occasionally-severe left tail than Sortino's n=2 downside deviation, which doesn't specifically amplify that asymmetry beyond what ordinary variance already does.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
mar = 0.0

# a left-skewed return stream: frequent small gains, one rare large loss
returns = np.concatenate([rng.normal(0.002, 0.004, 499), [-0.08]])

def lower_partial_moment(returns, mar, order):
    shortfall = np.clip(mar - returns, a_min=0, a_max=None)
    return np.mean(shortfall ** order)

sortino_denominator = np.sqrt(lower_partial_moment(returns, mar, order=2))
kappa3_denominator = lower_partial_moment(returns, mar, order=3) ** (1 / 3)

mean_return = returns.mean()
sortino = mean_return / sortino_denominator
kappa3 = mean_return / kappa3_denominator

print(round(sortino, 3), round(kappa3, 3))
# kappa3's denominator reacts far more to the single large tail event,
# pulling the ratio down more sharply than Sortino does for the same data`,
    trap: `Assuming Sortino already "handles" tail risk because it uses downside deviation instead of full-sample volatility -- it only ignores the UPSIDE, it doesn't specifically amplify severe shortfalls any more than ordinary variance already does. That amplification is a separate dial, the moment order n, not something Sortino's one-sidedness buys for free.`,
    followUp: `As n increases, Kappa ratios become increasingly dominated by just the single worst observation or two in your sample. At what point does a high-order Kappa stop being a useful, data-driven risk measure and become an estimate with almost no statistical power because it depends on a tiny number of tail points?`,
  },
  {
    id: "qr-analytics-20261022-price-return-vs-carry-return-decomposition",
    module: "analytics",
    title: "Decomposing total return into price return and dividend/carry return for a tearsheet, not lumping everything into one P&L number",
    difficulty: "core",
    question: `Your long-only equity strategy's tearsheet shows a single total return number per period. A reviewer asks: how much of that came from price appreciation versus dividends? Why does that split matter, and how do you actually compute it?`,
    thinking: `A single blended total-return number hides two return sources with very different risk and persistence properties: price return is the capital-gains component, driven by the same volatile, largely unpredictable price moves your risk model is built around, while the dividend (or more broadly carry) component is a comparatively steady, scheduled cash distribution that shows up whether or not the stock price does anything interesting that period. A strategy that looks like it has a smooth, attractive total return can actually have a flat or negative price return almost entirely offset by dividend income, which is a very different story to tell an allocator than "the price-selection edge is working." The clean way to compute the split is to track both a price-only index (which ignores dividends entirely) and a total-return index (which reinvests them) for the same position, then take the price-only series' own period return as the price-return leg, with the dividend/carry leg being whatever's left of total return -- the two legs always sum back to the same total you started with, by construction.`,
    answer: `Total return conflates price appreciation with dividend income, which behave very differently -- price return is volatile and central to a strategy's claimed edge, while dividend/carry return is comparatively steady and scheduled regardless of the stock's price action. Track a price-only series and a total-return (dividend-reinvested) series for the same position side by side; each period's price return comes from the price-only series' change, and the dividend/carry leg is just total return minus that price return, so the two legs always sum back to the reported total.`,
    python: `import pandas as pd

# price-only close vs total-return close (dividends reinvested) for one position
price_only = pd.Series([100.0, 101.0, 100.5, 102.0])
total_return = pd.Series([100.0, 101.3, 101.1, 103.0])   # includes reinvested dividends

price_ret = price_only.pct_change()
total_ret = total_return.pct_change()
dividend_ret = total_ret - price_ret   # whatever total return doesn't explain via price

decomposed = pd.DataFrame({
    "total_return": total_ret,
    "price_return": price_ret,
    "dividend_return": dividend_ret,
}).dropna()

print(decomposed.round(4))
# dividend_return is small and steady each period while price_return swings around,
# even though both periods' TOTAL returns look similarly smooth on the tearsheet`,
    trap: `Approximating the dividend leg as "dividend yield divided by number of periods" spread evenly across the year -- real dividend payments are lumpy (most names pay quarterly, some not at all some quarters), so a smoothed approximation misattributes an entire quarter's dividend income to the wrong period and distorts exactly the periods a reviewer is most likely to ask about.`,
    followUp: `For a long-SHORT book, the short leg pays dividends out rather than receiving them. Does the same price-return/carry-return decomposition still just subtract cleanly, or does the short side need its own separate accounting?`,
  },
  {
    id: "qr-analytics-20261023-unsmoothing-stale-returns-getmansky-lo",
    module: "analytics",
    title: "Unsmoothing autocorrelated, stale-priced returns (Getmansky-Lo-Makarov) to recover a strategy's true Sharpe ratio instead of trusting the raw reported volatility",
    difficulty: "hard",
    question: `A credit strategy reports monthly returns with suspiciously low volatility and a Sharpe ratio north of 3. You notice its return series has strong positive first-order autocorrelation, around 0.4. What does that autocorrelation suggest about how the strategy is actually being marked, and how do you adjust the reported Sharpe to reflect true economic risk?`,
    thinking: `In illiquid or infrequently-marked positions, an observed period return is often effectively a weighted blend of the TRUE current-period return and a chunk of the PRIOR period's -- stale marks, smoothed valuations, or a pricing model that leans on recent history all produce exactly this signature, and strong positive autocorrelation close to what that blending process predicts is the tell. Getmansky-Lo-Makarov models the observed return as a weighted sum of the true return over the current and a few lagged periods, and backs the smoothing weights out of the observed autocorrelation structure (fitting it like an MA process), then uses those weights to reconstruct an unsmoothed return series with higher true variance than what was reported. The key insight: smoothing barely touches the MEAN return at all -- it mechanically compresses the measured VARIANCE, since averaging a return with its own lag flattens period-to-period swings without changing their long-run average. So the unsmoothed Sharpe is always lower, sometimes dramatically, than the raw reported one; the true risk was there all along, it just wasn't being marked day to day.`,
    answer: `Strong positive autocorrelation in a reported return series is the signature of stale or smoothed marking -- each observed return is effectively a blend of the true current return and leftover prior-period value, which compresses measured volatility without changing the mean. Getmansky-Lo-Makarov backs the smoothing weights out of that autocorrelation structure and reconstructs an unsmoothed return series with the true, higher variance. The unsmoothed Sharpe ratio is always lower than the raw reported one, since the compression only ever shrinks the volatility in the denominator, never the return in the numerator.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
true_monthly_returns = rng.normal(0.01, 0.05, size=120)   # the real, un-smoothed process

# simulate smoothing: observed return blends 60% of this period's true return
# with 40% carried over from last period's -- a simplified single-lag version
# of the Getmansky-Lo-Makarov smoothing model
theta0, theta1 = 0.6, 0.4
observed = pd.Series(true_monthly_returns).copy()
for t in range(1, len(observed)):
    observed.iloc[t] = theta0 * true_monthly_returns[t] + theta1 * true_monthly_returns[t - 1]

raw_sharpe = observed.mean() / observed.std() * np.sqrt(12)

# recover the smoothing weight from the lag-1 autocorrelation, then unsmooth:
# true variance = observed variance / sum(theta_i^2) for a normalized 2-weight model
rho1 = observed.autocorr(lag=1)
implied_theta0 = (1 - np.sqrt(max(1 - 4 * rho1**2, 0))) / 2 if rho1 < 0.5 else 0.5
unsmoothed_std = observed.std() / np.sqrt(implied_theta0**2 + (1 - implied_theta0) ** 2)
unsmoothed_sharpe = observed.mean() / unsmoothed_std * np.sqrt(12)

print(round(rho1, 3))              # the smoking gun: strong positive lag-1 autocorrelation
print(round(raw_sharpe, 2))        # the inflated, reported number
print(round(unsmoothed_sharpe, 2)) # closer to the true underlying strategy's Sharpe`,
    trap: `Comparing a reported Sharpe ratio computed off stale or smoothed marks directly against a liquid strategy's Sharpe without adjusting either one -- the comparison needs to be apples to apples, and an unsmoothed Sharpe for the illiquid strategy is the only fair basis for that comparison.`,
    followUp: `If you only have the return series itself with no visibility into how the strategy is actually marked, how would you distinguish genuine low volatility -- an actually low-risk strategy -- from smoothing-induced low volatility that's hiding real risk?`,
  },
  {
    id: "qr-analytics-20261024-fx-translation-vs-local-return-decomposition",
    module: "analytics",
    title: "Decomposing an international portfolio's return into local-currency return and FX translation effect, instead of reporting one blended USD number",
    difficulty: "warmup",
    question: `A US-dollar-based fund's Japanese equity sleeve returns 8% in yen terms this year, but the yen weakened 10% against the dollar over the same period. What does the tearsheet's single USD return number for that sleeve hide, and how do you split it apart?`,
    thinking: `A USD investor's total return on a foreign position is driven by two genuinely separate things happening at once -- how the underlying asset performed in ITS OWN currency, and how that currency's value moved against the dollar over the holding period -- and collapsing both into one blended number erases the distinction between a stock-picking result and a macro FX bet the investor may not have even intended to take. The standard decomposition multiplies (1 + local return) by (1 + FX return) rather than adding them, because both effects compound together, not separately -- a position can have a strongly positive local return and still show a negative USD return if the currency move is large and negative enough to overwhelm it, and a tearsheet that only shows the one blended figure can't tell a reader which of those two very different stories actually happened.`,
    answer: `The blended USD number hides whether the sleeve's return came from the underlying stocks performing well, the currency moving favorably, or some mix of both -- two separable drivers with very different implications for risk management. Decompose multiplicatively: (1 + usd_return) = (1 + local_return) x (1 + fx_return), so fx_return = (1 + usd_return) / (1 + local_return) - 1, and report both legs separately rather than one blended figure.`,
    python: `import pandas as pd

local_return = 0.08     # the sleeve's return measured in yen -- how the stocks actually did
fx_return = -0.10        # how many fewer dollars one yen buys at period end vs period start

# the two effects COMPOUND multiplicatively, not add -- both apply to the same underlying position
usd_return = (1 + local_return) * (1 + fx_return) - 1
print(round(usd_return, 4))   # -0.028 -- a decent local-currency year still nets a small USD loss

# going the other way: given only the blended USD number and the local return, back out the FX leg
implied_fx_return = (1 + usd_return) / (1 + local_return) - 1
print(round(implied_fx_return, 4))   # recovers -0.10, confirming the decomposition is self-consistent

tearsheet = pd.Series({
    "local_currency_return": local_return,
    "fx_translation_effect": fx_return,
    "blended_usd_return": usd_return,
})
print(tearsheet.round(4))`,
    trap: `Approximating the combined effect by simply ADDING local return and FX return (0.08 + -0.10 = -0.02) instead of compounding them multiplicatively -- the additive shortcut is close only when both legs are small, and silently diverges from the true figure as either return grows.`,
    followUp: `If the fund hedges half of its yen exposure back to dollars with a forward contract, how does the decomposition change to separate the hedged leg's residual FX effect from the hedge's own cost (forward points)?`,
  },
  {
    id: "qr-analytics-20261025-jensens-alpha-vs-average-excess-return",
    module: "analytics",
    title: "Jensen's alpha vs average excess return: why regression-based alpha differs once beta isn't exactly 1",
    difficulty: "hard",
    question: `Two people compute "alpha" for the same strategy: one just takes the average of (strategy return minus benchmark return) each period; the other regresses strategy return on benchmark return and reports the intercept (Jensen's alpha). For a strategy with a beta of 0.7, these two numbers come out meaningfully different. Why, and which one should go in the tearsheet headline?`,
    thinking: `Average excess return answers "how much better did I do than the benchmark, period, regardless of why," and implicitly compares the strategy as if it should be judged against full benchmark exposure -- that's the right question if what you actually want is realized outperformance. Jensen's alpha instead asks "how much return did this strategy generate ON TOP OF what its OWN measured market exposure would predict," explicitly netting out beta first via the regression. For a beta-0.7 strategy, part of its average excess return over the benchmark is just not being exposed to the FULL benchmark, which mechanically helps during down markets and hurts during up markets -- Jensen's alpha strips that out instead of crediting the manager for it. The tearsheet headline should be Jensen's alpha if the audience cares about skill net of market exposure (an allocator comparing managers), and raw excess return if the audience cares about realized P&L versus a stated benchmark regardless of mechanism.`,
    answer: `Average excess return is just realized return minus benchmark return, and conflates genuine skill with the mechanical effect of running below full benchmark exposure (a beta of 0.7 captures less of both up and down moves). Jensen's alpha nets out that exposure first via a regression intercept, isolating return the strategy generated beyond what its own measured beta would predict. Use Jensen's alpha when the audience wants skill net of market exposure; use raw excess return when the audience wants realized P&L versus a specific benchmark, mechanism aside.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(1)
n = 500
benchmark_ret = rng.normal(0.0004, 0.01, n)

# a strategy with true beta 0.7 and a small genuine alpha, plus noise
true_alpha_daily = 0.0001
strategy_ret = true_alpha_daily + 0.7 * benchmark_ret + rng.normal(0, 0.004, n)

# naive measure: just average the excess return, ignoring WHY it was earned
avg_excess_return = (strategy_ret - benchmark_ret).mean()
print(round(avg_excess_return * 252, 4))   # annualized -- distorted by the beta-0.7 mismatch

# Jensen's alpha: regress strategy on benchmark, report the intercept
model = sm.OLS(strategy_ret, sm.add_constant(benchmark_ret)).fit()
jensens_alpha_daily = model.params[0]
measured_beta = model.params[1]
print(round(jensens_alpha_daily * 252, 4), round(measured_beta, 3))
# annualized alpha should land close to the TRUE alpha used to generate the data,
# and beta should land close to 0.7 -- unlike the naive measure above`,
    trap: `Reporting average excess return as "alpha" without disclosing the strategy's beta alongside it -- a low-beta strategy's excess return in a rising benchmark period will look artificially weak, and in a falling period will look artificially strong, purely from the exposure mismatch, with nothing about genuine skill changing at all.`,
    followUp: `If the regression's beta estimate itself is noisy (short history, volatile benchmark), how does that uncertainty propagate into how much you should trust the Jensen's alpha point estimate versus just reporting a confidence interval around it?`,
  },
  {
    id: "qr-analytics-20261026-mean-vs-median-trade-pnl",
    module: "analytics",
    title: "A single outlier trade can make average trade P&L a misleading headline number",
    difficulty: "warmup",
    question: `A strategy's tearsheet reports an average trade P&L of $4,200. Looking at the distribution, one single trade made $380,000 and the other 199 trades averaged slightly negative. Is $4,200 a fair headline number?`,
    thinking: `The mean is only a good summary of "typical" performance when the distribution isn't dominated by a handful of extreme outcomes, and trade P&L for almost any real strategy is exactly the kind of fat-tailed, skewed distribution where that assumption fails -- a single huge winner can set the average while being completely uninformative about what a typical trade actually looked like. The median, by construction, ignores the SIZE of extreme outcomes and only cares about rank, so it answers a different and often more honest question: what did the middle trade actually make. Neither number alone is wrong, but reporting only the mean without flagging that one trade is 90x the size of the next-best one lets a single lucky outcome masquerade as a repeatable edge. The fix isn't to pick one number over the other -- it's to report both, plus a look at the distribution's skew, so a reader can tell "consistently profitable" apart from "got lucky once."`,
    answer: `Not on its own -- the mean is being dominated by a single $380,000 outlier out of 200 trades, and the other 199 trades averaged roughly breakeven to slightly negative. Report the median trade P&L alongside the mean, and ideally the P&L contribution of the single best trade, since the median isn't distorted by one extreme outcome and gives a much more honest picture of what a typical trade in this strategy actually looks like.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(2)
trade_pnl = pd.Series(rng.normal(-50, 800, 199).tolist() + [380_000])

print(round(trade_pnl.mean(), 0))      # ~4200 -- dominated by the one outlier trade
print(round(trade_pnl.median(), 0))    # close to zero -- the typical trade's real experience

# how much of total P&L came from just the single best trade
total_pnl = trade_pnl.sum()
best_trade_share = trade_pnl.max() / total_pnl
print(round(best_trade_share, 3))      # a large fraction of total P&L from one trade

# a trimmed mean (drop the top/bottom couple of trades) is a middle ground between mean and median
trimmed_mean = trade_pnl.sort_values().iloc[2:-2].mean()
print(round(trimmed_mean, 0))`,
    trap: `Reporting only the mean trade P&L as evidence of a repeatable edge without also checking how concentrated total P&L is across trades -- a strategy can show a great average while actually having a near-zero hit rate of genuinely meaningful wins.`,
  },
  {
    id: "qr-analytics-20261027-information-ratio-vs-sharpe",
    module: "analytics",
    title: "Information ratio vs Sharpe ratio: skill relative to a benchmark's active risk vs return per unit of total risk",
    difficulty: "warmup",
    question: `A long-only equity strategy benchmarked against the S&P 500 has a Sharpe ratio of 0.9 and an information ratio of 1.4. Your PM says the IR is the more relevant number here. Why would that be true, and what exactly is each ratio measuring?`,
    thinking: `Sharpe divides total excess return (over the risk-free rate) by TOTAL return volatility -- it answers "how much risk did I take to earn this, full stop," and it doesn't care whether that risk looks like the benchmark's risk or not. Information ratio divides ACTIVE return (portfolio minus BENCHMARK, not risk-free rate) by the volatility of that active return, tracking error -- it answers "how much skill did I show relative to the thing I'm actually trying to beat." For a long-only manager mandated to track the S&P 500 closely, most of the Sharpe ratio's risk is just beta exposure to the market the manager was never trying to avoid -- that's not skill, it's the mandate. IR strips that out and isolates the actual stock-picking contribution, the right lens for a benchmark-relative mandate.`,
    answer: `Sharpe measures excess return over total portfolio volatility -- it includes the beta risk the manager took on just by holding the market. Information ratio measures active return (versus the benchmark, not cash) over tracking error -- the volatility of just the deviation from the benchmark. For a long-only manager mandated to track the S&P 500, most of their Sharpe's risk is unavoidable market exposure, not skill; IR isolates the stock-picking contribution alone, which is the right lens for a benchmark-relative mandate.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 252
benchmark_ret = rng.normal(0.0004, 0.01, n)
# the manager's returns track the benchmark closely but add a small,
# fairly steady stock-picking edge on top
active_edge = rng.normal(0.00015, 0.002, n)
portfolio_ret = benchmark_ret + active_edge

rf_daily = 0.00008

sharpe = (portfolio_ret.mean() - rf_daily) / portfolio_ret.std(ddof=1) * np.sqrt(252)

active_ret = portfolio_ret - benchmark_ret          # vs BENCHMARK, not cash
tracking_error = active_ret.std(ddof=1)
information_ratio = active_ret.mean() / tracking_error * np.sqrt(252)

print(round(sharpe, 2), round(information_ratio, 2))
# IR comes out much higher than Sharpe here -- almost all of the portfolio's
# total volatility is just beta to the benchmark, not the manager's own edge`,
    trap: `Computing information ratio using the risk-free rate instead of the benchmark return as the subtracted baseline -- that's just a slightly-off Sharpe ratio, not an information ratio, and it won't isolate the active skill component at all.`,
    followUp: `If the manager's mandate allowed meaningful net market exposure (not strictly benchmark-tracking), would IR or Sharpe be the more appropriate single number to evaluate them on, and why might you want both?`,
  },
  {
    id: "qr-analytics-20261028-overnight-vs-intraday-return-decomposition",
    module: "analytics",
    title:
      "Splitting a daily strategy's total return into its overnight (close-to-open) and intraday (open-to-close) components can reveal that the real edge lives somewhere you didn't expect",
    difficulty: "core",
    question: `A daily-rebalanced equity strategy shows a healthy total Sharpe. Before presenting it, your PM asks you to split the return into the part earned overnight (yesterday's close to today's open) versus intraday (today's open to today's close). Why would a PM ask for that specific split, and what would a result like "all the Sharpe is overnight, intraday is flat-to-negative" imply?`,
    thinking: `The total daily return is just the sum of the overnight gap return and the intraday session return, so decomposing it costs nothing mathematically -- it's purely a bookkeeping split of the same number you already have, using the open print as the dividing line. But the ECONOMIC interpretation of the two pieces is completely different: overnight return captures the reaction to information that accumulated while the market was closed (earnings releases, overnight news, other markets' moves) and is realized purely from holding a position through the close-to-open gap with zero ability to trade during that window, whereas intraday return reflects the market's actual continuous price discovery and liquidity dynamics during the session, where your strategy (if it trades intraday at all) could in principle adjust its position. If all the edge is overnight and intraday is flat or negative, that's a strong, specific finding: it suggests the signal's actual information content is about overnight-arriving information, and that the position is essentially a hold-through-the-gap bet rather than something that benefits from intraday trading skill -- which has real implications for execution (no need for sophisticated intraday execution algos if the edge isn't intraday) and for capacity (overnight liquidity at the open print is a different, often scarcer, constraint than continuous intraday liquidity).`,
    answer: `A PM asks for this split because it's a free, purely arithmetic decomposition (overnight plus intraday equals total) that reveals WHERE the edge economically lives. If all the Sharpe is overnight and intraday is flat-to-negative, the signal's information content is really about news that arrives while markets are closed, and the strategy is functionally a hold-through-the-close-to-open-gap bet rather than one that benefits from intraday trading. That reshapes both the execution story (no need for sophisticated intraday algos) and the capacity story (constrained by liquidity at the open print, not continuous intraday volume).`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(1)
n = 500
prev_close = 100 + np.cumsum(rng.normal(0, 1, n))
opens = prev_close * (1 + rng.normal(0.0008, 0.004, n))    # overnight gap, has the real edge here
closes = opens * (1 + rng.normal(0.0, 0.006, n))             # intraday session, pure noise by construction

overnight_ret = opens / prev_close - 1
intraday_ret = closes / opens - 1
total_ret = closes / prev_close - 1

# sanity check: the two pieces should recombine into (approximately) the total,
# since this is all just a relabeling of prices already on hand, not new information
print(np.allclose(total_ret, (1 + overnight_ret) * (1 + intraday_ret) - 1))
# True

def sharpe(r: pd.Series) -> float:
    return r.mean() / r.std(ddof=1) * np.sqrt(252)

print(round(sharpe(pd.Series(overnight_ret)), 2))
print(round(sharpe(pd.Series(intraday_ret)), 2))
print(round(sharpe(pd.Series(total_ret)), 2))
# overnight Sharpe meaningfully positive, intraday Sharpe near zero --
# the decomposition shows the edge lives entirely in the gap, not the session`,
    trap: `Treating the overnight/intraday split as if it required new data or a new model -- it's purely arithmetic on prices already on hand (open and close), and skipping it because it "seems like extra work" leaves a real diagnostic insight on the table for free.`,
    followUp: `If the strategy instead showed the opposite pattern -- edge entirely intraday, overnight flat -- would that change which benchmark (a close-to-close index return, or something else) is the more appropriate one to compare the strategy's Sharpe against?`,
  },
  {
    id: "qr-analytics-20261029-marginal-contribution-to-risk-mctr",
    module: "analytics",
    title:
      "Summing each position's standalone volatility to 'explain' total portfolio volatility ignores correlation entirely -- marginal contribution to risk (MCTR) is the number that actually adds up to total risk",
    difficulty: "core",
    question: `A PM asks which three positions are driving most of the portfolio's volatility. You rank positions by their own standalone annualized vol and report the top three. The PM points out that one of those three is a small, well-hedged position that barely moves the total number, while a much bigger driver of portfolio risk isn't even on your list. What's wrong with ranking by standalone vol, and what should you compute instead?`,
    thinking: `Standalone volatility of a position completely ignores how that position's returns CORRELATE with the rest of the book -- a position can have high standalone vol but mostly offset an opposite exposure elsewhere in the portfolio, contributing little to total portfolio variance, while a position with modest standalone vol that's highly correlated with the portfolio's dominant risk factor can contribute disproportionately. The correct decomposition is marginal contribution to risk (MCTR): for portfolio variance written as w'*Sigma*w, each position's contribution to total portfolio VOLATILITY (not variance) is w_i times (Sigma*w)_i, divided by portfolio vol -- and these per-position contributions sum EXACTLY to total portfolio volatility, so it's a true decomposition, not just a loosely related ranking. This matters practically because it tells a PM which positions to actually trim to reduce risk fastest (the ones with the largest MCTR, not the largest standalone vol), and it can reveal that a position's reported standalone vol is a misleading guide to its real contribution once you account for what it's correlated with.`,
    answer: `Standalone volatility ignores correlation with the rest of the book, so a position highly correlated with the portfolio's dominant risk can be a bigger true risk driver than its standalone vol suggests, while a high-standalone-vol but well-hedged position barely moves total risk. The right tool is marginal contribution to risk (MCTR): each position's contribution to total portfolio volatility is w_i times (Sigma*w)_i divided by portfolio vol, using the full covariance matrix -- and these contributions sum exactly to total portfolio volatility, making it a true decomposition rather than an approximate ranking. Trim by MCTR, not standalone vol, to reduce risk fastest.`,
    python: `import numpy as np

tickers = ["A", "B", "C"]
weights = np.array([0.5, 0.3, -0.2])          # portfolio weights, net dollar fraction
cov = np.array([
    [0.04, 0.015, -0.01],
    [0.015, 0.09, 0.00],
    [-0.01, 0.00, 0.01],
])                                              # annualized covariance matrix

portfolio_var = weights @ cov @ weights
portfolio_vol = np.sqrt(portfolio_var)

standalone_vol = np.sqrt(np.diag(cov))          # ignores correlation entirely
mctr = (weights * (cov @ weights)) / portfolio_vol   # the correct decomposition

print(dict(zip(tickers, standalone_vol.round(3))))
# standalone vol ranks C as lowest-risk in isolation
print(dict(zip(tickers, mctr.round(3))))
# MCTR can rank C very differently once its correlation with A and B is priced in

print(round(mctr.sum(), 4), round(portfolio_vol, 4))
# these match exactly -- MCTR is a true decomposition of total portfolio vol, not a heuristic`,
    trap: `Reporting standalone vol rankings as a risk-contribution answer because the numbers are easier to compute and explain -- they'll agree with MCTR only in the special case of zero cross-correlation, which is never actually true for a real book.`,
    followUp: `If a position's weight is negative (a short), can its MCTR also be negative -- and if so, what does a negative marginal contribution to risk actually mean for the portfolio?`,
  },
  {
    id: "qr-analytics-20261030-hit-rate-vs-payoff-asymmetry-expectancy",
    module: "analytics",
    title:
      "A strategy with a 30% win rate can be strongly profitable, and one with a 70% win rate can lose money -- hit rate alone tells you almost nothing",
    difficulty: "hard",
    question: `A trend-following strategy wins only 32% of its trades but has run profitably for years. A separate mean-reversion strategy wins 68% of its trades but has been bleeding money. Your PM is confused because "more than half the trades win." Walk through why hit rate is the wrong single number here, and what you'd compute instead.`,
    thinking: `Expectancy per trade is p*avg_win - (1-p)*avg_loss, and hit rate is only ONE of the three numbers in that formula -- avg_win and avg_loss carry just as much weight, and trend-following and mean-reversion have structurally opposite payoff shapes. Trend-following tends to cut small losses fast and let winners run, so avg_win >> avg_loss; a 32% hit rate with, say, a 4:1 win/loss ratio gives expectancy = 0.32*4 - 0.68*1 = 0.60, solidly positive. Mean-reversion tends to take many small wins (reverting to fair value most of the time) but occasionally gets run over by a position that keeps moving against it, so avg_loss can dwarf avg_win; a 68% hit rate with a 1:5 win/loss ratio gives 0.68*1 - 0.32*5 = -0.92, solidly negative, DESPITE winning most of the time. The deeper subtlety for an interview: if position sizing isn't constant across trades (e.g., stops widen after a string of losses, or size scales with conviction), you can't even compute a clean avg_win/avg_loss from raw trade P&L without accounting for the size each trade was taken at -- a dollar-weighted expectancy and an equal-weighted-per-trade expectancy can disagree, and which one answers the PM's actual question (is the STRATEGY net profitable) is the dollar-weighted one.`,
    answer: `Hit rate is only one of three terms in expectancy = p*avg_win - (1-p)*avg_loss; the payoff RATIO (avg_win / avg_loss) matters just as much and the two strategies have opposite payoff shapes. Trend-following's low hit rate is paired with winners much larger than losers, giving positive expectancy; mean-reversion's high hit rate is paired with occasional large losses that dwarf the frequent small wins, giving negative expectancy despite winning most of the time. Always compute expectancy (ideally dollar-weighted, since position size can vary trade to trade) rather than quoting hit rate alone.`,
    python: `import numpy as np

rng = np.random.default_rng(2)

# trend-following: low hit rate, asymmetric payoff -- winners run, losses cut fast
tf_wins = rng.uniform(2, 6, 320)      # size of wins when it wins
tf_losses = rng.uniform(0.5, 1.5, 680)  # size of losses when it loses
tf_pnl = np.concatenate([tf_wins, -tf_losses])
print("trend-following hit rate:", (tf_pnl > 0).mean(), "expectancy:", tf_pnl.mean())

# mean-reversion: high hit rate, but occasional large blowups
mr_wins = rng.uniform(0.2, 0.8, 680)
mr_losses = rng.uniform(3, 8, 320)
mr_pnl = np.concatenate([mr_wins, -mr_losses])
print("mean-reversion hit rate:", (mr_pnl > 0).mean(), "expectancy:", mr_pnl.mean())
# higher hit rate, negative expectancy -- hit rate alone would mislead here`,
    trap: `Reporting or comparing strategies by hit rate because it's the single most intuitive, easiest-to-explain number -- it's also the one number in the expectancy formula that carries the LEAST information about whether the strategy makes money, and two strategies can have identical hit rates with opposite profitability depending on payoff asymmetry.`,
    followUp: `If stop-loss widths get wider after a losing streak (common in discretionary and some systematic risk-management overlays), how would that distort a naive equal-weighted avg_loss computed across all trades, and which trades would you need to weight differently to get a true dollar expectancy?`,
  },
  {
    id: "qr-analytics-20261031-mixing-daily-sharpe-intraday-drawdown-same-tearsheet",
    module: "analytics",
    title: "Reporting a daily-return Sharpe next to an intraday-equity-curve max drawdown mixes two different sampling frequencies",
    difficulty: "core",
    question: `Your tearsheet reports a Sharpe of 2.1 computed from end-of-day returns, and a max drawdown of -8% computed from your intraday (1-minute) equity curve, because that's the data each metric happened to be easiest to compute from. A PM asks why the drawdown looks so much worse than what the daily P&L series alone would suggest. What's the mismatch, and does it mean one of the two numbers is wrong?`,
    thinking: `Neither number is wrong in isolation -- Sharpe on daily returns and max drawdown on an intraday curve are each internally valid -- but they're not computed on observations of the same granularity, so putting them side by side as "the risk profile of this strategy" implicitly invites a comparison the numbers don't support. A daily-close-to-daily-close equity curve can net out a large INTRADAY swing that fully round-trips by the close -- the strategy was down 8% mid-day and back to roughly flat by the end-of-day print the Sharpe is computed from -- so the daily series simply never "sees" that drawdown at all; it's not smoothed away by some statistical property of Sharpe, it's structurally invisible to a metric computed from a coarser sampling grid. The fix isn't picking one series as "correct," it's being explicit in the tearsheet about which observation frequency backs each number, since a PM making risk decisions off the Sharpe alone would be missing a real intraday risk the strategy is actually taking.`,
    answer: `Neither number is wrong -- they're computed from different sampling frequencies, and a drawdown that fully round-trips within a single day is real intraday risk that's structurally invisible to a metric built from daily closes, not a flaw in the daily Sharpe calculation. The fix is labeling each metric with the frequency it's computed from in the tearsheet, and ideally also reporting drawdown computed from the SAME daily series the Sharpe uses, alongside the intraday number, so the PM sees both "close-to-close risk" and "true intraday risk" rather than one number silently blending the two.`,
    python: `import pandas as pd
import numpy as np

# one trading day: starts flat, dives 8% midday, recovers to roughly flat by the close
minute_path = np.concatenate([
    np.linspace(0, -0.08, 120),     # morning drawdown
    np.linspace(-0.08, 0.001, 120), # afternoon recovery, ends barely positive
])
intraday_curve = pd.Series(1 + minute_path)

daily_close_return = intraday_curve.iloc[-1] / intraday_curve.iloc[0] - 1
print(round(daily_close_return, 4))   # ~0.001 -- the daily series sees almost nothing happen

intraday_max_dd = (intraday_curve / intraday_curve.cummax() - 1).min()
print(round(intraday_max_dd, 4))      # ~-0.08 -- the SAME day shows a real 8% intraday drawdown`,
    trap: `Treating "the tearsheet looks internally inconsistent" as a bug to debug in the drawdown calculation -- the inconsistency is real and informative (different sampling frequencies reveal different risks), not a computation error to be reconciled away.`,
    followUp: `If the strategy trades intraday but reports P&L to investors only once a day, which drawdown number -- daily-close or intraday -- is actually the more honest representation of the risk investors are exposed to, given they can't redeem mid-day?`,
  },
  {
    id: "qr-analytics-20261101-raroc-risk-capital-normalization",
    module: "analytics",
    title: "RAROC-style return-on-risk-capital: comparing books with very different leverage on common footing",
    difficulty: "warmup",
    question: `Your fund runs a 1.2x-gross equity long-short book next to a futures overlay book that runs 8x gross notional, since futures are capital-efficient and a small margin deposit controls a large notional. Comparing the two books' returns on NAV makes the futures book look dramatically better. Is that a fair comparison, and what would you report instead?`,
    thinking: `Return on NAV answers "how much did this book make per dollar of the fund's total capital," which is exactly the number you want for capital allocation across the fund as a whole, but it's a poor way to judge whether a book's INVESTMENT PROCESS is actually good, because it bakes in how much leverage that book happens to run, and leverage is a dial, not a skill. A futures book posting only margin as collateral can show a huge return on the tiny slice of NAV it actually consumes while using very little genuine risk capital, making a mediocre underlying strategy look spectacular purely from leverage, the same logic as "scaling leverage doesn't change Sharpe" expressed through a capital-allocation lens instead of a risk lens. A RAROC-style metric fixes this by normalizing return by RISK CAPITAL EMPLOYED (margin posted, or a VaR-based risk-capital estimate) rather than by total NAV, so both books are compared on how efficiently they used the capital each one actually put at risk.`,
    answer: `Return on NAV conflates investment skill with leverage -- a capital-efficient futures book can look dramatically better purely because it deploys a small fraction of NAV as margin for a large notional exposure, not because its underlying signal is actually stronger. Report a RAROC-style metric instead: P&L divided by risk capital actually employed (margin posted, or a VaR-based risk-capital estimate), which puts both books on the same footing by measuring return per unit of capital each one genuinely put at risk.`,
    python: `equity_book = {"pnl": 9_000_000, "margin_used": 60_000_000, "nav_allocated": 100_000_000}
futures_book = {"pnl": 6_000_000, "margin_used": 8_000_000, "nav_allocated": 100_000_000}

for name, book in [("equity", equity_book), ("futures", futures_book)]:
    return_on_nav = book["pnl"] / book["nav_allocated"]
    # RAROC: normalize by risk capital actually employed (margin here, a VaR-based
    # risk-capital estimate in a fuller treatment), not by total allocated NAV
    raroc = book["pnl"] / book["margin_used"]
    print(name, "return on NAV:", round(return_on_nav, 4), " RAROC:", round(raroc, 4))

# return on NAV: equity 0.0900, futures 0.0600 -- futures looks worse here
# RAROC:         equity 0.1500, futures 0.7500 -- futures actually used its tiny risk
# capital far more efficiently; the "worse" NAV return was just under-levered relative
# to how much capital the strategy's edge could actually support`,
    trap: `Treating "return on NAV" as the universally correct performance number -- it's the right lens for fund-level capital allocation decisions, but comparing strategies or desks on it conflates how good the signal is with how much leverage the vehicle happens to employ, which RAROC is specifically designed to strip out.`,
    followUp: `If the futures book's margin requirement spikes during a volatility shock, as margin requirements do, does its RAROC mechanically improve, worsen, or stay flat relative to a calm period, holding the strategy's actual P&L generation constant?`,
  },
  {
    id: "qr-analytics-20261102-calmar-ratio-track-record-length-bias",
    module: "analytics",
    title: "Comparing Calmar ratios across strategies with different track-record lengths mechanically penalizes the longer one",
    difficulty: "hard",
    question: `You're comparing two strategies' Calmar ratios (annualized return divided by maximum drawdown over the full track record) to decide which has a better risk-adjusted profile. Strategy A has 3 years of history; Strategy B has 12 years, including the same underlying return process as A plus 9 earlier years. B's Calmar ratio looks worse. Is that necessarily telling you B's strategy is worse, or could the comparison itself be unfair?`,
    thinking: `Maximum drawdown is, by construction, a running maximum over the entire sample -- it can only grow or stay flat as you extend the window, since adding more history can only ever add a chance at a new, deeper trough, never retroactively shrink a drawdown that already happened. That means two strategies with genuinely identical underlying return-generating processes will, in expectation, show a worse (larger) max drawdown the longer their observed history is, purely from having had more opportunities to realize a bad stretch, with zero difference in actual skill or risk. Calmar divides by that number, so the longer-history strategy's Calmar ratio is mechanically biased downward relative to a shorter-history strategy, even under identical statistics -- comparing them head to head conflates sample length with risk-adjusted quality, exactly the kind of apples-to-oranges comparison that's easy to miss because both numbers look like clean, comparable ratios. The honest fix is comparing drawdown and Calmar over the same window length for both, or reporting a distribution of rolling-window max drawdowns rather than one full-sample figure.`,
    answer: `Not necessarily -- max drawdown can only grow or stay flat as the sample lengthens, so a strategy with a longer track record has mechanically had more chances to realize its worst historical stretch, deflating its Calmar ratio relative to a shorter-history strategy even under an identical underlying return process. Compare max drawdown (and Calmar) over the same window length for both strategies, or look at a distribution of rolling-window drawdowns, rather than comparing one full-sample figure that silently penalizes longer histories.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

def max_drawdown(returns):
    equity = np.cumprod(1 + returns)
    running_max = np.maximum.accumulate(equity)
    return (equity / running_max - 1).min()

def calmar(returns, periods_per_year=252):
    ann_return = (1 + returns.mean()) ** periods_per_year - 1
    mdd = max_drawdown(returns)
    return ann_return / abs(mdd)

# SAME underlying daily return process for both -- only the sample LENGTH differs
daily_returns = rng.normal(0.0003, 0.01, 252 * 12)   # 12 years of one strategy's returns

strategy_b_full = daily_returns                       # all 12 years
strategy_a_recent = daily_returns[-252 * 3:]           # just the last 3 years of the SAME process

print(round(calmar(strategy_a_recent), 3))   # looks better purely from a shorter window
print(round(calmar(strategy_b_full), 3))     # looks worse, despite being the identical process

# fair comparison: evaluate both over the SAME 3-year window
print(round(calmar(strategy_b_full[-252 * 3:]), 3))   # now directly comparable to strategy_a_recent`,
    trap: `Concluding a lower full-history Calmar ratio means a strategy has gotten structurally riskier or worse over time -- the mechanical "drawdown can only increase with more history" effect alone produces this pattern even with zero actual change in the strategy's risk profile.`,
    followUp: `If instead of comparing two different strategies you were tracking ONE strategy's Calmar ratio over time, recomputed on its full history every quarter, would you expect it to trend downward over the years even if nothing about the strategy's quality changed, purely from this same effect?`,
  },
  {
    id: "qr-analytics-20261103-drawdown-percent-vs-dollar",
    module: "analytics",
    title:
      "Max drawdown reported in percent terms vs in dollar terms can rank two strategies in opposite order once their NAVs have grown very differently",
    difficulty: "warmup",
    question: `Strategy A started at 10 million and is now at 50 million, with a worst drawdown of 8%. Strategy B started at 10 million and is now at 12 million, with a worst drawdown of 15%. Your PM asks "which one has had the worse drawdown?" Does percent or dollar terms give the more useful answer, and why might they disagree?`,
    thinking: `Percent drawdown measures the peak-to-trough decline relative to the NAV level AT THAT TIME, so it's a statement about the severity of the decline relative to however large the book happened to be when it occurred, which is exactly what you want for comparing the STRATEGY's risk profile independent of its current size. Dollar drawdown measures the same decline in absolute capital terms, which is what actually matters for things like margin calls, capital allocation decisions, or a PM's visceral sense of "how much money did we actually lose" -- and because Strategy A's NAV grew 5x, even an 8% drawdown late in its life could represent more real dollars lost than Strategy B's 15% drawdown on a much smaller NAV, depending on exactly when each drawdown happened. Neither framing is "more correct" in general; percent is the right lens for judging the strategy's inherent risk and comparing it across different capital levels or different strategies, while dollar terms is the right lens for judging the actual capital-at-risk impact on the fund as it's currently sized -- the PM's question needs a clarifying follow-up about which of those two things they're actually asking about.`,
    answer: `They can disagree because they measure different things: percent drawdown is the decline relative to NAV at the time it happened (the right lens for comparing strategy risk independent of size), while dollar drawdown is the decline in absolute capital (the right lens for capital-at-risk and margin impact). Strategy A's much larger current NAV means an 8% drawdown could represent more real dollars than Strategy B's 15% drawdown on a smaller book, depending on when each drawdown occurred -- report both, and clarify which question the PM actually means before picking one number.`,
    trap: `Assuming the higher PERCENT number always means "the worse drawdown" in every sense that matters -- that's true for comparing strategy risk profiles, but it can be the wrong framing entirely when the real question is about capital impact on the fund as currently sized.`,
    followUp: `If Strategy A's 8% drawdown happened back when its NAV was still only 15 million, while Strategy B's 15% drawdown happened recently at its current 12 million NAV, how would you decide which strategy's drawdown history is more relevant to worry about going forward?`,
  },
  {
    id: "qr-analytics-20261104-sharpe-annualization-missing-days",
    module: "analytics",
    title: "Annualizing a Sharpe ratio when the return series has gaps",
    difficulty: "warmup",
    question: `You compute a strategy's daily Sharpe ratio as mean(daily_returns) / std(daily_returns) and annualize it by multiplying by sqrt(252), the standard convention. Your return series spans exactly one calendar year but is missing returns for 15 scattered days (some data vendor outages, a few days the strategy was flat and got dropped instead of recorded as zero). Is sqrt(252) still the right annualization factor?`,
    thinking: `The sqrt(252) convention implicitly assumes every return in your sample represents one ordinary trading day drawn from the same return-generating process, and that there are 252 such days in a year -- it says nothing about what to do when some days are simply ABSENT from the array rather than present-and-zero. If you compute mean and std over only the 237 days you actually have and then multiply by sqrt(252), you're implicitly assuming the 15 missing days would have looked statistically just like the 237 you kept, which may or may not be true depending on WHY they're missing: a random vendor outage is probably a fair assumption, but "days the strategy was flat and got dropped" is not missing-at-random at all -- it's systematically removing exactly the LOW-variance, zero-mean observations, which shifts your estimate of mean and std relative to what they'd be if those flat days were correctly included as zeros, and the Sharpe calculation is corrupted before annualization even enters the picture. The annualization factor itself (sqrt of however many periods are actually in a year) is usually fine to leave as sqrt(252); the real fix is making sure the INPUT array correctly represents every trading day, including the flat ones as explicit zeros, rather than silently treating "missing" and "zero" as interchangeable.`,
    answer: `sqrt(252) itself isn't really the broken part -- the problem is upstream. Dropping the flat-return days entirely (instead of recording them as explicit zeros) selectively removes low-variance, zero-mean observations from the sample, which shifts the measured mean and std and corrupts the Sharpe before you ever annualize it. Fix the input series first (reindex onto the full trading calendar and fill genuinely flat/no-trade days with explicit zeros, distinguishing them from real data outages you'd need to handle separately), then sqrt(252) annualization is fine as-is.`,
    python: `import numpy as np

rng = np.random.default_rng(3)
full_calendar_returns = rng.normal(0.0004, 0.01, 252)
full_calendar_returns[::20] = 0.0   # every 20th day the strategy sat flat -- a real zero, not missing

# simulate the bug: the "flat" days got silently dropped instead of recorded as 0.0
is_flat = full_calendar_returns == 0.0
dropped_series = full_calendar_returns[~is_flat]

sharpe_correct = full_calendar_returns.mean() / full_calendar_returns.std(ddof=1) * np.sqrt(252)
sharpe_with_dropped_flats = dropped_series.mean() / dropped_series.std(ddof=1) * np.sqrt(252)

print(round(sharpe_correct, 3), round(sharpe_with_dropped_flats, 3))
# dropping the flat days shifts both the mean and the measured vol -- the reported
# Sharpe changes even though nothing about the strategy's actual behavior changed`,
    trap: `Fixating on whether sqrt(252) is the "right" number (and debating sqrt(251) vs sqrt(252) vs sqrt(260)) when the actual error is upstream in which observations made it into the array at all -- a correct annualization constant applied to a corrupted sample is still corrupted.`,
    followUp: `If the 15 missing days were genuinely random vendor outages (not systematically-dropped flat days), would reindexing and leaving them as NaN (dropped from the mean/std calculation) be fine, or does even random-missingness change what sqrt(252) is implicitly assuming?`,
  },
  {
    id: "qr-analytics-20261105-tracking-error-stale-benchmark-reconstitution",
    module: "analytics",
    title: "Tracking error measured against an infrequently-reconstituted benchmark understates true active risk between reconstitution dates",
    difficulty: "warmup",
    question: `Your fund tracks a small-cap benchmark that's reconstituted (its constituent list refreshed) once a quarter. You compute daily tracking error as the standard deviation of (portfolio return minus benchmark return) using the benchmark's current constituent weights throughout the quarter. A colleague argues this quietly understates your true active risk in the weeks right before the next reconstitution. Why would that be true?`,
    thinking: `Tracking error measures how much your portfolio's return deviates from the benchmark's return, but the benchmark's weights used in that calculation are only refreshed once a quarter, while the real-world facts that should determine "what the benchmark actually represents" -- which small-caps have grown too large to belong, which have shrunk or gone private, M&A activity -- are changing continuously. In the weeks right before a reconstitution, the benchmark you're measuring against increasingly reflects a stale snapshot of the small-cap universe rather than its current economic reality, so your portfolio (if it's built or updated more frequently, reacting to more current information) can diverge from that stale benchmark in ways that are really about the BENCHMARK being out of date, not about your portfolio taking on genuinely new active risk relative to a fair, current comparison. This makes measured tracking error in the pre-reconstitution weeks a mix of two different things tangled together -- your genuine active positioning, and benchmark staleness drift that has nothing to do with your skill or risk-taking -- and a PM reading the number as pure "active risk" without separating the two can misjudge how much risk the fund is actually taking.`,
    answer: `Because the benchmark's constituent weights are only refreshed quarterly, the gap between reconstitutions grows and the benchmark increasingly represents a stale snapshot of the small-cap universe rather than its current economic reality. Measured tracking error in the weeks before reconstitution blends two different things -- your genuine active positioning and benchmark staleness drift that has nothing to do with your actual risk-taking -- so expect (and discount) a seasonal pattern of elevated apparent tracking error right before each reconstitution rather than reading it as rising active risk.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(5)
days_since_reconstitution = np.arange(63)   # one quarter, trading days

# benchmark staleness grows linearly as names drift further from their
# reconstitution-day classification the longer the list goes unrefreshed
staleness_drag = 0.0002 * days_since_reconstitution   # a toy growing bias term
portfolio_return = rng.normal(0.0005, 0.01, 63)
benchmark_return = portfolio_return - staleness_drag + rng.normal(0, 0.002, 63)

active_return = portfolio_return - benchmark_return
rolling_te = pd.Series(active_return).rolling(10).std() * np.sqrt(252)
print(rolling_te.dropna().round(4).tolist())
# tracking error estimates climb over the quarter even though nothing about
# the fund's own active positioning necessarily changed`,
    trap: `Reading a steadily rising tracking-error number over the course of a quarter as evidence the fund is taking on progressively more active risk, and responding by trimming active positions, when the actual driver may be the benchmark itself drifting further from a fair current snapshot the longer it goes unrefreshed.`,
    followUp: `If you switched to a benchmark provider that reconstitutes monthly instead of quarterly, would you expect average measured tracking error to fall, and does that change by itself tell you anything real about whether the fund's actual risk-taking changed?`,
  },
  {
    id: "qr-analytics-20261106-incentive-fee-high-water-mark-net-returns",
    module: "analytics",
    title: "Converting gross fund returns to what an investor actually keeps, once a 20% incentive fee with a high-water mark is applied",
    difficulty: "core",
    question: `A fund reports gross monthly returns. Its fee structure charges a 20% performance fee on any NEW net asset value gain above the investor's prior HIGH-WATER MARK (the highest NAV ever previously reached), with no fee at all on a month that doesn't clear that mark, and never a refund when NAV falls. Given a sequence of monthly gross returns, how do you compute the investor's NAV path net of fees, and why can a fund with a strong-looking average gross return still leave an investor with mediocre net performance?`,
    thinking: `Build this as a running simulation, not a per-month formula, because the fee depends on a path-dependent reference that only moves up. Walk month by month: grow net asset value by the gross return, compare it to the high-water mark seen so far; if it clears the old mark the fund takes twenty percent of the amount above that mark and the mark resets to the new, post-fee value; if the value stays below the mark, no fee is taken even on a gain month, since the fund has not yet made the investor whole from an earlier drawdown. This hides an asymmetry averaging gross returns misses: a volatile fund with drawdowns and recoveries that merely climb back to the old high pays itself on every new high but takes zero fee on recoveries, while the investor absorbs every drawdown fully but keeps only eighty percent of each new gain.`,
    answer: `Simulate it path-dependently: grow net asset value by the gross return, and only when it exceeds the existing high-water mark does the fund take twenty percent of the gain above that mark, after which the mark resets to the new value; a month that does not clear the prior mark pays no fee even if value rose, since the investor has not been made whole from an earlier drawdown. The investor absorbs every drawdown fully but keeps only eighty percent of each new high, so funds with identical average returns but different volatility can land at different net outcomes.`,
    python: `import pandas as pd

gross_monthly_returns = pd.Series([0.05, -0.03, 0.02, 0.06, -0.08, 0.10])
fee_rate = 0.20

nav = 1.0
high_water_mark = 1.0
net_navs = []

for r in gross_monthly_returns:
    nav *= (1 + r)                        # grow NAV by this month's gross return
    if nav > high_water_mark:
        gain_above_hwm = nav - high_water_mark
        fee = fee_rate * gain_above_hwm   # fee only on the NEW slice above the old peak
        nav -= fee                         # fee comes out of the fund's NAV
        high_water_mark = nav              # the mark only ever moves UP, to the post-fee NAV
    # else: nav <= high_water_mark -- no fee at all this month, mark stays where it was
    net_navs.append(nav)

net_nav_series = pd.Series(net_navs, index=gross_monthly_returns.index)
gross_nav_series = (1 + gross_monthly_returns).cumprod()

print(gross_nav_series)
print(net_nav_series)
# the gap between the two grows specifically on months that set a NEW high,
# and stays flat through drawdown-and-recovery stretches that never exceed the old peak`,
    trap: `Computing the performance fee as 20% of each individual positive month's return, independent of the high-water mark -- that double-charges the investor through every drawdown-and-recovery cycle, since a fund could lose money every other month and still collect a fee on every single up month, something no real high-water-mark fee structure allows.`,
    followUp: `If the fund also charges a flat 2% annual MANAGEMENT fee (accrued monthly on NAV regardless of performance), where in this month-by-month simulation does that fee get applied relative to the incentive fee and the high-water mark check -- before or after?`,
  },
  {
    id: "qr-analytics-20261107-long-short-sharpe-decomposition",
    module: "analytics",
    title: "A long-short book's Sharpe ratio doesn't decompose into the long leg's Sharpe plus the short leg's Sharpe, because their covariance changes the combined variance",
    difficulty: "core",
    question: `Your long leg earns a Sharpe of 1.2 and your short leg (as its own standalone P&L stream) earns a Sharpe of 0.9. Someone suggests the combined long-short book should have a Sharpe somewhere between the two, maybe their average. Is that a reasonable estimate, and what would you actually need to compute instead?`,
    thinking: `Sharpe ratio is return over volatility, and neither piece of that ratio combines additively across two return streams the way the suggestion implicitly assumes -- the combined book's expected return IS the simple sum of the two legs' expected returns, that part is linear, but the combined book's volatility is the square root of a quadratic form involving both legs' individual variances AND their covariance, so you cannot get the combined Sharpe from the two standalone Sharpes without knowing how the legs move together. If the long and short legs are negatively correlated, which a well-constructed long-short book usually wants since that's exactly what makes the combination lower-risk than either leg alone, the combined Sharpe can end up HIGHER than either individual leg's Sharpe -- the diversification benefit, not an average. Averaging two Sharpes while ignoring their correlation throws away the one number, the covariance between the legs, that the whole point of running both legs together was supposed to exploit.`,
    answer: `No -- Sharpe ratios don't average across combined return streams because volatility combines through a covariance term, not linearly. The combined book's return is the sum of the two legs' returns, but its variance is var(long) + var(short) + 2*cov(long, short), so you need the actual covariance between the two legs' return series to get the true combined Sharpe. If the legs are negatively correlated, as a well-built long-short book usually is, the combined Sharpe can exceed either leg's standalone Sharpe -- that diversification benefit is lost entirely by averaging.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(4)
n = 252

# the short leg is constructed to be negatively correlated with the long leg --
# that's the whole point of running both: offsetting common-factor risk
common_factor = rng.normal(0, 0.01, n)
long_ret = pd.Series(0.0008 + common_factor + rng.normal(0, 0.006, n))
short_ret = pd.Series(0.0005 - common_factor + rng.normal(0, 0.006, n))  # offsets the long leg's factor exposure

combined_ret = long_ret + short_ret

def sharpe(r: pd.Series) -> float:
    return r.mean() / r.std() * np.sqrt(252)

long_sharpe = sharpe(long_ret)
short_sharpe = sharpe(short_ret)
naive_average = (long_sharpe + short_sharpe) / 2
actual_combined_sharpe = sharpe(combined_ret)

print("long leg Sharpe:", round(long_sharpe, 2))
print("short leg Sharpe:", round(short_sharpe, 2))
print("naive average of the two:", round(naive_average, 2))
print("actual combined Sharpe:", round(actual_combined_sharpe, 2))
print("leg correlation:", round(long_ret.corr(short_ret), 2))
# the actual combined Sharpe comes in ABOVE both individual legs --
# the averaging approach has no way to capture that diversification gain`,
    trap: `Estimating the combined Sharpe from each leg's standalone Sharpe and a GUESSED correlation instead of the actual historical covariance between the two realized return series -- the sign and magnitude of that covariance term dominate the answer, and a rough guess, especially assuming independence (zero correlation), can be badly wrong in either direction.`,
    followUp: `If the long and short legs are run by two different PMs with different, overlapping-but-not-identical holding periods, how would you even construct a well-defined daily covariance between the two legs' return series to plug into this formula?`,
  },
  {
    id: "qr-analytics-20261108-deflated-sharpe-ratio-trials",
    module: "analytics",
    title: "The Deflated Sharpe Ratio: adjusting an in-sample Sharpe for how many strategy variants you actually tried, plus the return series' own skew and kurtosis",
    difficulty: "hard",
    question: `You tested 200 variants of a strategy (different lookbacks, thresholds, universes) during research and are presenting the single best one's Sharpe ratio to your PM. The PM asks: "how do I know this isn't just the best of 200 noisy draws?" What's the Deflated Sharpe Ratio, and what two things does it adjust for that a plain Sharpe ratio with a t-stat doesn't?`,
    thinking: `The Deflated Sharpe Ratio starts from the same idea as a trials-based reality check -- that selecting the best of many attempts inflates the expected maximum Sharpe you'd see by pure luck even with zero true skill -- but packages it as a single adjusted statistic using an analytic approximation for the expected maximum of N approximately-normal order statistics, which grows with log(N), so testing 200 variants instead of 20 meaningfully raises the bar for what counts as a believable result. On top of that trials correction, it also adjusts the Sharpe ratio's own standard error for the return series' skewness and excess kurtosis, because a Sharpe ratio's true sampling variance depends on higher moments, not just variance alone -- a strategy with fat-tailed or negatively skewed returns has a noisier Sharpe than the plain normal-returns formula implies, so its measured Sharpe needs to clear a higher bar. The output is effectively "probability this Sharpe is genuinely positive," correcting for both the number of trials and the non-normality of the specific series being judged.`,
    answer: `The Deflated Sharpe Ratio adjusts a strategy's observed Sharpe for two things a plain Sharpe-with-t-stat ignores: the number of independent trials searched over (benchmarked against the expected maximum of N trials under the null, which rises with log(N), not linearly), and the return series' own skewness and kurtosis, which change the Sharpe ratio's true standard error away from the normal-returns assumption. The result is roughly "probability this Sharpe is genuinely above zero," after both corrections.`,
    trap: `Reporting the Deflated Sharpe Ratio using the number of variants you happened to log as N, when the actual search was far more exploratory (you tried many more combinations informally before settling on the 200 you wrote down) -- the trials correction is only as honest as the trial count you feed it, and undercounting silently understates how much the Sharpe needs to be deflated.`,
    followUp: `If two researchers tested the exact same 200 variants but one of them had a strong prior reason (from theory, not from looking at results) to expect variant #137 to work best, should their deflated Sharpe calculations differ, and if so how?`,
  },
  {
    id: "qr-analytics-20261109-mean-vs-median-daily-pnl",
    module: "analytics",
    title: "Mean vs median daily P&L: surfacing a tail-loss-driven skew that an identical average hides",
    difficulty: "warmup",
    question: `Two strategies both show the same average daily P&L on their tearsheet. Strategy A's daily P&L is tightly clustered around that average every day. Strategy B makes small steady gains most days and occasionally takes one huge loss on an earnings surprise, averaging out to the same number. Why does reporting only the MEAN daily P&L hide this difference, and what's a simple second number that surfaces it?`,
    thinking: `The mean is a sum divided by a count, so it weighs every day equally regardless of how the distribution of days actually looks -- it's mathematically correct that both strategies average the same P&L, but "average" is doing a lot of hiding here, because strategy B's mean is being pulled toward its small everyday gains while a handful of rare, severe loss days drag it back down to match A, even though the TYPICAL day for B looks nothing like A's typical day. The median answers a different question than the mean -- "what does a representative day actually look like" instead of "what's the arithmetic center of mass" -- so reporting median alongside mean daily P&L surfaces exactly this skew: a median well above the mean flags that a strategy's reported average is being dragged down by a minority of bad tail days, precisely B's profile, while A's mean and median would sit close together.`,
    answer: `The mean treats every day as equally informative about the "typical" outcome, so two very differently-shaped distributions can share the same mean even though one is driven by frequent small gains with a few severe tail losses pulling the average down. Reporting the median daily P&L alongside the mean surfaces this: a median well above the mean flags that most days are better than the average suggests, and a handful of bad tail days are doing the dragging -- exactly strategy B's profile, where A's mean and median would be nearly identical.`,
    python: `import numpy as np

rng = np.random.default_rng(11)

# A: tightly clustered gains, no tail
pnl_a = rng.normal(loc=1000, scale=300, size=252)

# B: small steady gains most days, with a few rare severe losses --
# constructed to land on roughly the same MEAN as A
pnl_b = np.full(252, 1200.0)
tail_days = rng.choice(252, size=5, replace=False)
pnl_b[tail_days] = -40000.0  # rare earnings-surprise blowups

print("mean daily PnL   A:", round(pnl_a.mean(), 1), " B:", round(pnl_b.mean(), 1))
print("median daily PnL A:", round(np.median(pnl_a), 1), " B:", round(np.median(pnl_b), 1))
# A: mean and median nearly identical -- no hidden skew
# B: median is far ABOVE the mean -- a few bad days are dragging the average down`,
    trap: `Assuming a mean-median gap always means the distribution is bad or dangerous -- the gap is a symptom of skew, not a verdict on its own; a strategy short tail risk (small steady premium, rare large losses) and one long tail risk (frequent small losses, rare large gains) both produce a mean-median gap, in opposite directions, and the tearsheet needs to say which one you're looking at.`,
    followUp: `If you additionally reported the skewness statistic itself rather than just comparing mean and median by eye, would that capture everything the mean-median comparison does, or does skewness miss something a direct comparison catches?`,
  },
  {
    id: "qr-analytics-20261110-mismatched-windows-return-vol-sharpe",
    module: "analytics",
    title: "A tearsheet's headline Sharpe mixes a since-inception return with a trailing-one-year volatility -- why using different time windows in the numerator and denominator breaks the ratio",
    difficulty: "core",
    question: `A tearsheet reports annualized return as the strategy's since-inception CAGR (3 years of history) and annualized volatility as the trailing 1-year realized vol, then divides one by the other to headline "Sharpe 2.1." What's wrong with that number, and why isn't it a real Sharpe ratio?`,
    thinking: `A Sharpe ratio is defined as the return and volatility of the SAME return stream over the SAME period -- it's a statement about one consistent distribution of outcomes, where the numerator and denominator are two different moments (mean and standard deviation) of that one distribution. Computing the numerator over 3 years and the denominator over the most recent 1 year silently assumes the strategy's return and risk characteristics were stable across all 3 years, otherwise you're not describing any single period's actual risk-adjusted return at all -- you're describing a number that doesn't correspond to any period that actually happened. If the strategy ran hot and volatile for its first 2 years and has since calmed into a quiet, low-vol stretch, the resulting "Sharpe" combines the GOOD historical average return with the LOW recent volatility, mechanically inflating the ratio relative to either period's own honest Sharpe -- it's not measuring skill or even one real outcome, it's an artifact of which two windows happened to get multiplied together.`,
    answer: `A Sharpe ratio is only meaningful when the numerator and denominator describe the SAME period's return distribution. Mixing a 3-year since-inception return with a 1-year trailing volatility silently assumes return and risk were stable the whole time; if the strategy was more volatile earlier and has since calmed down, the combination mechanically inflates the ratio by pairing a return that includes the rough stretch with a volatility that excludes it. The fix is computing both over the identical window -- trailing 1-year Sharpe, or since-inception Sharpe, but never one of each.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)

# first 2 years: higher vol; most recent year: calmer
returns_early = pd.Series(rng.normal(0.0006, 0.018, 504))   # ~2 years, higher vol
returns_recent = pd.Series(rng.normal(0.0004, 0.006, 252))   # ~1 year, lower vol
full_history = pd.concat([returns_early, returns_recent], ignore_index=True)

ann_return_since_inception = full_history.mean() * 252
ann_vol_trailing_1y = returns_recent.std(ddof=1) * np.sqrt(252)

# WRONG: numerator from the full 3-year history, denominator from the recent 1-year slice
mismatched_sharpe = ann_return_since_inception / ann_vol_trailing_1y

# RIGHT: both computed over the SAME trailing 1-year window
ann_return_trailing_1y = returns_recent.mean() * 252
honest_sharpe_1y = ann_return_trailing_1y / ann_vol_trailing_1y

print("mismatched-window 'Sharpe':", round(mismatched_sharpe, 2))
print("honest trailing-1y Sharpe:  ", round(honest_sharpe_1y, 2))
# the mismatched version is inflated by borrowing the higher early-period return`,
    trap: `Assuming the fix is just "use longer history for both" -- using 3 years for both numerator and denominator is a legitimate, internally consistent choice (a true 3-year Sharpe), and so is using 1 year for both; the bug isn't which window length you pick, it's using a DIFFERENT window for the numerator than the denominator.`,
    followUp: `If the strategy's vol genuinely did structurally decline (a real regime change, not noise), is reporting the trailing-1-year Sharpe more honest than the since-inception Sharpe, or does that choice just swap one framing problem for a different one?`,
  },
  {
    id: "qr-analytics-20261111-sortino-vs-sharpe-skew-disagreement",
    module: "analytics",
    title: "Sortino ratio vs Sharpe ratio: a strategy with large positive skew can look much better on one than the other, and that's not a bug in either number",
    difficulty: "warmup",
    question: `Two strategies have the same Sharpe ratio. Strategy A has a smooth, roughly symmetric return distribution. Strategy B has frequent small losses and occasional large gains (positive skew). A teammate computes the Sortino ratio for both and finds B's is noticeably higher than A's, even though their Sharpes match. Is this a sign something's wrong with the calculation?`,
    thinking: `Sharpe divides excess return by total standard deviation, which penalizes upside and downside volatility equally -- a strategy's big positive months count against it in the denominator exactly as much as big negative months would. Sortino instead divides by downside deviation only (volatility computed just from returns below some target, typically zero), so it stops penalizing the upside swings entirely. A positively-skewed return stream like B's has a lot of its total variance concentrated in the GOOD tail (the occasional large gains), which Sharpe punishes but Sortino doesn't -- so Sortino rewards exactly the skew pattern Sharpe is blind to and treats as a cost. This isn't either ratio malfunctioning; it's the two metrics disagreeing about something real and disclosed in the distribution's shape, which is why a quant shop looking at a strategy with a big Sharpe/Sortino gap in this direction will specifically go check the skew and kurtosis, not assume a calculation error.`,
    answer: `This isn't a bug -- Sharpe's denominator (total standard deviation) penalizes upside and downside volatility equally, while Sortino's denominator (downside deviation only) stops penalizing the upside. A positively-skewed strategy like B has a lot of its variance sitting in the good tail, which Sharpe treats as a cost but Sortino doesn't, so the Sortino-Sharpe gap is itself informative: it's flagging that B's volatility is disproportionately upside, which is exactly what checking the return distribution's skew would independently confirm.`,
    trap: `Treating a strategy with a much higher Sortino than Sharpe as straightforwardly "better" because the bigger number sounds like more edge -- the gap is really telling you about the SHAPE of the return distribution, and whether that shape is actually desirable (or sustainable, or a product of a few lucky tail events in a short sample) is a separate question the ratio comparison alone doesn't answer.`,
    followUp: `If strategy B's large gains are concentrated in just two or three outlier months in your sample, how would you check whether its favorable Sortino/Sharpe gap reflects a real structural edge versus a small-sample artifact that a slightly different backtest window would erase?`,
  },
  {
    id: "qr-analytics-20261112-annualized-turnover-interpretation",
    module: "analytics",
    title: "A tearsheet says 'annualized turnover: 18x' -- what that number means and why it can't be judged as high or low on its own",
    difficulty: "warmup",
    question: `A tearsheet reports "annualized turnover: 18x" for an equity long-short strategy. A PM who isn't a quant asks you: is that a lot? What do you tell them?`,
    thinking: `Turnover's unit is awkward until you convert it: it's total buy-plus-sell dollar activity over a period divided by average book size, so 18x over a year means you traded an amount equal to about eighteen times your capital -- which maps to an average holding period of roughly one over eighteen of a year, about three weeks. "Is that high" has no universal answer on its own, because it depends entirely on how fast the strategy's alpha actually decays: a signal that's stale within hours needs triple-digit turnover just to capture its own edge before it's gone, while an 18x turnover on a slow, multi-month signal means you're paying to trade far faster than the alpha's own horizon requires. The number only becomes a verdict once you pair it with the cost per unit of turnover -- turnover times cost in basis points is what actually hits net P&L, not turnover alone.`,
    answer: `Turnover of 18x/year means total buying-plus-selling activity over the year equals about 18 times the book's capital, which corresponds to an average holding period of roughly 1/18 of a year -- about three weeks. Whether that's "a lot" has no universal answer: it depends on how fast the underlying alpha decays (a short-horizon stat-arb signal might need 100x+ turnover to not leave money on the table, while an 18x turnover on a slow, multi-month alpha would mean overtrading) and on the actual cost per unit of turnover, since turnover times cost-in-bps is what hits net P&L, not turnover by itself.`,
    trap: `Answering "18x sounds high, lower is better" -- turnover isn't inherently good or bad; a strategy whose edge decays in days needs to trade fast to realize it at all, and capping its turnover to look more conservative would just throw away alpha before costs even enter the picture. The number is only informative paired with the alpha's own decay horizon and the per-trade cost.`,
    followUp: `If the tearsheet separately reports "turnover-adjusted cost: 140 bps/year," how would you combine that with the 18x turnover number to judge whether the strategy's trading style is actually a problem?`,
  },
  {
    id: "qr-analytics-20261113-capm-vs-multifactor-alpha-sign",
    module: "analytics",
    title: "A strategy's CAPM alpha and its Fama-French-style multi-factor alpha can disagree in sign, not just magnitude",
    difficulty: "hard",
    question: `A strategy shows a solidly positive CAPM alpha (regressing its returns on just the market factor) but a slightly negative alpha once you add size, value, and momentum factors to the regression. Which number is "right," and what does the disagreement actually tell you?`,
    thinking: `Alpha is defined relative to whatever risk model you regress against -- it's the intercept AFTER accounting for whatever factors are on the right-hand side, so it's not a fixed property of the strategy, it's a property of the strategy MINUS the specific risks the model controls for. CAPM alpha only strips out market beta, so if the strategy happens to load on, say, momentum or small-cap exposure, CAPM's single-factor alpha silently credits the strategy for returns that are actually just compensation for well-known, cheaply-replicable factor exposures, not genuine skill. Once you add those factors explicitly, the regression reassigns that return to its correct source, and what's left over -- the multi-factor alpha -- is a cleaner estimate of return NOT explained by any of the included, known risk premia. Neither number is "wrong" in isolation, but the multi-factor alpha is the more honest answer to "is this actually skill," and a sign flip specifically reveals that the strategy's apparent CAPM edge was substantially a disguised factor bet.`,
    answer: `Neither is universally "right" -- alpha is defined relative to whatever factors are in the regression, so CAPM alpha only nets out market beta, while the multi-factor alpha also nets out size, value, and momentum exposure. A sign flip between the two means the strategy's CAPM-measured edge was substantially explained by one of those known factor tilts rather than genuine skill; the multi-factor alpha is the more honest answer to whether there's anything left over once well-known, replicable risk premia are accounted for.`,
    python: `import numpy as np
import statsmodels.api as sm
import pandas as pd

rng = np.random.default_rng(1)
n = 1000
mkt = rng.normal(0.0004, 0.01, n)
smb = rng.normal(0.0001, 0.006, n)  # size factor
hml = rng.normal(0.0001, 0.006, n)  # value factor
mom = rng.normal(0.0002, 0.007, n)  # momentum factor

# strategy's true return is mostly a momentum bet plus a little genuine skill,
# with no size or value tilt
true_skill = 0.00005
strat = true_skill + 1.0 * mkt + 0.8 * mom + rng.normal(0, 0.003, n)

df = pd.DataFrame({"strat": strat, "mkt": mkt, "smb": smb, "hml": hml, "mom": mom})

capm = sm.OLS(df["strat"], sm.add_constant(df[["mkt"]])).fit()
multi = sm.OLS(df["strat"], sm.add_constant(df[["mkt", "smb", "hml", "mom"]])).fit()

print("CAPM alpha (daily):", round(capm.params["const"], 6))
print("Multi-factor alpha (daily):", round(multi.params["const"], 6))
# CAPM credits the momentum exposure's return to "alpha"; the multi-factor
# model correctly reassigns it, leaving a much smaller true-skill residual`,
    trap: `Reporting CAPM alpha as the headline skill number because it's "simpler and more standard" -- simplicity doesn't make it more correct; if the strategy has any exposure to a well-documented factor outside the market, CAPM alpha systematically overstates genuine skill by that factor's own historical premium.`,
    followUp: `If the multi-factor alpha is still positive and statistically significant after controlling for all four factors, what would you want to check next before calling it a genuinely new source of edge?`,
  },
  {
    id: "qr-analytics-20261114-hit-rate-long-vs-short-leg",
    module: "analytics",
    title: "Splitting hit rate by long leg vs short leg reveals a book that's actually only good at picking longs",
    difficulty: "warmup",
    question: `Your long-short book has an overall hit rate (percentage of winning days) of 58%, which looks solid. Your PM asks you to break that down by leg. What would computing hit rate separately for the long and short legs potentially reveal, and why would you bother?`,
    thinking: `An aggregated hit rate is a weighted blend of two legs that might be doing completely different things, and a healthy-looking blended number can hide one leg carrying the whole book while the other is dead weight. Splitting by leg is a cheap diagnostic: if the long leg hits 65% of days and the short leg hits only 48% (worse than a coin flip), that tells you the "stock-picking skill" the strategy is marketed as having is really concentrated in picking winners to go long, with the short side contributing little alpha and mostly serving as a hedge or cost center. This matters operationally too -- if you ever need to cut gross exposure or simplify the book, knowing which leg is actually earning its risk budget tells you where to cut first, and it's a more honest answer to "where does the edge come from" than quoting one blended statistic.`,
    answer: `Compute hit rate on each leg's own daily P&L separately, not just on the combined book. A blended 58% can mask a long leg near 65% and a short leg barely above 50%, which would mean the strategy's real skill is concentrated in long selection, with the short leg functioning mostly as a hedge rather than an independent source of edge -- worth knowing before claiming balanced two-sided skill.`,
    python: `import pandas as pd

book = pd.DataFrame({
    "long_pnl":  [100, 80, 50, -20, -10, 60, 70],
    "short_pnl": [-30, 20, -60, 40, -70, -80, -10],
})
book["total_pnl"] = book["long_pnl"] + book["short_pnl"]

hit_rate_total = (book["total_pnl"] > 0).mean()
hit_rate_long = (book["long_pnl"] > 0).mean()
hit_rate_short = (book["short_pnl"] > 0).mean()

print("blended hit rate:", round(hit_rate_total, 3))
print("long leg hit rate:", round(hit_rate_long, 3))
print("short leg hit rate:", round(hit_rate_short, 3))
# the blended number can look fine even when one leg is barely
# better than a coin flip -- only the split shows you where`,
    trap: `Assuming a 58% blended hit rate means the strategy has genuine two-sided skill -- the two legs' day-to-day wins and losses aren't required to be correlated with each other at all, and a blended statistic can't distinguish "both legs contribute" from "one leg carries the other."`,
    followUp: `If the short leg's hit rate is below 50%, does that automatically mean it should be cut from the book?`,
  },
  {
    id: "qr-analytics-20261115-drawdown-duration-vs-magnitude",
    module: "analytics",
    title: "Two strategies can share the same max drawdown magnitude while one takes 7x longer to recover -- why time underwater is a separate risk dimension",
    difficulty: "warmup",
    question: `Two strategies both have a maximum drawdown of exactly -15%. Strategy A recovers to a new equity high within 2 months. Strategy B takes 14 months to recover. The tearsheet only reports the -15% number for both. What are you missing, and why would an allocator care?`,
    thinking: `The magnitude of a drawdown and how LONG you're underwater are two different kinds of risk, and a single tearsheet number collapses them into one. A -15% drawdown that resolves in two months is a rough patch; a -15% drawdown that takes 14 months to recover is a fundamentally different experience to live through, even though the equity curve's low point looks identical on both. An allocator with annual redemption windows, a risk committee with a drawdown-triggered review, or simply a PM's own career risk all care about time underwater specifically, not just the depth, because a long flat stretch is when capital actually gets pulled -- often right before the eventual recovery.`,
    answer: `Max drawdown magnitude only tells you how deep the worst dip was, not how long the strategy stayed below its prior peak -- that's drawdown duration, or time underwater, and it's a separate risk dimension an allocator cares about independently, since redemption decisions and risk-committee reviews tend to get triggered by prolonged periods without a new high, not just by depth.`,
    python: `import pandas as pd

equity = pd.Series([100, 95, 90, 85, 92, 98, 103, 101, 99, 97, 100, 105])

running_max = equity.cummax()
drawdown = equity / running_max - 1
max_dd = drawdown.min()

# duration: for each point, how many periods since the last new high
is_new_high = equity == running_max
periods_since_high = (~is_new_high).groupby(is_new_high.cumsum()).cumsum()

print("max drawdown:", round(max_dd, 3))
print("longest stretch underwater:", periods_since_high.max(), "periods")
# two strategies can share the same max_dd value while this second
# number -- time underwater -- differs by an order of magnitude`,
    trap: `Comparing two strategies on max drawdown alone and calling the one with the smaller number "safer" -- a smaller, longer-lasting drawdown can be more painful to actually hold through than a deeper one that resolves quickly, and the single magnitude number can't tell you which situation you're in.`,
    followUp: `How would you compute the CURRENT time underwater for a live strategy, as of today, rather than the historical longest stretch?`,
  },
  {
    id: "qr-analytics-20261116-alpha-annualization-arithmetic-vs-compounded",
    module: "analytics",
    title: "Annualizing a daily regression's alpha intercept by multiplying by 252 ignores compounding -- the arithmetic scaling quietly overstates true annualized alpha",
    difficulty: "hard",
    question: `You regress daily strategy returns against daily benchmark returns and get a daily alpha intercept of 0.0003 (3 basis points a day). You report "annualized alpha" as 0.0003 times 252, about 7.6%. Is that actually how much extra annual return the 3bps/day alpha compounds to, and if not, which number is right?`,
    thinking: `Multiplying a daily number by 252 is arithmetic, additive scaling -- it's exactly right if returns added up instead of compounding, but daily returns compound multiplicatively, so the true annualized effect of consistently earning 3bps/day on top of the benchmark is (1 + 0.0003) raised to the 252nd power minus 1, not 0.0003 times 252. For small daily numbers the two are close, since this is basically a first-order approximation that holds fine when the daily figure is tiny, but as the daily alpha grows, or as the horizon stretches, the arithmetic approximation increasingly diverges from the true compounded effect, and reporting the wrong one on a tearsheet can make a strategy's edge look meaningfully different from what an investor would actually experience holding it for a year.`,
    answer: `Multiplying the daily alpha by 252 is an arithmetic approximation that ignores compounding; the actual annualized effect of a steady daily alpha is (1 + daily_alpha) raised to the 252nd power, minus 1. For small daily numbers like 3 basis points the two are close, but they diverge as the daily figure grows, and a tearsheet should be explicit about which convention it's using since they can disagree by a non-trivial amount at the top of a "best strategies" ranking.`,
    python: `daily_alpha = 0.0003  # 3 basis points per day

# the common but imprecise shortcut: arithmetic scaling
arithmetic_annualized = daily_alpha * 252

# the actually-compounded annual effect of a steady daily alpha
compounded_annualized = (1 + daily_alpha) ** 252 - 1

print("arithmetic (x252):", round(arithmetic_annualized, 4))
print("compounded:", round(compounded_annualized, 4))
print(
    "difference in percentage points:",
    round((compounded_annualized - arithmetic_annualized) * 100, 3),
)
# small for 3bps/day, but the gap grows fast as daily_alpha increases`,
    trap: `Assuming the x252 shortcut is "close enough" as a universal rule -- it's a fine approximation specifically when the daily number is small, but the same shortcut applied to a higher-alpha daily figure can diverge from the properly compounded number by more than the thing you're trying to measure.`,
    followUp: `Does the same arithmetic-vs-compounded distinction apply when annualizing a daily VOLATILITY estimate the usual sqrt(252) way, or is that case different?`,
  },
  {
    id: "qr-analytics-20261117-strategy-vs-investor-drawdown",
    module: "analytics",
    title: "A strategy's own max drawdown and an investor's experienced drawdown can differ even with identical returns",
    difficulty: "hard",
    question: `A fund's tearsheet reports a strategy max drawdown of -18%. An investor who redeemed a large chunk of their capital near the bottom of that exact drawdown, before the recovery, claims they personally experienced a much worse loss. Both numbers can be correct at the same time -- how?`,
    thinking: `Strategy-level max drawdown is computed on the NAV-per-share path -- a statement about the strategy's own trajectory, completely independent of how much capital was in or out at any point. An investor's EXPERIENCED outcome depends on dollar-weighted (money-weighted) returns: if they redeemed near the trough, their personal capital-weighted return path locks in losses from the drawdown that the strategy itself later recovered from, so their time-weighted drawdown number is identical to the fund's, but their realized, cash-flow-adjusted result is worse because they weren't invested during the recovery leg that would have offset it. This is the same time-weighted-vs-dollar-weighted distinction that shows up comparing a fund's reported return to any individual investor's realized return, just applied to drawdown specifically.`,
    answer: `The tearsheet's -18% is a time-weighted statistic on the strategy's NAV path, blind to any investor's actual cash flows. An investor who redeemed near the trough has a dollar-weighted outcome that locks in the drawdown without participating in the recovery that brings the strategy's own curve back up -- so their personally experienced loss can be worse than the reported max drawdown with no contradiction, because the two numbers measure different things: the strategy's path vs one investor's actual realized cash flows.`,
    python: `import pandas as pd

nav = pd.Series([100, 95, 85, 82, 90, 98, 105, 110])  # strategy NAV per share

running_max = nav.cummax()
drawdown = nav / running_max - 1
print("strategy max drawdown:", round(drawdown.min(), 4))  # -18% at the trough

# an investor who redeemed right AT the trough (index 3) never
# participates in the recovery from 82 back up to 110 -- their
# dollar-weighted outcome is frozen at the worst point, not the
# strategy's eventual round-trip
redeem_at_trough = nav.iloc[3] / nav.iloc[0] - 1
print("investor who exited at the trough:", round(redeem_at_trough, 4))

full_period_return = nav.iloc[-1] / nav.iloc[0] - 1
print("strategy full-period return:", round(full_period_return, 4))`,
    trap: `Treating an investor complaint about a worse-than-reported loss as evidence the tearsheet number is wrong -- the two numbers answer different questions (the strategy's path vs one investor's actual cash-flow-weighted experience), and reconciling them requires the investor's own entry/exit dates, not a correction to the strategy's own drawdown calculation.`,
    followUp: `How would you compute a single investor's personal time-weighted vs dollar-weighted return given their specific subscription and redemption dates?`,
  },
  {
    id: "qr-analytics-20261118-cross-currency-sharpe-riskfree",
    module: "analytics",
    title: "Comparing a USD strategy's Sharpe against a JPY strategy's Sharpe using the same risk-free rate silently penalizes whichever currency has the lower rate",
    difficulty: "hard",
    question: `You're comparing two strategies for capital allocation: one trades US equities and reports returns in USD, the other trades Japanese equities and reports in JPY. Both tearsheets subtract a risk-free rate to compute excess returns before the Sharpe calculation, and both used the SAME risk-free rate for convenience. What's wrong with that, and how should it actually be done?`,
    thinking: `Start from what the risk-free rate is supposed to represent in a Sharpe ratio -- the return on doing nothing risky, in the SAME currency and opportunity set the strategy actually operates in. US dollar cash earns roughly the US short rate; Japanese yen cash earns roughly the Japanese short rate, and for most of the last two decades those two rates have differed enormously, near zero or negative in Japan while US rates sat meaningfully higher. Subtracting a single shared risk-free rate from both means one of the two strategies is being compared against the WRONG baseline: whichever currency's actual cash rate is lower gets an artificially generous excess return, since its gap above the shared rate looks bigger than its gap above its own true risk-free alternative, while the other currency gets penalized the same way in reverse. The deeper reason this matters specifically for cross-currency comparisons is interest rate parity: hedging the JPY strategy's currency exposure back to USD embeds the JPY-USD rate differential as a carry cost or benefit, so comparing raw local-currency Sharpes already implicitly ignores a return component that a real USD-based investor would actually experience.`,
    answer: `Each strategy's excess return should be computed against ITS OWN currency's risk-free rate -- the JPY book against the JPY short rate, the USD book against the USD short rate -- not a single shared number, because the risk-free alternative to holding Japanese yen cash is not the same number as the risk-free alternative to holding US dollar cash, and those two rates have diverged by several percentage points for extended periods. Using one shared rate artificially inflates the excess return of whichever currency's true cash rate is lower. For a genuinely fair comparison from a single investor's home-currency perspective, you'd also need to convert both strategies' returns into that investor's own currency first, hedged or unhedged, explicitly chosen, since the FX hedging cost itself embeds the same interest-rate differential and changes the comparison again.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
usd_ret = pd.Series(rng.normal(0.0004, 0.01, 756))   # daily USD strategy returns
jpy_ret = pd.Series(rng.normal(0.0003, 0.008, 756))  # daily JPY strategy returns

usd_rf_annual, jpy_rf_annual = 0.045, 0.001  # very different short rates
usd_rf_daily = usd_rf_annual / 252
jpy_rf_daily = jpy_rf_annual / 252

# WRONG: subtracting the same (USD) risk-free rate from both currencies'
# returns understates JPY's true excess return relative to ITS OWN cash
sharpe_wrong_jpy = (jpy_ret - usd_rf_daily).mean() / jpy_ret.std() * np.sqrt(252)

# RIGHT: each currency's excess return uses its own risk-free rate
sharpe_usd = (usd_ret - usd_rf_daily).mean() / usd_ret.std() * np.sqrt(252)
sharpe_jpy = (jpy_ret - jpy_rf_daily).mean() / jpy_ret.std() * np.sqrt(252)

print(f"JPY Sharpe vs USD rf (wrong):  {sharpe_wrong_jpy:.2f}")
print(f"JPY Sharpe vs own JPY rf:      {sharpe_jpy:.2f}")
print(f"USD Sharpe vs own USD rf:      {sharpe_usd:.2f}")`,
    trap: `Assuming this only matters for the Sharpe ratio's size, not its sign or ranking. When a currency's true short rate is very low (Japan for most of the last 20 years), even a mediocre local strategy can show an inflated Sharpe against a borrowed higher foreign risk-free rate purely from the rate gap, with nothing to do with the strategy's own skill.`,
    followUp: `If the allocator is a USD-based investor who will fund the JPY strategy by borrowing USD and converting to yen, which risk-free rate is actually the right one to subtract -- the JPY local rate, the USD borrowing rate, or something that blends the two via the forward FX points?`,
  },
  {
    id: "qr-analytics-20261119-information-ratio-vs-sharpe",
    module: "analytics",
    title: "Information Ratio and Sharpe Ratio measure skill against two different baselines -- a long-only book can have a mediocre Sharpe and a strong Information Ratio at the same time",
    difficulty: "hard",
    question: `A long-only equity strategy benchmarked against the S&P 500 has a Sharpe ratio of 0.6, which looks unremarkable. Its Information Ratio, however, is 1.4. How can both be true at once, and which number should actually drive the skill conversation with an allocator?`,
    thinking: `Define each ratio by its baseline. Sharpe = (return - risk-free rate) / total volatility -- risk-adjusted return relative to CASH, blind to how much of a long-only book's return and volatility is just market beta rather than the manager's own stock selection. Information Ratio = (return - benchmark return) / tracking error -- active return relative to the BENCHMARK, scaled only by the volatility of the deviation from it, not total volatility. Equities as an asset class don't have spectacular absolute Sharpe ratios most periods, which drags a long-only manager's Sharpe toward that unremarkable baseline almost regardless of skill. But if the manager reliably beats the benchmark by a modest amount with LOW tracking error -- not just taking more beta or more idiosyncratic risk -- IR isolates exactly that edge and can look excellent even while Sharpe looks ordinary. For judging whether the manager's active skill is worth active fees versus a passive index fund, IR is the more relevant number.`,
    answer: `Sharpe measures risk-adjusted return against cash using TOTAL volatility, and for a long-only book most of that volatility is just market beta, which drags Sharpe toward whatever equities' own unremarkable Sharpe happens to be, almost regardless of stock-picking skill. Information Ratio measures active return against the BENCHMARK using only tracking error (the volatility of the deviation from the benchmark), isolating the manager's active decisions from market beta -- so a modest, low-tracking-error edge over the benchmark can produce a strong IR even while the absolute Sharpe looks ordinary. For judging whether this manager's active skill is worth paying for versus a passive index fund, IR is the more relevant number; Sharpe is answering a different question.`,
    python: `import numpy as np

rng = np.random.default_rng(1)
n = 1000
market_ret = rng.normal(0.0004, 0.01, n)          # benchmark daily returns
active_edge = rng.normal(0.00005, 0.0015, n)      # manager's small, low-vol skill
portfolio_ret = market_ret + active_edge           # book = beta + active decisions
rf_daily = 0.00008

sharpe = (portfolio_ret.mean() - rf_daily) / portfolio_ret.std() * np.sqrt(252)

active_ret = portfolio_ret - market_ret            # isolates the manager's own decisions
tracking_error = active_ret.std()
info_ratio = active_ret.mean() / tracking_error * np.sqrt(252)

print("Sharpe:", round(sharpe, 2))       # muted -- dominated by market beta's own volatility
print("IR:    ", round(info_ratio, 2))   # much larger -- isolates the skill-only component`,
    trap: `Treating IR as simply "a better version of Sharpe" that should always be preferred. They answer different questions -- Sharpe asks whether the TOTAL risk taken was worth it in absolute terms, IR asks whether the ACTIVE decisions on top of the benchmark were worth it. A market-neutral book's Sharpe and IR converge precisely because it has almost no benchmark beta to separate out.`,
    followUp: `If this manager's tracking error comes mostly from sector tilts rather than genuine stock selection within sectors, does the high Information Ratio still represent the kind of skill an allocator should pay active fees for?`,
  },
  {
    id: "qr-analytics-20261120-vol-targeting-sharpe-vs-drawdown",
    module: "analytics",
    title: "Volatility targeting barely moves a strategy's Sharpe ratio but can dramatically reshape its drawdown and tail behavior -- Sharpe alone hides exactly what vol-targeting is bought for",
    difficulty: "core",
    question: `You apply volatility targeting to an existing strategy -- scaling exposure up when realized volatility is low and down when it's high, so the strategy runs at a roughly constant risk level over time. The tearsheet's Sharpe ratio barely changes, maybe 1.4 to 1.45. A PM asks why you'd bother if Sharpe is basically unchanged. What's the actual case for vol-targeting, and what should you be looking at instead of Sharpe to see it?`,
    thinking: `Sharpe ratio is (mean return / volatility), and vol-targeting's whole mechanism is scaling exposure to keep volatility roughly constant -- so by construction it mostly rescales the SAME return stream up or down over time, which barely touches the ratio of mean to std when measured over the full sample, since you're dividing a rescaled numerator by a rescaled denominator that move together. What vol-targeting actually changes is the TIMING of exposure relative to risk: it cuts exposure right as volatility is rising (often right before or during a drawdown), and increases exposure when things are calm. That reshapes the higher moments and the PATH of returns -- skew, kurtosis, and crucially max drawdown and drawdown duration -- even while leaving the simple mean/std ratio nearly untouched. A strategy can have nearly identical Sharpe before and after vol-targeting while having a meaningfully shallower max drawdown, because Sharpe is blind to WHEN volatility showed up relative to the losses, and vol-targeting's entire value proposition lives in exactly that timing.`,
    answer: `Vol-targeting mostly rescales the same return stream to a constant risk level, so the Sharpe ratio (mean over std) is largely invariant to that rescaling and barely moves. What it actually buys is better TIMING of risk -- cutting exposure as volatility rises (often right as a drawdown is beginning) and increasing it in calm periods -- which reshapes the path of returns: typically shallower max drawdown, shorter time underwater, and different skew/kurtosis, none of which show up in a full-sample Sharpe number. Look at max drawdown, drawdown duration, and the return distribution's tails before and after, not Sharpe, to see what vol-targeting is actually doing.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(9)
n = 1000
base_vol = np.full(n, 0.01)
base_vol[500:550] = 0.04   # a vol spike mid-sample, right before a real drawdown
raw_ret = rng.normal(0.0004, 1, n) * base_vol
raw_ret[520:540] -= 0.02   # the drawdown itself, arriving inside the vol spike

raw = pd.Series(raw_ret)
sharpe_raw = raw.mean() / raw.std() * np.sqrt(252)

target_vol = 0.01
realized_vol = raw.rolling(20, min_periods=5).std().shift(1)   # lagged, no lookahead
scale = (target_vol / realized_vol).clip(upper=3).fillna(1.0)
vol_targeted = raw * scale
sharpe_targeted = vol_targeted.mean() / vol_targeted.std() * np.sqrt(252)

def max_drawdown(r):
    curve = (1 + r).cumprod()
    return (curve / curve.cummax() - 1).min()

print("Sharpe  raw vs vol-targeted:", round(sharpe_raw, 2), round(sharpe_targeted, 2))
print("MaxDD   raw vs vol-targeted:", round(max_drawdown(raw), 4), round(max_drawdown(vol_targeted), 4))
# Sharpe barely moves -- max drawdown is where vol-targeting's benefit actually shows up`,
    trap: `Concluding vol-targeting "doesn't do much" from an unchanged Sharpe and skipping it as unnecessary complexity. The entire benefit is in risk timing and path shape, which a single full-sample ratio is specifically designed to average away -- judging vol-targeting by Sharpe is judging the wrong statistic for the thing it changes.`,
    followUp: `If the volatility spike in this example had happened AFTER the drawdown instead of concurrent with or before it, would vol-targeting still have helped the realized drawdown, or does the whole mechanism depend on volatility being a leading, not lagging, indicator of trouble?`,
  },
  {
    id: "qr-analytics-20261121-static-factor-carry-vs-timing-skill",
    module: "analytics",
    title: "A strategy's lifetime Sharpe can mostly reflect one persistent static factor tilt it happened to carry, not genuine timing or selection skill",
    difficulty: "core",
    question: `A long-short equity strategy has a strong 5-year Sharpe. A risk analyst regresses its daily returns on a single factor -- say, low-volatility -- and finds a large, stable positive loading the whole period, with a small, noisy residual alpha. How should that change how you read the headline Sharpe, and what's the natural follow-up analysis?`,
    thinking: `Decompose the realized return into (stable loading times that factor's own return) plus (residual alpha). If the loading barely moves over five years and the factor itself happened to have a strong multi-year run, most of the strategy's Sharpe is really "being structurally exposed to a factor that performed well," not something earned by timing entries and exits or picking better names within the tilt. That distinction matters enormously for sizing conviction going forward: betting on a static factor exposure persisting is a very different claim -- and carries very different risk -- than claiming the team has skill. The honest next step is to compute the residual alpha's OWN Sharpe after removing the stable loading, which is usually far smaller and noisier than the gross number, and to ask whether the tilt was an intentional, explicitly-budgeted bet or an accidental byproduct of how the signal happens to be constructed.`,
    answer: `Most of that Sharpe may simply be the static factor tilt paying off over a period when that factor performed well, not skill -- regress out the stable loading and look at the residual alpha's own Sharpe, which is usually far smaller and noisier than the gross number. Decide whether the tilt was intentional, in which case budget and report it explicitly as a factor bet rather than strategy skill, or accidental, in which case it's a construction flaw to fix -- and never present the gross Sharpe as evidence of timing or selection ability without this decomposition.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1250
factor_ret = rng.normal(0.0003, 0.01, n)       # the low-vol factor's own daily return
noise = rng.normal(0, 0.004, n)                 # genuine idiosyncratic alpha, small and noisy

strategy_ret = 0.9 * factor_ret + noise         # stable loading of ~0.9 on the factor

gross_sharpe = strategy_ret.mean() / strategy_ret.std() * np.sqrt(252)

loading = np.cov(strategy_ret, factor_ret)[0, 1] / np.var(factor_ret)
alpha = strategy_ret - loading * factor_ret
alpha_sharpe = alpha.mean() / alpha.std() * np.sqrt(252)

print("gross Sharpe:", round(gross_sharpe, 2))
print("factor loading:", round(loading, 2))
print("residual alpha Sharpe:", round(alpha_sharpe, 2))
# most of the gross Sharpe can evaporate once the stable factor tilt is removed`,
    trap: `Reporting a strategy's gross Sharpe in a pitch or review without decomposing it against a persistent factor loading, especially when the backtest period happens to coincide with a strong run for whatever factor the strategy is structurally tilted toward.`,
    followUp: `If the factor tilt IS the deliberate strategy -- an explicit low-vol product, say -- does this decomposition still apply the same way, or does "skill" there just mean something different, like good factor construction and timing rather than security selection?`,
  },
  {
    id: "qr-analytics-20261122-drawdown-denominator-ambiguity",
    module: "analytics",
    title: "Max drawdown reported as a percentage is ambiguous for a dollar-neutral long/short book until you specify the denominator",
    difficulty: "hard",
    question: `A tearsheet reports a long/short market-neutral strategy's max drawdown as "-8%." For a long-only fund this is unambiguous -- percent of NAV. For a dollar-neutral book, what exactly is the -8% a percentage OF, and why does the answer matter?`,
    thinking: `A dollar-neutral book's "NAV" isn't a single obvious number the way a long-only fund's is. You could express drawdown as a percent of starting CAPITAL (the cash actually allocated to the strategy, e.g. margin posted), as a percent of GROSS exposure (long notional plus short notional, which can be several multiples of capital under leverage), or as a percent of NET exposure (which is near zero by construction for a market-neutral book and therefore a useless denominator). These give wildly different-looking numbers for the exact same dollar P&L history -- an -8%-of-capital drawdown might be a tiny -1%-of-gross-exposure drawdown at 8x leverage, or vice versa at low leverage. Comparing two managers' "-8% drawdown" headline numbers without first confirming they used the SAME denominator convention is comparing two different things that happen to share a label. This is exactly the kind of number that sounds precise and comparable but isn't, without the denominator made explicit.`,
    answer: `It's ambiguous unless you specify whether the percentage is of allocated capital, gross exposure, or something else -- net exposure is unusable since it's near zero by construction for a market-neutral book. The same dollar drawdown can read as wildly different percentages depending on that choice, especially once leverage is involved, so two strategies' "-8% drawdown" headlines aren't comparable at all unless you've confirmed they share the same denominator convention.`,
    trap: `Comparing drawdown percentages across two market-neutral strategies (or two periods of the same strategy at different leverage levels) at face value, without first checking whether both numbers are computed against the same denominator.`,
    followUp: `If you had to pick one standard convention for every market-neutral strategy in a multi-strategy book so drawdowns are genuinely comparable across them, which denominator would you pick, and what distortion does that choice still leave uncorrected?`,
  },
  {
    id: "qr-analytics-20261123-calmar-ratio-short-track-record-bias",
    module: "analytics",
    title: "A new strategy's strong Calmar ratio (return over max drawdown) partly reflects not having lived through its worst drawdown yet, not genuine skill",
    difficulty: "hard",
    question: `A strategy with 18 months of live history has a return/max-drawdown (Calmar) ratio of 3.0, much better than a comparable strategy with 8 years of history and a Calmar of 1.0. Why is this comparison misleading even if both numbers are computed correctly?`,
    thinking: `Max drawdown is a running MINIMUM over the whole track record so far -- it can only get worse (or stay the same) as more history accumulates, it never improves. A strategy with 18 months of history has had only 18 months' worth of chances to experience its worst drawdown; an 8-year strategy has had 8 years' worth of chances, including whatever market regimes (a crash, a rate shock, a liquidity crunch) happened to occur in that longer window. So Calmar ratios aren't comparable across track records of very different length even if the strategies have identical TRUE risk -- the short-history strategy's denominator is mechanically likely to be smaller just because it hasn't been tested yet, not because it's actually safer. This is a form of survivorship-in-time: judging risk from a drawdown metric that is guaranteed to look better the less time you've given it to materialize.`,
    answer: `Max drawdown is a running minimum that can only worsen over time, so a strategy with only 18 months of history has simply had fewer opportunities to hit its worst drawdown than one with 8 years -- a stronger Calmar ratio on the shorter history is at least partly an artifact of elapsed time, not necessarily lower true risk. Comparing Calmar ratios across track records of very different lengths isn't apples to apples; you'd want to stress-test the shorter strategy against the same historical regimes the longer one already lived through before trusting the comparison.`,
    trap: `Ranking a shortlist of candidate strategies by Calmar ratio without first checking that they have comparable track-record lengths, and unknowingly favoring whichever ones simply haven't been running long enough to show their worst drawdown yet.`,
    followUp: `If you only have 18 months of live data for a promising strategy, what would you do to estimate what its drawdown might look like across a longer, more representative set of historical regimes?`,
  },
  {
    id: "qr-analytics-20261124-brinson-attribution-allocation-vs-selection",
    module: "analytics",
    title: "Brinson-style attribution splits total active return into an allocation effect (sector over/underweights) and a selection effect (stock picks within sectors) -- and they can point opposite directions",
    difficulty: "core",
    question: `Your long-only equity strategy beat its benchmark by 200 basis points last quarter. The PM wants to know whether that came from correctly overweighting the right sectors, or from picking the right stocks within sectors. How do you decompose total active return into those two separate skill questions, and why might they disagree in sign even though the total is positive?`,
    thinking: `Brinson attribution splits active return, portfolio return minus benchmark return, into pieces by comparing your sector WEIGHTS and your stock SELECTION within each sector against the benchmark's, one sector at a time. The allocation effect for a sector is (your weight in that sector minus the benchmark's weight) times the benchmark's return in that sector -- it isolates the pure effect of over or underweighting a sector, holding stock-picking fixed at the benchmark's own performance. The selection effect is your weight in that sector times (your return within that sector minus the benchmark's return within that sector) -- it isolates pure stock-picking skill, holding the weighting decision fixed. These two effects can have opposite signs and still sum to a positive total: you can correctly overweight a sector that goes on to underperform your specific picks within it, or get lucky on allocation into a hot sector while actually picking the worse names within it -- the headline number alone can't tell a PM which skill, if either, is real and repeatable.`,
    answer: `Decompose using Brinson attribution: for each sector, the allocation effect is (your sector weight minus the benchmark's) times the benchmark's return in that sector, isolating the over/underweight decision; the selection effect is your sector weight times (your return in that sector minus the benchmark's), isolating stock-picking within the sector. They can offset -- a manager can overweight a strong sector, good allocation, while picking its worst-performing names, bad selection, or vice versa -- so a positive 200bp total can hide one effect that's actually negative.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["Tech", "Energy", "Financials"],
    "port_weight": [0.40, 0.10, 0.50],
    "bench_weight": [0.30, 0.20, 0.50],
    "port_return": [0.08, 0.02, 0.05],
    "bench_return": [0.10, 0.03, 0.04],
})

# allocation: pure weighting decision, stock-picking held at the benchmark's own return
df["allocation"] = (df["port_weight"] - df["bench_weight"]) * df["bench_return"]

# selection: pure stock-picking, weighting decision held at the portfolio's own weight
df["selection"] = df["port_weight"] * (df["port_return"] - df["bench_return"])

print(df[["sector", "allocation", "selection"]])
print(f"total allocation effect: {df['allocation'].sum():.4f}")
print(f"total selection effect:  {df['selection'].sum():.4f}")
# the two totals can have opposite signs even if their sum is a clean positive number`,
    trap: `Reporting only the single blended active-return number and never decomposing it, which leaves the PM unable to tell whether the outperformance came from a repeatable skill, stock selection, or from a sector call that might just as easily reverse next quarter.`,
    followUp: `There's also an interaction effect in the full Brinson-Fachler decomposition, from weight and return deviations both being non-zero at once -- where does that term go, and why do some implementations fold it into selection instead of reporting it separately?`,
  },
  {
    id: "qr-analytics-20261125-trade-level-vs-day-level-hit-rate",
    module: "analytics",
    title: "A 'hit rate' computed per TRADE and one computed per DAY can disagree sharply for the same strategy, because they're measuring two different units of account",
    difficulty: "core",
    question: `Someone reports your strategy's hit rate as 65%. Someone else, looking at the same strategy's daily P&L series, says the hit rate is only 52%. Both numbers are computed correctly. How can they both be right, and which one should go in the tearsheet?`,
    thinking: `"Hit rate" is only meaningful once you define the unit being counted. A per-TRADE hit rate asks what fraction of completed round-trip trades were profitable; a per-DAY hit rate asks what fraction of calendar days had positive aggregate P&L across however many positions were open at once. A strategy running many small, frequently-profitable trades can easily have most individual trades win while still having plenty of rough days, whenever several open positions mark down together or one trade closes with an occasional large loss that swamps that day's smaller wins. Neither number is wrong -- they just answer different questions, so the fix isn't picking a winner, it's labeling both clearly and using each for what it's actually good for: trade-level for judging signal quality, day-level for what an allocator marking to market daily actually experiences.`,
    answer: `Both are correct because they're counting different units. Trade-level hit rate is the fraction of completed round-trip trades that were profitable; day-level hit rate is the fraction of calendar days with positive aggregate P&L across however many positions were open. A strategy running many small, frequently-profitable trades can have a high trade-level hit rate while still having rough days whenever several open positions mark down together, pulling the day-level number lower. Report both, labeled clearly -- trade-level for judging signal quality, day-level for what an allocator marking to market daily actually experiences.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "trade_id": range(1, 7),
    "close_date": ["2026-01-02", "2026-01-02", "2026-01-03", "2026-01-03", "2026-01-03", "2026-01-04"],
    "trade_pnl": [50, 30, 20, 10, -150, 40],  # mostly small wins, one big loss
})

trade_level_hit_rate = (trades["trade_pnl"] > 0).mean()

daily_pnl = trades.groupby("close_date")["trade_pnl"].sum()
day_level_hit_rate = (daily_pnl > 0).mean()

print("trade-level hit rate:", trade_level_hit_rate)  # most individual trades won
print("day-level hit rate:  ", day_level_hit_rate)     # one bad day wipes out that day's winners
print(daily_pnl)`,
    trap: `Quoting a single "hit rate" number without specifying its unit of account, which lets two true statements about the same strategy sound contradictory to anyone comparing them without realizing they're not measuring the same thing.`,
    followUp: `Is there a third hit-rate definition, per POSITION rather than per completed trade or per day, that would matter for a strategy that scales into and out of positions gradually rather than entering and exiting all at once?`,
  },
  {
    id: "qr-analytics-20261126-exposure-timing-vs-selection-sharpe-decomp",
    module: "analytics",
    title: "Separating a long-short book's Sharpe into gross-exposure timing skill vs stock-selection skill with a constant-exposure counterfactual",
    difficulty: "hard",
    question: `A long-short book shows a strong overall Sharpe. Before crediting it to stock-picking skill, the PM wants to know how much of that Sharpe comes from simply scaling gross exposure up and down at good times (timing), versus picking the right names within a roughly constant exposure level (selection). How would you actually separate those two effects?`,
    thinking: `The trick is to construct a counterfactual return series that strips out the timing decision while keeping the selection decision: take the same daily long/short tilts -- which names, how overweight or underweight -- but rescale every day's gross exposure to a constant level, say the book's own average gross exposure over the period, instead of whatever gross exposure was actually run that day. That constant-exposure return series isolates pure selection skill, since the only thing varying day to day is which names were tilted toward, not how big the bet was. The TIMING contribution is then whatever's left: the gap between the actual Sharpe and the constant-exposure Sharpe, capturing whether scaling exposure up ahead of good days and down ahead of bad days added value beyond picking the right names. This mirrors how a Treynor-Mazuy market-timing test separates a fund's alpha from its beta-timing in a long-only context, just applied to the book's own gross exposure level instead of market beta.`,
    answer: `Rebuild a counterfactual daily return series using the same day-by-day long/short tilts but a constant gross exposure level (the book's own average), which isolates pure selection skill since only the tilts vary, not the bet size. The gap between that constant-exposure Sharpe and the actual Sharpe is the timing contribution -- whether scaling gross exposure up before good days and down before bad days added value on top of picking the right names. It's the same logic as a Treynor-Mazuy market-timing test, applied to the book's own exposure level instead of beta.`,
    python: `import numpy as np
import pandas as pd

np.random.seed(1)
n = 252
# daily unscaled stock-selection return (what the tilts alone would earn at
# a fixed exposure of 1.0x) plus the gross exposure actually run that day
selection_return = pd.Series(np.random.normal(0.0005, 0.008, n))
actual_gross = pd.Series(np.clip(1.0 + np.random.normal(0, 0.3, n), 0.3, 2.0))

actual_return = selection_return * actual_gross
avg_gross = actual_gross.mean()

# counterfactual: same day-by-day tilts, constant exposure -- isolates
# pure selection skill, since only WHICH names varies, not bet size
selection_only_return = selection_return * avg_gross

def sharpe(returns: pd.Series) -> float:
    return returns.mean() / returns.std() * np.sqrt(252)

sharpe_actual = sharpe(actual_return)
sharpe_selection = sharpe(selection_only_return)
timing_contribution = sharpe_actual - sharpe_selection

print("actual Sharpe:", round(sharpe_actual, 2))
print("selection-only Sharpe:", round(sharpe_selection, 2))
print("timing contribution:", round(timing_contribution, 2))`,
    trap: `Assuming a positive timing contribution always means skill -- scaling exposure up over a lucky stretch and down over an unlucky one can look identical whether it was a deliberate risk model or pure after-the-fact correlation with a short, noisy sample.`,
    followUp: `How would you bootstrap a confidence interval around that timing contribution to check it's not just noise from a single realized path?`,
  },
  {
    id: "qr-analytics-20261127-information-ratio-vs-sharpe-benchmark-mandate",
    module: "analytics",
    title: "Chasing a higher Sharpe ratio can actively hurt your Information Ratio when the mandate is benchmark-relative",
    difficulty: "hard",
    question: `You run a long-only sleeve benchmarked against the S&P 500 under a mandate that pays you on Information Ratio, not absolute Sharpe. A new idea would raise your absolute Sharpe by taking on more beta -- buying more of exactly the kind of broad market exposure the benchmark already has. Should you do it, and why might the mandate's own math argue against something that improves your headline Sharpe?`,
    thinking: `Separate the two ratios by what sits in their denominators. Sharpe divides excess return by total portfolio volatility, so adding beta that correlates with a rising market can lift absolute return more than it lifts total vol, improving Sharpe. Information Ratio divides active return -- your return minus the benchmark's -- by tracking error, the volatility of that difference, not of your total return. Buying more generic market beta doesn't just add return; it adds variance that's highly correlated with the benchmark's own variance, which the active-return numerator already strips out almost entirely since the benchmark moves nearly the same amount. So you're adding real risk for very little active-return benefit, which can only hurt or at best barely help IR, even as it measurably helps the unconditional Sharpe that ignores the benchmark entirely. The mandate pays on IR specifically because the allocator already holds benchmark exposure elsewhere and is paying you for the difference you add on top of it -- optimizing a number that doesn't share that denominator is optimizing for a different client than the one actually paying you.`,
    answer: `No -- under a benchmark-relative, IR-paid mandate, adding generic market beta mostly doesn't help, because Information Ratio's denominator is tracking error, the volatility of return minus benchmark return, and beta that closely tracks the benchmark barely moves that difference while still adding real risk. It can raise absolute Sharpe, whose denominator is total volatility and doesn't net out the benchmark at all, while leaving IR flat or making it worse. The two ratios answer different questions -- Sharpe asks if the return is good per unit of total risk taken, IR asks if you're adding real value over what the allocator already holds -- and optimizing the wrong one for how you're actually being paid is a real, not just cosmetic, mistake.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1000
benchmark = rng.normal(0.0004, 0.01, n)

# idea: add market beta correlated with the benchmark -- raises absolute
# return and can raise Sharpe, but contributes little genuine ACTIVE return
beta_tilt = 0.3 * benchmark + rng.normal(0, 0.001, n)
base_active = rng.normal(0.0001, 0.004, n)   # the sleeve's real stock-picking edge

portfolio_with_tilt = benchmark + base_active + beta_tilt
portfolio_without_tilt = benchmark + base_active

def sharpe(r):
    return r.mean() / r.std() * np.sqrt(252)

def info_ratio(port, bench):
    active = port - bench
    return active.mean() / active.std() * np.sqrt(252)

print("Sharpe, with beta tilt: ", round(sharpe(portfolio_with_tilt), 3))
print("Sharpe, without tilt:   ", round(sharpe(portfolio_without_tilt), 3))
print("IR, with beta tilt:     ", round(info_ratio(portfolio_with_tilt, benchmark), 3))
print("IR, without tilt:       ", round(info_ratio(portfolio_without_tilt, benchmark), 3))
# the tilt can lift Sharpe while leaving IR roughly flat or worse`,
    trap: `Reporting a Sharpe improvement to a benchmark-relative allocator as if it were obviously good news. If you're paid on IR, a Sharpe-improving, IR-flat-or-negative change is adding risk the allocator is already getting elsewhere in their own book, for little or none of the differentiated return they're specifically paying your sleeve to produce.`,
    followUp: `If the allocator's own benchmark exposure were somehow imperfect or unhedged on their end, could adding "the same beta the benchmark already has" still be a legitimate ask from them, despite hurting your own IR? (Possibly -- if what they actually want from this sleeve includes a cheap, convenient way to true up their overall beta exposure, that's a real service, but it should be negotiated and probably compensated as a separate explicit mandate, not smuggled in as if it were alpha under an IR-paid contract.)`,
  },
  {
    id: "qr-analytics-20261128-cash-drag-benchmark-comparison",
    module: "analytics",
    title: "The same 8% cash buffer is a big performance drag at 0% rates and nearly a wash at 5% rates",
    difficulty: "core",
    question: `Your long-only equity strategy holds an average of 8% uninvested cash (waiting to deploy, or as a liquidity buffer) and you report its return against a fully-invested benchmark index. In a year when short-term rates are near zero, and separately in a year when short-term rates are 5%, how does that 8% cash allocation affect the comparison, and in which direction?`,
    thinking: `Think of the portfolio as two sleeves: 92% invested exactly like the benchmark, and 8% sitting in cash earning the risk-free rate, while the benchmark itself is effectively 100% invested with no cash drag at all. When the risk-free rate is near zero, that 8% sleeve earns approximately nothing while the benchmark's equivalent 8% is fully exposed to equity returns -- if equities are rising, the cash sleeve is dead weight and the portfolio mechanically lags the benchmark by roughly 8% of whatever the benchmark's return was, pure cash drag with no stock-picking involved. When short-term rates are 5%, that same 8% sleeve now earns a real, positive return of its own, which partially or fully offsets the opportunity cost of not being invested in equities, especially in a flat or down year for stocks -- the identical 8% cash allocation can be a clear drag in one rate regime and nearly a wash, or even a benefit, in another. Reporting raw total return against the benchmark conflates this mechanical cash effect with actual stock-selection skill; the clean fix is to decompose total return into the cash sleeve's contribution and the invested sleeve's contribution before crediting or blaming the manager for either one.`,
    answer: `Cash drag is mechanical: an 8% cash allocation means the portfolio is effectively only 92% exposed to whatever the benchmark captures at 100%. Near zero rates, that cash earns nothing, so the portfolio lags a rising benchmark by roughly 8% of the benchmark's return for reasons having nothing to do with stock selection. At 5% rates, the same 8% earns a real return that can largely offset the opportunity cost, especially if equities are flat or down. The fix is to decompose total return into the cash sleeve's own contribution and the invested sleeve's return relative to the benchmark, rather than crediting or blaming the manager's skill for a rate-dependent, mechanical effect.`,
    python: `import pandas as pd

cash_weight = 0.08
benchmark_return = 0.12          # a rising year for equities
invested_sleeve_return = 0.12    # assume zero stock-picking skill, matches benchmark

for rf_rate, label in [(0.0, "near-zero rates"), (0.05, "5% rates")]:
    portfolio_return = (1 - cash_weight) * invested_sleeve_return + cash_weight * rf_rate
    cash_drag = portfolio_return - benchmark_return
    print(label, "-> portfolio return:", round(portfolio_return, 4),
          "benchmark:", benchmark_return,
          "drag from cash alone:", round(cash_drag, 4))
# same 8% cash allocation, same zero stock-picking skill -- the drag versus
# the benchmark shrinks substantially once the risk-free rate is 5% instead of 0%`,
    trap: `Attributing the full gap between portfolio and benchmark return to the manager's stock selection (good or bad) without first backing out the cash sleeve's own return -- in a near-zero-rate, rising-market year this can make a manager with genuinely benchmark-matching stock picks look like a clear underperformer purely because of a liquidity buffer that was never meant to generate alpha.`,
    followUp: `If the manager argues the cash buffer is necessary for daily redemption liquidity, not a market-timing bet, how would you design a fairer performance benchmark than the fully-invested equity index? (Blend the same cash weight into the benchmark itself -- compare against 92% equity index plus 8% in a cash-equivalent instrument at the prevailing risk-free rate, so the comparison isolates stock-selection skill from the structural cash requirement rather than penalizing the manager for holding liquidity the mandate actually requires.)`,
  },
  {
    id: "qr-analytics-20261129-sortino-vs-sharpe-downside-deviation",
    module: "analytics",
    title: "Sortino ratio uses only downside deviation in the denominator -- it can rank two strategies differently than Sharpe does",
    difficulty: "warmup",
    question: `Two strategies have identical Sharpe ratios. Strategy A's return distribution is roughly symmetric; Strategy B has frequent small gains and rare large losses (negative skew). Does the Sortino ratio also rank them as equal, and why or why not?`,
    thinking: `Sharpe ratio's denominator is total standard deviation, which penalizes upside and downside volatility equally -- a big positive surprise hurts a Sharpe ratio exactly as much as an equally-sized negative one, even though no investor actually minds the big positive surprise. Sortino ratio replaces that denominator with downside deviation, computed only from returns below some target (often zero or the risk-free rate), so it only penalizes the volatility investors actually dislike. For Strategy A with a roughly symmetric distribution, downside deviation is close to half of total deviation in a predictable way, so Sortino and Sharpe tend to rank it similarly to other symmetric strategies. For Strategy B with negative skew (frequent small gains, rare large losses), most of the total variance is concentrated on the downside, so downside deviation captures a larger SHARE of the total variance than it would for a symmetric distribution -- Sortino penalizes B relatively more than Sharpe would suggest from the Sharpe number alone, surfacing exactly the tail risk that an equal Sharpe ratio was hiding. Two strategies with identical Sharpe ratios can have very different Sortino ratios once skew differs between them.`,
    answer: `No -- Sharpe treats upside and downside volatility identically, so two strategies can share a Sharpe ratio despite very different return shapes. Sortino uses only downside deviation, so Strategy B's negative skew (rare large losses concentrating more of its total variance on the downside) gets penalized more heavily by Sortino than its Sharpe ratio would suggest, while Strategy A's roughly symmetric distribution keeps Sortino and Sharpe more in line with each other. Matching Sharpe ratios do not imply matching Sortino ratios once skew differs.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# Strategy A: roughly symmetric returns
returns_a = rng.normal(0.0005, 0.01, 2000)

# Strategy B: frequent small gains, rare large losses (negative skew),
# constructed to have roughly the same mean and total std as A
gains = rng.normal(0.0009, 0.006, 1960)
losses = rng.normal(-0.03, 0.01, 40)
returns_b = np.concatenate([gains, losses])
rng.shuffle(returns_b)

def sharpe(r):
    return r.mean() / r.std()

def sortino(r, target=0.0):
    downside = r[r < target]
    downside_dev = np.sqrt((downside ** 2).mean()) if len(downside) else 0.0
    return r.mean() / downside_dev

print("Sharpe  A vs B:", round(sharpe(returns_a), 3), round(sharpe(returns_b), 3))
print("Sortino A vs B:", round(sortino(returns_a), 3), round(sortino(returns_b), 3))
# Sharpe ratios land close together by construction; Sortino penalizes B's
# negative skew far more, since its variance is concentrated on the downside`,
    trap: `Treating Sortino as strictly "better" than Sharpe and switching metrics entirely -- Sortino has its own blind spot, since it ignores upside volatility completely, which can make a strategy with huge, erratic upside swings (but little downside) look deceptively smooth; the two metrics answer different questions and are more useful read together than as a replacement for one another.`,
    followUp: `What target return should the downside deviation be computed relative to -- zero, the risk-free rate, or something else? (Depends on what you're asking: zero downside deviation measures variability of outright losses; using the risk-free rate (or a required minimum return / MAR) measures variability of returns that fail to clear a specific hurdle, which is the more decision-relevant choice when the real question is "how risky is it relative to what I actually need this strategy to deliver," not just "how often does it lose money.")`,
  },
  {
    id: "qr-analytics-20261130-omega-ratio-full-distribution",
    module: "analytics",
    title: "Omega ratio: using the full return distribution relative to a threshold, instead of collapsing risk into one moments-based number",
    difficulty: "warmup",
    question: `Sharpe uses mean and standard deviation. Sortino swaps in downside deviation. Your interviewer asks if you know a performance ratio that doesn't summarize risk with a single moment-based number at all. What would you bring up, and why might it matter?`,
    thinking: `Both Sharpe and Sortino compress the entire shape of a return distribution down to one or two numbers (mean and some flavor of standard deviation), which throws away any information about skewness, fat tails, or exactly how the gains and losses are distributed above and below a threshold -- two strategies can have identical mean and variance while one has frequent small losses and occasional huge gains and the other has the reverse, and Sharpe can't distinguish them at all. The Omega ratio sidesteps this by using the FULL distribution directly: pick a threshold return (often zero, or the risk-free rate), and define Omega as the probability-weighted sum of gains above that threshold divided by the probability-weighted sum of losses below it -- equivalently, the ratio of the area above and below the threshold under the empirical cumulative distribution. Because it's built straight from the empirical distribution rather than from a couple of summary moments, it naturally captures skew and tail behavior that Sharpe and Sortino, by construction, cannot see.`,
    answer: `The Omega ratio: pick a threshold return (often zero), and compute the probability-weighted sum of returns above it divided by the probability-weighted sum of shortfalls below it, using the full empirical distribution rather than compressing it into mean and some form of standard deviation. Because it's computed straight from the distribution rather than from its first two moments, it captures skewness and tail shape that Sharpe and Sortino, by construction, are blind to -- two strategies with identical mean and variance but very different skew will show different Omega ratios.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
returns = rng.normal(0.0005, 0.01, 1000)
threshold = 0.0  # Omega relative to a zero hurdle

gains = returns[returns > threshold] - threshold
losses = threshold - returns[returns <= threshold]

omega = gains.sum() / losses.sum()
print("Omega ratio:", round(omega, 3))
# > 1 means probability-weighted upside above the threshold outweighs
# probability-weighted downside below it -- no mean/variance summary needed`,
    trap: `Treating Omega as a drop-in replacement that makes Sharpe obsolete -- it answers a genuinely different question (full-distribution reward-to-risk at a chosen threshold) and depends heavily on which threshold you pick, so it's a useful complement for catching skew/tail effects Sharpe hides, not a universal upgrade that replaces reporting Sharpe alongside it.`,
    followUp: `How sensitive is the Omega ratio to the choice of threshold? (Quite sensitive -- moving the threshold changes which returns count as "gains" versus "losses" in the sum, so Omega is really a function evaluated at a point, not a single fixed number, and a full comparison between two strategies should look at how Omega varies across a range of thresholds rather than trusting one arbitrarily chosen cutoff.)`,
  },
  {
    id: "qr-analytics-20261201-monthly-resample-hides-tail-days",
    module: "analytics",
    title: "A tearsheet's 'worst month' statistic can hide that the entire loss happened in two or three days",
    difficulty: "core",
    question: `A strategy's monthly-return tearsheet shows its worst month at -4%, which looks perfectly survivable. An investor later asks why the strategy drew down 6% intraday on a single day inside that month before partially recovering. How can a -4% MONTH contain a much worse single DAY, and what does that tell you about reporting risk only at monthly granularity?`,
    thinking: `Resampling daily P&L up to monthly P&L is a sum (or compounded product) over roughly 21 trading days, and a sum can net out a lot of volatility that any one investor actually had to live through in real time -- a sharp -6% day followed by a +2% partial recovery over the following week nets to something that reads as a mild -4% for the month, even though anyone watching the account on that specific day saw something much scarier, and anyone forced to react in the moment (a margin call, a risk-limit breach, a redemption decision) was reacting to the daily number, not the smoothed monthly one. This is the same underlying idea as "max drawdown depth vs max drawdown duration" being two different risk dimensions that get conflated into one number -- here it's "monthly aggregate loss" and "worst single-day move within the month" being two different risk dimensions that monthly-only reporting collapses into one. The fix for a tearsheet isn't to abandon monthly summaries (they're still useful for the big picture), it's to also report a separate, finer-grained statistic -- worst single day, or a rolling N-day minimum -- precisely because some risks (margin, forced liquidation, investor panic) are triggered at daily or intraday granularity, not monthly.`,
    answer: `A monthly return is a sum (or compounded product) of roughly 21 daily returns, so a very bad day can be mostly offset by a partial recovery over the rest of the month and still net out to a mild-looking monthly number -- but anyone exposed to the account in real time, or any risk control that triggers off daily moves, experienced the bad day directly, not the smoothed month. A tearsheet should report both monthly aggregates AND a finer-grained statistic like worst single day or rolling N-day drawdown, because margin calls, risk-limit breaches, and investor reactions happen at daily granularity, not monthly.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(5)
daily_ret = pd.Series(rng.normal(0.0005, 0.008, 21),
                       index=pd.bdate_range("2024-03-01", periods=21))
# inject one sharp bad day followed by a partial, multi-day recovery
daily_ret.iloc[10] = -0.06
daily_ret.iloc[11:15] += 0.012  # partial recovery nets out most of the damage by month end

monthly_ret = (1 + daily_ret).prod() - 1
worst_day = daily_ret.min()

print(f"monthly return: {monthly_ret:.4f}")   # looks like a mild, unremarkable month
print(f"worst single day: {worst_day:.4f}")    # the number a risk desk actually cares about

# a rolling N-day window catches a bad STRETCH even if no single day is extreme
rolling_5d = (1 + daily_ret).rolling(5).apply(lambda x: x.prod() - 1)
print(f"worst rolling 5-day window: {rolling_5d.min():.4f}")`,
    trap: `Reporting only monthly (or lower-frequency) return statistics on a tearsheet because they look cleaner and less noisy -- aggregation over time is a form of smoothing, and smoothing by construction can hide exactly the sharp, fast-moving risk events (flash crashes, single-day gaps, forced-liquidation triggers) that matter most operationally, even when the long-run risk/return numbers look fine.`,
    followUp: `Would reporting the strategy's annualized Sharpe ratio alongside the monthly tearsheet catch this kind of hidden single-day risk? (No -- Sharpe is computed from the same return series' mean and standard deviation, and standard deviation is itself symmetric and doesn't specifically flag isolated extreme days buried inside an otherwise ordinary-looking distribution; that's precisely why a dedicated worst-day or tail-risk statistic (CVaR, worst single day, rolling-window minimum) is reported as its own line, not inferred from Sharpe.)`,
  },
  {
    id: "qr-analytics-20261202-weekly-nav-aliasing-sharpe",
    module: "analytics",
    title: "Fixing sqrt(252) to sqrt(52) for a weekly-sampled NAV corrects the scaling, not the lost information",
    difficulty: "hard",
    question: `A fund that actually trades daily reports Sharpe ratios computed from WEEKLY NAV snapshots (one data point per Friday close), annualized with sqrt(52) instead of sqrt(252). Is adjusting the annualization constant from 252 to 52 enough to make this comparable to a daily-return Sharpe, or is something deeper lost?`,
    thinking: `Fixing the annualization constant only corrects the SCALING of the final number -- it doesn't recover the information that was thrown away by sampling weekly in the first place. A strategy that trades daily has its true return-generating process at daily frequency; collapsing five days of path into one weekly observation averages out any daily-level volatility clustering or autocorrelation structure the true daily process has, in a way that can systematically understate (if returns are smoothed or autocorrelated) a strategy's actual risk. This is a form of aliasing: you're trying to infer a signal's true behavior from samples taken at too coarse a rate, and no annualization constant, however correctly chosen, can put back information that was never captured at weekly granularity to begin with. The only real fix is computing Sharpe from the return series at its native trading frequency, then annualizing THAT correctly -- using the right sqrt(52) is necessary but nowhere near sufficient.`,
    answer: `No -- correcting sqrt(252) to sqrt(52) only fixes the annualization scaling, not the deeper problem that weekly sampling throws away the daily-level volatility structure a daily-trading strategy actually has. This is aliasing: no annualization constant can recover information never captured at that sampling frequency. The real fix is computing Sharpe from daily (or native-frequency) returns and annualizing that correctly, not patching the constant on an already-too-coarse series.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(11)
n_days = 252

# a daily return series with real day-to-day volatility clustering
daily_vol = np.abs(np.sin(np.arange(n_days) / 10)) * 0.01 + 0.005
daily_returns = rng.normal(loc=0.0003, scale=daily_vol)

dates = pd.date_range("2026-01-01", periods=n_days, freq="B")
daily = pd.Series(daily_returns, index=dates)

# correct: Sharpe computed from the native daily series
sharpe_daily = daily.mean() / daily.std() * np.sqrt(252)

# weekly NAV: compound daily returns within each week, one obs per week
weekly_nav_return = (1 + daily).resample("W-FRI").prod() - 1
sharpe_weekly = weekly_nav_return.mean() / weekly_nav_return.std() * np.sqrt(52)

print("Sharpe from native daily series:", round(sharpe_daily, 3))
print("Sharpe from weekly-sampled NAV: ", round(sharpe_weekly, 3))
# the two numbers can diverge meaningfully -- the annualization constant
# was never the problem; the sampling frequency itself threw away information`,
    trap: `Treating "use sqrt(52) instead of sqrt(252)" as the complete fix once you've noticed the data is weekly -- it's a necessary correction, but believing it makes the weekly-derived Sharpe directly comparable to a daily-derived one for the same underlying daily-trading strategy ignores that the two numbers can be measuring genuinely different amounts of captured risk, not just different units.`,
  },
  {
    id: "qr-analytics-20261203-high-water-mark-fee-path-dependency",
    module: "analytics",
    title: "Two performance-fee structures can crystallize different net Sharpe ratios from the identical gross return path",
    difficulty: "warmup",
    question: `A fund returns +25%, then -15%, then +10% over three years gross, with a 20% performance fee. One fee structure charges 20% of any year where NAV went up, regardless of the prior peak. Another -- the standard "high-water mark" (HWM) structure -- only charges 20% of NAV gains above the fund's all-time peak NAV. Do these two structures hand the investor the same net return path, given the identical gross numbers?`,
    thinking: `Trace the NAV, not just the headline return. Gross NAV after year 1 is 1.25 (a new high-water mark). After year 2's -15%, gross NAV is 1.0625 -- underwater relative to the 1.25 peak. Year 3's +10% brings gross NAV to roughly 1.17, which is a real gain in dollar terms but STILL below the original 1.25 peak. A fee structure with no memory of the prior peak sees "year 3 was positive" and charges 20% of that year's gain regardless. A true high-water-mark structure asks a different question entirely: is the fund's NAV, after this year's performance, above the highest NAV it has EVER achieved? Since 1.17 is still below 1.25, the HWM structure correctly charges zero fee in year 3 -- the investor hasn't yet been made whole, so there's nothing above the prior high to take a cut of. The non-HWM structure charges a fee anyway, purely because the year itself was green, which quietly takes a bite out of an investor who is still recovering from the prior loss and hasn't actually received a new all-time high.`,
    answer: `No -- even though the gross path is identical, a fee structure with no memory of the prior peak charges its 20% on any positive year, including year 3, when the fund gained 10% but was still recovering from year 2's loss and hadn't yet cleared its original all-time-high NAV. A true high-water-mark structure charges zero in that same year, because NAV is still below the prior peak, so there's no gain above the high-water mark to take a fee from. Same gross numbers, genuinely different net return path and net Sharpe ratio handed to the investor -- the fee structure itself is path-dependent even when the underlying strategy's gross performance is fixed.`,
    python: `import pandas as pd

gross_annual_returns = [0.25, -0.15, 0.10]
fee_rate = 0.20

# Method A: fee on any positive YEAR, with no memory of the prior peak
net_nav_a, nav = [1.0], 1.0
for r in gross_annual_returns:
    year_gain = nav * r
    fee = fee_rate * year_gain if year_gain > 0 else 0.0
    nav = nav * (1 + r) - fee
    net_nav_a.append(nav)

# Method B: fee only on NAV gains above the running ALL-TIME high-water mark
net_nav_b, nav, hwm = [1.0], 1.0, 1.0
for r in gross_annual_returns:
    nav_before_fee = nav * (1 + r)
    profit_above_hwm = max(0.0, nav_before_fee - hwm)
    nav = nav_before_fee - fee_rate * profit_above_hwm
    hwm = max(hwm, nav)
    net_nav_b.append(nav)

print("net NAV, fee ignores high-water mark:  ", [round(v, 4) for v in net_nav_a[1:]])
print("net NAV, fee respects high-water mark: ", [round(v, 4) for v in net_nav_b[1:]])
ret_a, ret_b = pd.Series(net_nav_a).pct_change().dropna(), pd.Series(net_nav_b).pct_change().dropna()
print("net Sharpe (no-HWM fee):      ", round(ret_a.mean() / ret_a.std(), 3))
print("net Sharpe (HWM-protected fee):", round(ret_b.mean() / ret_b.std(), 3))
# year 3's net NAV differs (1.1016 vs 1.122) purely from fee mechanics --
# the HWM structure passes through the full recovery year with zero fee`,
    trap: `Evaluating a fund's gross Sharpe ratio and assuming it tells you anything about what the INVESTOR actually experienced -- the fee structure's path-dependency (whether it has memory of a prior peak) can change the net return series, and therefore the net Sharpe, independent of anything the portfolio manager did differently.`,
    followUp: `What happens to a non-HWM fee structure's bite during a long, multi-year recovery from a big drawdown -- does it get better or worse than this three-year example suggests? (Worse -- every single up-year along a slow, multi-year climb back to the old peak gets charged a fee under a no-memory structure, compounding the drag across the whole recovery, while a true HWM structure charges nothing at all until the fund actually clears its old high, however many years that takes.)`,
  },
  {
    id: "qr-analytics-20261204-mixing-log-and-simple-returns-tearsheet",
    module: "analytics",
    title: "A tearsheet that compounds log returns but reports Sharpe on simple returns won't reconcile",
    difficulty: "core",
    question: `Your tearsheet computes cumulative P&L by summing log returns (so the equity curve is exp(cumsum(log_ret))), but the Sharpe ratio line uses the raw simple daily returns, annualized with sqrt(252). A colleague asks why the "implied Sharpe" from the equity curve's own CAGR and volatility doesn't match the Sharpe number printed right next to it. What's going on?`,
    thinking: `Log returns and simple returns are both legitimate, but they are not interchangeable inputs to the same statistic, and a tearsheet that pulls different return series for different rows without flagging it will produce numbers that look inconsistent even though each individual number is computed correctly in isolation. Log returns are the right choice for COMPOUNDING, because they add across time (today's log return plus tomorrow's equals the two-day log return) in a way simple returns don't -- but that same additivity means log returns are systematically slightly smaller than simple returns for the same underlying price move (the gap grows with volatility, via Jensen's inequality on the concave log function), so a mean and volatility computed on log returns understate both relative to the same statistics computed on simple returns, and the two Sharpe ratios they produce won't agree, especially as volatility rises. Neither number is "wrong" -- they're answering formally different questions -- but a single tearsheet silently mixing both conventions across different rows is a real, fixable inconsistency, not a rounding artifact to shrug off.`,
    answer: `Log returns and simple returns diverge more as volatility rises (log return is approximately simple return minus half the variance, from a second-order Taylor expansion), so a Sharpe computed on simple daily returns and a Sharpe implied by compounding log returns are two different, both-valid numbers that will never exactly agree -- the gap is itself informative about volatility drag, not a bug. The fix for a tearsheet isn't to force them to match; it's to pick one convention (simple returns for the Sharpe ratio is the market-standard choice) and use it consistently for every statistic on the page.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
simple_ret = rng.normal(0.0005, 0.02, 1000)   # daily simple returns
log_ret = np.log1p(simple_ret)                 # the correctly-compounding transform

sharpe_simple = simple_ret.mean() / simple_ret.std(ddof=1) * np.sqrt(252)
sharpe_log = log_ret.mean() / log_ret.std(ddof=1) * np.sqrt(252)

print("Sharpe on simple returns:", round(sharpe_simple, 3))
print("Sharpe on log returns:   ", round(sharpe_log, 3))
# they don't match -- log_ret is systematically pulled down by roughly
# half the variance relative to simple_ret (Jensen's inequality on log),
# and that gap widens with volatility, it isn't noise

equity_curve = np.exp(np.cumsum(log_ret))        # correct way to compound
cagr = equity_curve[-1] ** (252 / len(log_ret)) - 1
print("CAGR from the log-compounded curve:", round(cagr, 4))`,
    trap: `Treating the discrepancy as a bug to be "fixed" by forcing both numbers to agree, say by annualizing one of them differently. The two Sharpe ratios are measuring genuinely different quantities once volatility is nonzero; the fix is picking one consistent convention for the whole tearsheet, not patching the annualization math until the numbers happen to line up.`,
    followUp: `Does this gap matter more for a high-vol strategy or a low-vol one? (High-vol -- the log/simple divergence scales with variance, so a market-neutral stat-arb book barely notices it while a concentrated options-selling strategy can see a meaningfully different "headline Sharpe" depending purely on which return convention the tearsheet happens to use.)`,
  },
  {
    id: "qr-analytics-20261205-conditional-vs-unconditional-sharpe",
    module: "analytics",
    title: "Conditional vs unconditional Sharpe: a capital-pulled stretch of exact zeros changes the number in both directions at once",
    difficulty: "warmup",
    question: `A strategy traded live for 3 years but had its capital pulled for 8 months in the middle (a drawdown-triggered pause with zero P&L, not negative P&L, during that stretch). You compute Sharpe two ways: over the full 3-year daily series including the flat zero-return months, and over only the days it actually had capital allocated. The two Sharpes are meaningfully different. Which one is the "real" number, and why do they diverge?`,
    thinking: `A stretch of literal zero returns isn't noise, it's a block of observations with zero mean and zero variance sitting inside an otherwise-volatile series, and Sharpe's formula (mean over std, annualized) reacts to that block in two directions at once: it pulls the overall mean toward zero (diluting it) while also pulling the overall standard deviation down (a run of exact zeros adds no variance), and which effect dominates depends on how volatile the active periods were relative to how long the flat stretch lasted. There's no single "correct" answer independent of what the number is FOR: the unconditional (full-calendar) Sharpe reflects what an investor's actual capital experienced, opportunity cost included, while the conditional (active-period-only) Sharpe isolates the strategy's edge when it's actually deployed -- the number you'd use to decide whether to keep allocating to it.`,
    answer: `Neither is simply "more correct" -- they answer different questions. The unconditional Sharpe (full calendar, zeros included) reflects what an investor's capital actually experienced, opportunity cost and all; the conditional Sharpe (active periods only) isolates the strategy's edge when it's actually deployed, which is what you'd use to judge whether to keep allocating to it. They diverge because a block of exact zeros dilutes the mean and compresses the standard deviation at the same time, and which effect wins depends on the active-period volatility relative to how long the pause lasted.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_active = 600
pause_days = 160

active_returns = rng.normal(loc=0.0006, scale=0.01, size=n_active)
full_series = pd.Series(np.concatenate([
    active_returns[:300],
    np.zeros(pause_days),      # the capital-pulled stretch: exactly zero, not noisy
    active_returns[300:],
]))

def annualized_sharpe(returns: pd.Series) -> float:
    return returns.mean() / returns.std(ddof=1) * np.sqrt(252)

unconditional = annualized_sharpe(full_series)
conditional = annualized_sharpe(pd.Series(active_returns))

print("unconditional (full calendar): ", round(unconditional, 2))
print("conditional (active days only):", round(conditional, 2))
# the gap is the entire point -- report both, and label which is which`,
    trap: `Picking whichever of the two numbers is higher and reporting just that one without labeling it. A tearsheet that silently switches between calendar-time and active-time Sharpe across different strategies in the same comparison makes two books look more or less comparable than they actually are.`,
    followUp: `How should a multi-strategy allocator handle this when comparing strategies with different amounts of downtime? (Report both numbers explicitly, and also track utilization -- the fraction of calendar time actually deployed -- since a strategy with a great conditional Sharpe but low utilization is also tying up less capital elsewhere, which the Sharpe ratio alone can't tell you.)`,
  },
  {
    id: "qr-analytics-20261206-sharpe-blind-to-skew",
    module: "analytics",
    title: "Two strategies can share an identical Sharpe ratio while one is quietly funding small wins with rare large losses",
    difficulty: "warmup",
    question: `Two strategies have identical Sharpe ratios of 1.2 over the same three-year backtest. Strategy A's daily returns are roughly symmetric; Strategy B's are strongly negatively skewed -- frequent small gains, with occasional sharp losses. Does the identical Sharpe ratio mean these two strategies carry the same risk, and what is Sharpe structurally unable to see here?`,
    thinking: `Sharpe ratio is built from only the first two moments of the return distribution -- mean and standard deviation -- so any information living in the SHAPE of the distribution beyond those two numbers is invisible to it by construction. Negative skew (probability mass stretched into the loss tail: a "small frequent wins, rare large losses" profile common in option-selling, carry, and some mean-reversion strategies) can produce a return series with exactly the same mean and standard deviation as a symmetric series, yet the two are very different bets: the symmetric strategy's worst days are about as bad as its best days are good, while the negatively-skewed one is quietly accumulating small gains most of the time, funded by a smaller number of much larger losses -- a classic profile for a strategy that's implicitly selling insurance against a tail event. Two statistics that DO see this are skewness (the third standardized moment) and kurtosis (the fourth, tail-heaviness), and more practically, looking at max drawdown and the loss tail directly, or a downside-only measure like the Sortino ratio, rather than trusting a single risk number built to treat upside and downside volatility symmetrically.`,
    answer: `No -- Sharpe is built from only the first two moments (mean and standard deviation), so it's structurally blind to the shape of the return distribution beyond that. Strategy B's negative skew means it's funding frequent small gains with a smaller number of much larger losses -- a classic insurance-selling or some mean-reversion profile -- which carries a materially different risk-of-ruin and drawdown profile than a symmetric return series with the identical mean and standard deviation. Check skewness and kurtosis directly, and look at a downside-focused measure like the Sortino ratio or max drawdown, rather than trusting an identical Sharpe to mean identical risk.`,
    python: `import numpy as np
from scipy.stats import skew

rng = np.random.default_rng(7)
n = 750

# Strategy A: roughly symmetric daily returns
strat_a = rng.normal(loc=0.0008, scale=0.012, size=n)

# Strategy B: engineered to share A's mean and std but with strong
# negative skew -- frequent small gains, occasional sharp losses
wins = rng.normal(loc=0.0015, scale=0.006, size=n)
is_loss = rng.random(n) < 0.08
strat_b = np.where(is_loss, rng.normal(loc=-0.03, scale=0.01, size=n), wins)
strat_b = strat_b - strat_b.mean() + 0.0008  # match A's mean
strat_b = strat_b / strat_b.std() * 0.012    # match A's std

sharpe_a = strat_a.mean() / strat_a.std() * np.sqrt(252)
sharpe_b = strat_b.mean() / strat_b.std() * np.sqrt(252)
print("Sharpe A:", round(sharpe_a, 2), " Sharpe B:", round(sharpe_b, 2))
print("skew A:  ", round(skew(strat_a), 2), " skew B:  ", round(skew(strat_b), 2))
print("worst day A:", round(strat_a.min(), 4), " worst day B:", round(strat_b.min(), 4))`,
    trap: `Ranking or sizing strategies purely by Sharpe ratio when comparing one with a symmetric-looking track record against one with structurally negative skew (option-selling, some carry trades, short-vol). The two can show identical Sharpe for years right up until the negatively-skewed one's tail event finally shows up, which Sharpe gave zero advance warning of.`,
    followUp: `Would the Sortino ratio (using only downside deviation in the denominator) have flagged Strategy B as worse even over the same three years the Sharpe ratios matched? (Likely yes, directionally -- Sortino only penalizes below-target volatility, so a strategy whose variance comes disproportionately from the downside gets a worse downside-deviation number even if its overall standard deviation matches a symmetric strategy's, though with only 3 years of data the occasional-large-loss tail may still be too thin to have fired even once, which is itself the deeper point: short-sample risk statistics can look fine purely because the bad outcome hasn't happened yet, not because it's not there.)`,
  },
  {
    id: "qr-analytics-20261208-probabilistic-sharpe-ratio",
    module: "analytics",
    title: "The Probabilistic Sharpe Ratio: is an observed Sharpe actually above a threshold, given skew, kurtosis, and sample length?",
    difficulty: "hard",
    question: `A strategy shows a backtested Sharpe ratio of 1.3 over 3 years of daily data, and the fund's bar for allocating capital is a "true" Sharpe above 1.0. The return series is notably negatively skewed (occasional sharp drawdowns, many small grinding gains) with fat tails. Is 1.3 safely above the 1.0 bar, and what would you actually compute to answer that?`,
    thinking: `Treat the observed Sharpe as a noisy ESTIMATE of an unknown true Sharpe, not the true value itself, and ask how much uncertainty surrounds it given the sample you actually have. The standard formula for a Sharpe ratio's standard error assumes normally distributed returns, but negative skew and excess kurtosis both widen that standard error beyond what the normal-theory formula says -- a return series with occasional sharp drawdowns has a heavier, more uncertain left tail than a symmetric series with the same mean and variance, so the same observed Sharpe is less trustworthy than it looks under the naive formula. The Probabilistic Sharpe Ratio (PSR) directly answers "what's the probability the TRUE Sharpe exceeds some benchmark, given the observed Sharpe, sample length, skew, and kurtosis" -- a one-number answer to exactly the allocation question being asked, instead of eyeballing whether 1.3 "feels" comfortably above 1.0.`,
    answer: `Not necessarily -- the Sharpe ratio's standard error depends on the return distribution's skew and kurtosis, not just its mean and variance, and negative skew with fat tails widens that standard error beyond the normal-theory formula's estimate, making the observed 1.3 less reliable than it looks. Compute the Probabilistic Sharpe Ratio (PSR): the probability the TRUE Sharpe exceeds the 1.0 benchmark, given the observed Sharpe, sample length, skew, and kurtosis (Bailey and Lopez de Prado's formula, using a skew/kurtosis-adjusted standard error inside a normal CDF). A low PSR despite a Sharpe above the bar means the 3-year sample isn't long enough, or the tail risk too severe, to trust 1.3 over 1.0 yet.`,
    python: `import numpy as np
from scipy.stats import skew, kurtosis, norm

rng = np.random.default_rng(0)
returns = rng.normal(0.0005, 0.01, 756)  # stand-in daily returns, 3 years
returns[::40] -= 0.03  # inject occasional sharp drawdowns -> negative skew, fat tails

sr_daily = returns.mean() / returns.std(ddof=1)
sharpe_ann = sr_daily * np.sqrt(252)
sr_benchmark = 1.0 / np.sqrt(252)  # convert the annual 1.0 bar to daily units to match sr_daily
sk = skew(returns)
kt = kurtosis(returns, fisher=False)  # fisher=False -> raw kurtosis (normal = 3)
n = len(returns)

# skew/kurtosis-adjusted standard error of the Sharpe estimate
se_sr = np.sqrt((1 - sk * sr_daily + (kt - 1) / 4 * sr_daily**2) / (n - 1))

psr = norm.cdf((sr_daily - sr_benchmark) / se_sr)
print("annualized Sharpe:", round(sharpe_ann, 2))
print("PSR vs 1.0 benchmark:", round(psr, 3))`,
    trap: `Comparing the observed Sharpe directly to the benchmark number (1.3 > 1.0, looks fine) without accounting for estimation uncertainty at all. A short sample with fat left tails can show an observed Sharpe comfortably above a bar it has a real chance of actually being below -- a PSR well under, say, 0.95 is the signal that the comparison isn't safe yet, no matter how clean the raw Sharpe gap looks.`,
    followUp: `If you've also backtested 50 variants of this strategy before landing on the best one, does PSR alone still answer the right question? (No -- PSR still only asks about ONE strategy's true Sharpe against a fixed benchmark; reporting the best of 50 variants' PSR ignores the selection bias from picking the winner out of 50 tries, which is exactly what the Deflated Sharpe Ratio extends PSR to handle.)`,
  },
  {
    id: "qr-analytics-20261209-bootstrap-drawdown-distribution",
    module: "analytics",
    title: "A single historical max drawdown is one path; bootstrap-resampling the return sequence gives a distribution of plausible drawdowns instead",
    difficulty: "hard",
    question: `Your tearsheet reports a historical max drawdown of 18% over a 5-year backtest. A risk committee wants to know the probability the strategy breaches a 25% drawdown limit going forward. Is the realized 18% itself the right thing to extrapolate from, and what would you actually compute to answer their question?`,
    thinking: `The historical max drawdown is a single realized number from ONE specific ordering of returns that actually happened -- it tells you what occurred, not how likely a worse outcome was, or what could plausibly occur under a different ordering of the same underlying return-generating process. Bootstrap resampling addresses exactly this: repeatedly draw new sequences of returns from the historical sample -- in overlapping or moving BLOCKS, to preserve autocorrelation and volatility clustering rather than scrambling days independently -- recompute the equity curve and its max drawdown for each resampled path, and build up an empirical distribution of max drawdowns across thousands of simulated paths instead of trusting the single realized 18%. That distribution directly answers the committee's actual question: the fraction of simulated paths that breach 25% is a genuine probability estimate, something one historical number structurally cannot provide on its own, since a point estimate carries no sense of how much the outcome could have varied.`,
    answer: `The 18% is one realized path, not a probability distribution -- it says what happened, not how likely a worse outcome was. Block-bootstrap the historical returns (resampling in chunks, not individual days, to preserve autocorrelation) into thousands of alternative, equally-plausible return sequences, recompute each path's max drawdown, and read the probability of breaching 25% directly off the resulting empirical distribution's tail -- a single historical number can't answer a "probability of breach" question by itself.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
daily_returns = rng.normal(0.0005, 0.012, 1260)  # stand-in 5-year daily history

def max_drawdown(returns: np.ndarray) -> float:
    equity = (1 + returns).cumprod()
    running_max = np.maximum.accumulate(equity)
    return (equity / running_max - 1).min()

n_paths = 2000
block_size = 20  # resample in ~1-month blocks to roughly preserve autocorrelation
n_blocks = len(daily_returns) // block_size

drawdowns = np.empty(n_paths)
for i in range(n_paths):
    block_starts = rng.integers(0, n_blocks, size=n_blocks) * block_size
    path = np.concatenate([daily_returns[s : s + block_size] for s in block_starts])
    drawdowns[i] = max_drawdown(path)

print("historical (single-path) max drawdown:", round(max_drawdown(daily_returns), 3))
print("bootstrap median drawdown:            ", round(np.median(drawdowns), 3))
print("P(drawdown worse than -25%):          ", round((drawdowns < -0.25).mean(), 3))`,
    trap: `Bootstrapping with simple random resampling of individual days (i.i.d. draws) instead of blocks. That destroys any real autocorrelation or volatility clustering in the original series, which usually makes simulated drawdowns look LESS severe than they'd actually tend to be, understating true tail risk.`,
    followUp: `If the strategy's return-generating process might have genuinely changed -- a regime shift, not just a different random ordering of the same regime -- does block bootstrap on the full 5-year history still answer the right question? (Not fully -- block bootstrap assumes the historical sample represents the FUTURE process; with a suspected regime shift, resample from a more recent or regime-matched subsample, or model regime risk explicitly, rather than treating the whole 5-year history as equally representative of what's ahead.)`,
  },
  {
    id: "qr-analytics-20261210-annualization-factor-mismatch-sharpe-comparison",
    module: "analytics",
    title: "Comparing a Sharpe computed from daily returns against one computed from monthly returns, both annualized with the same sqrt(252), isn't actually comparing the same thing",
    difficulty: "warmup",
    question: `You report your strategy's Sharpe ratio as 1.8, annualized by multiplying the daily Sharpe by sqrt(252). A competing fund reports theirs as 2.1, computed from monthly returns and also annualized by multiplying by sqrt(252), "because that's the annualization factor." Is the 2.1 actually directly comparable to your 1.8?`,
    thinking: `The sqrt(T) annualization rule converts a Sharpe computed at one observation frequency into an annualized figure by multiplying by the square root of how many of THAT frequency's periods make up a year -- sqrt(252) for daily, since there are roughly 252 trading days a year, sqrt(12) for monthly, sqrt(52) for weekly. Reusing sqrt(252) on a MONTHLY Sharpe applies the wrong multiplier entirely, inflating it far beyond what a correct monthly-to-annual conversion would give, since sqrt(12) is much smaller than sqrt(252) -- the competing fund's 2.1 is artificially overstated by exactly that scaling error, not a genuinely stronger risk-adjusted return. Before comparing two Sharpe numbers at all, the first question has to be what base frequency each one was computed at and whether the correct frequency-specific multiplier was actually applied -- they're not comparable by just reading off the final reported number.`,
    answer: `No -- the sqrt(T) annualization multiplier is specific to the observation frequency it's converting FROM: sqrt(252) for daily, sqrt(12) for monthly, sqrt(52) for weekly. Applying sqrt(252) to a monthly Sharpe uses the wrong, much larger multiplier, artificially inflating the annualized number well beyond a correct monthly-to-annual conversion. Before comparing two reported Sharpes, check what frequency each was computed at and whether the matching multiplier was actually used -- the 2.1 isn't safely comparable to your 1.8 until that's confirmed.`,
    python: `import numpy as np

monthly_mean = 0.012
monthly_std = 0.035
monthly_sharpe = monthly_mean / monthly_std

wrong_annualized = monthly_sharpe * np.sqrt(252)   # treats months like days
right_annualized = monthly_sharpe * np.sqrt(12)    # correct: 12 months/year

print("monthly Sharpe:          ", round(monthly_sharpe, 3))
print("wrong (sqrt 252) annual: ", round(wrong_annualized, 3))
print("right (sqrt 12) annual:  ", round(right_annualized, 3))
# the sqrt(252) version is inflated by a factor of sqrt(252/12) ~= 4.6x
# relative to the correctly annualized number`,
    trap: `Assuming "annualized" is itself a well-defined, comparable endpoint regardless of which frequency the raw Sharpe came from. The annualization is only correct if the multiplier matches the frequency it's annualizing FROM, which has to be checked, not assumed, whenever comparing two external Sharpe numbers.`,
  },
  {
    id: "qr-analytics-20261211-avg-trade-pnl-vs-per-day-pnl-duration-mismatch",
    module: "analytics",
    title: "Average win and average loss computed per TRADE look identical for two strategies with very different holding periods -- but a strategy that holds winners much longer than losers has a different per-DAY P&L profile than the per-trade averages alone suggest",
    difficulty: "hard",
    question: `Two strategies report the same average winning trade (+$1,000) and the same average losing trade (-$1,000), so their per-trade profit factor and payoff ratio look identical. Strategy A holds both winners and losers for about 5 days on average. Strategy B holds winners for 15 days but cuts losers after just 2 days. Are these two strategies actually comparable on risk-adjusted performance, just from the trade-level stats alone?`,
    thinking: `A per-trade average P&L number is silent about the TIME it took to earn or lose that money, and time is exactly what a day-by-day Sharpe or volatility calculation cares about. Strategy B's "+$1,000 over 15 days" implies a much gentler, lower daily P&L path to the same total gain than a hypothetical "+$1,000 over 5 days" would, while its "-$1,000 over 2 days" is a sharp, fast loss -- so B's actual day-to-day equity curve looks smoother on the way up and only briefly rough on the way down, a materially different risk profile than A's, which spends equal time earning and losing. Two strategies can have literally identical trade-level statistics -- same average win, same average loss, same win rate -- and still produce very different Sharpe ratios and drawdown shapes purely from how those P&L amounts are distributed over time, which per-trade statistics never capture because they collapse a whole holding period into one number.`,
    answer: `No, not from trade-level averages alone -- those numbers are silent about how long each trade took to earn or lose that P&L, and a day-by-day performance measure like Sharpe is highly sensitive to exactly that. Strategy B's long, slow winners and short, fast losers imply a smoother daily P&L path on gains and a sharply concentrated path on losses, a very different risk profile from Strategy A's equal-duration trades, even with identical average win and average loss. Comparing the two properly requires looking at the day-by-day P&L or equity curve, not just per-trade summary statistics.`,
    python: `import numpy as np

# Strategy A: every trade (win or lose) spreads its P&L over 5 days evenly
a_daily = np.concatenate([
    np.full(5, 1000 / 5),   # a winning trade
    np.full(5, -1000 / 5),  # a losing trade
])

# Strategy B: winners spread over 15 days, losers cut fast over 2 days
b_daily = np.concatenate([
    np.full(15, 1000 / 15),  # the same total win, spread much more slowly
    np.full(2, -1000 / 2),   # the same total loss, realized much faster
])

def ann_sharpe(daily: np.ndarray) -> float:
    return daily.mean() / daily.std(ddof=1) * np.sqrt(252)

print("Strategy A per-day Sharpe (same duration wins/losses):", round(ann_sharpe(a_daily), 2))
print("Strategy B per-day Sharpe (slow wins, fast losses):   ", round(ann_sharpe(b_daily), 2))
# identical average win and average loss, very different realized Sharpe`,
    trap: `Assuming "same average win, same average loss, same win rate" is enough to call two strategies equivalent in risk-adjusted terms. Those three numbers alone say nothing about the TIME dimension, and risk-adjusted return is fundamentally a per-unit-of-time measure.`,
    followUp: `Does profit factor (gross wins / gross losses) at least capture this? (No -- profit factor is also duration-blind, since it just sums total dollars won and lost per trade; it would report the exact same number for both strategies here despite their very different day-by-day risk profiles.)`,
  },
  {
    id: "qr-analytics-20261212-calmar-ratio-drawdown-history-length-bias",
    module: "analytics",
    title: "Calmar ratio rewards a strategy purely for having a short track record that hasn't yet lived through its own worst-case drawdown",
    difficulty: "core",
    question: `Two strategies have identical Sharpe ratios and nearly identical return distributions, but Strategy A has 3 years of live history and Strategy B has 10. Strategy A's Calmar ratio (CAGR divided by max drawdown) comes out noticeably higher. Is Strategy A actually the better risk-adjusted performer?`,
    thinking: `Max drawdown is a running MINIMUM computed over the whole track record -- as you add more history it can only stay the same or get worse, never improve, because a longer sample simply gets more opportunities to realize its own tail event. A strategy with only 3 years of live data just hasn't been running long enough to have experienced the kind of multi-sigma stretch that a 10-year history eventually will, purely as a function of sample length, with zero actual difference in the strategy's true underlying risk. So a shorter-history strategy mechanically tends to show a smaller max drawdown and a correspondingly inflated Calmar ratio, even when both strategies are generated by the exact same underlying return process -- which makes Calmar a poor tool for comparing strategies across unequal track-record lengths. The fix is to either compare both strategies' drawdowns over the identical historical window, or bootstrap-resample each return distribution over a common horizon and compare the resulting drawdown distributions rather than each one's single realized worst day.`,
    answer: `Not necessarily -- max drawdown is a running minimum that can only worsen as more history accumulates, so a strategy with a shorter live track record has mechanically had fewer chances to realize its own worst-case stretch, inflating its Calmar ratio purely as an artifact of sample length with no real difference in underlying risk. Before trusting the comparison, either evaluate both strategies' drawdowns over the identical historical window, or bootstrap-simulate a common horizon for each return distribution and compare the resulting drawdown distributions instead of each one's single realized worst case.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
daily_mean, daily_vol = 0.0004, 0.01  # identical return-generating process for both

def max_drawdown(returns: np.ndarray) -> float:
    nav = np.cumprod(1 + returns)
    running_peak = np.maximum.accumulate(nav)
    return (nav / running_peak - 1).min()

# simulate MANY paths at each horizon from the SAME process, average the
# resulting max drawdown, to isolate the effect of history length alone
n_paths = 2000
dd_3yr = [max_drawdown(rng.normal(daily_mean, daily_vol, 252 * 3)) for _ in range(n_paths)]
dd_10yr = [max_drawdown(rng.normal(daily_mean, daily_vol, 252 * 10)) for _ in range(n_paths)]

print("avg max drawdown, 3yr history: ", round(np.mean(dd_3yr), 4))
print("avg max drawdown, 10yr history:", round(np.mean(dd_10yr), 4))
# the 10-year paths show a visibly worse average drawdown than the 3-year
# paths, despite being drawn from the IDENTICAL return-generating process`,
    trap: `Comparing Calmar ratios (or raw max drawdown) across strategies or managers with very different track-record lengths without adjusting for the fact that drawdown is a running minimum, not a stable property of the return distribution.`,
    followUp: `Does the same bias apply to comparing max drawdown directly, not just Calmar? (Yes, identically -- any comparison based on max drawdown across unequal history lengths carries this bias, since the underlying quantity being compared is itself a function of how much time each strategy has had to realize its tail.)`,
  },
  {
    id: "qr-analytics-20261213-comparing-sharpe-over-mismatched-periods",
    module: "analytics",
    title: "Strategy A's Sharpe over 2022-2024 beating Strategy B's Sharpe over 2018-2024 doesn't mean A is better -- they were graded on different markets",
    difficulty: "warmup",
    question: `A teammate reports Strategy A has a Sharpe of 1.8 and Strategy B has a Sharpe of 1.1, and concludes A is the stronger strategy. You notice A's backtest only runs 2022-2024 while B's runs 2018-2024. What's wrong with the comparison as stated, and what would you ask for before accepting the conclusion?`,
    thinking: `A Sharpe ratio is always a statement about a strategy's performance over ONE specific sample of market history -- it is not a stable property of the strategy itself, the way a chess rating aims to be independent of which opponents you happened to play. If A's window excludes a period that was hard on B (say, a volatile 2018-2021 stretch), the comparison isn't "which strategy is better," it's "which strategy had the easier test." The right fix is almost always to recompute both Sharpes over the SAME overlapping window first -- that's the only truly apples-to-apples number -- and only then separately ask whether B's performance over its extra years says anything useful (maybe it shows B has a longer track record of surviving hard regimes, which is actually a point in B's favor, not against it, once framed correctly). Reporting two Sharpes computed over different calendar spans next to each other as if they answer the same question is a common, easy-to-miss framing error, since both numbers individually look perfectly legitimate.`,
    answer: `A Sharpe ratio reflects performance over its specific sample window, not a fixed property of the strategy -- comparing A's 2022-2024 Sharpe to B's 2018-2024 Sharpe is really comparing two different markets, not two strategies on equal footing. Before accepting the conclusion, recompute both Sharpes over the identical overlapping window (2022-2024 for both) as the real apples-to-apples comparison, and treat B's additional 2018-2021 track record as a separate, additional data point about robustness -- not as part of the same head-to-head number.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(11)
dates_full = pd.bdate_range("2018-01-02", "2024-12-31")
dates_recent = dates_full[dates_full >= "2022-01-01"]

strat_a_recent = pd.Series(rng.normal(0.0008, 0.009, size=len(dates_recent)), index=dates_recent)
strat_b_full = pd.Series(rng.normal(0.0004, 0.010, size=len(dates_full)), index=dates_full)

def sharpe(returns: pd.Series) -> float:
    return returns.mean() / returns.std() * np.sqrt(252)

print("A, its own full window (2022-2024): ", round(sharpe(strat_a_recent), 2))
print("B, its own full window (2018-2024): ", round(sharpe(strat_b_full), 2))
# the reported, mismatched comparison -- different market regimes, not an apples-to-apples test

strat_b_same_window = strat_b_full.loc[strat_b_full.index.isin(dates_recent)]
print("A vs B, SAME window (2022-2024 only):",
      round(sharpe(strat_a_recent), 2), "vs", round(sharpe(strat_b_same_window), 2))
# this is the only comparison that actually isolates strategy skill from sample period`,
    trap: `Treating a Sharpe ratio as if it's a context-free score, like a test grade on a fixed scale, rather than a number that's always conditional on the specific market history it was computed over -- two individually correct Sharpe numbers can still be an invalid comparison when placed side by side.`,
    followUp: `If B's same-window Sharpe still trails A's, does that settle which strategy is better going forward? (No -- it settles which one performed better over that specific realized window, which is still just one sample path; it's evidence, not proof, and B's longer track record surviving additional regimes A has never been tested on is a separate consideration worth weighing alongside the matched-window number, not something the matched comparison erases.)`,
  },
  {
    id: "qr-analytics-20261214-transfer-coefficient-constrained-vs-unconstrained",
    module: "analytics",
    title: "The transfer coefficient: why a portfolio built from a great signal under real-world constraints can realize a much lower information ratio than the signal's own IC would predict",
    difficulty: "hard",
    question: `The Fundamental Law says IR is approximately IC times the square root of breadth -- a signal with IC 0.05 and 200 independent bets a year should give an IR around 0.7. Your live book runs that exact signal with that exact breadth, long-only, with sector caps and a position-size limit, and its realized IR comes in well below 0.7. The signal's IC genuinely measured 0.05 out of sample. What's missing from the simple IC-times-sqrt(breadth) formula, and what single number captures it?`,
    thinking: `The basic Fundamental Law implicitly assumes you can turn your signal into portfolio weights with NO friction -- the unconstrained optimal portfolio that perfectly scales each name's weight to its forecast, with no long-only floor, no sector cap, no position-size ceiling fighting it. Your real book can't do that: long-only clips every negative-signal name at zero instead of shorting it, sector caps force some high-conviction names down and some low-conviction names up to stay within a bucket, and a position cap flattens your highest-conviction bets exactly where the signal would want to lean hardest. Every one of those constraints bends your actual weights away from the theoretically optimal, signal-proportional weights, and the GAP between "what the signal wants" and "what the constrained optimizer can actually deliver" is exactly what the transfer coefficient (Clarke, de Silva, Thorley) measures: it's the correlation between your constrained portfolio's active weights and the unconstrained optimal weights the same signal would imply, ranging from 1 (no friction at all) down toward 0 (the constraints have mangled the signal almost beyond recognition). The corrected law is IR is approximately TC times IC times sqrt(breadth) -- so a TC of, say, 0.6 explains realizing roughly 60% of the IR the raw IC-and-breadth numbers promised, with nothing wrong with the signal itself.`,
    answer: `The basic Fundamental Law assumes frictionless implementation; your long-only mandate, sector caps, and position limits all bend your actual weights away from the unconstrained, signal-proportional optimal weights. The transfer coefficient (TC) is the correlation between your actual constrained weights and those unconstrained optimal weights, and the corrected relationship is IR is approximately TC times IC times sqrt(breadth) -- a TC well below 1 means the constraints, not the signal, are responsible for most of the shortfall between predicted and realized IR.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_names = 300

# the unconstrained optimal weight the signal alone would imply,
# proportional to each name's forecast score
signal_score = rng.normal(0, 1, size=n_names)
unconstrained_weight = signal_score / np.abs(signal_score).sum()

# the REAL book: long-only (clip negatives to zero), then renormalize,
# then cap any single name at 1% of the book
constrained_weight = np.clip(unconstrained_weight, 0, None)
constrained_weight = constrained_weight / constrained_weight.sum()
constrained_weight = np.minimum(constrained_weight, 0.01)
constrained_weight = constrained_weight / constrained_weight.sum()

transfer_coefficient = np.corrcoef(unconstrained_weight, constrained_weight)[0, 1]

ic = 0.05
breadth = 200
ir_unconstrained_estimate = ic * np.sqrt(breadth)
ir_with_transfer_coefficient = transfer_coefficient * ic * np.sqrt(breadth)

print("transfer coefficient:", round(transfer_coefficient, 2))
print("IR implied by IC and breadth alone:", round(ir_unconstrained_estimate, 2))
print("IR corrected for implementation constraints:",
      round(ir_with_transfer_coefficient, 2))`,
    trap: `Concluding the signal has "decayed" or is somehow weaker live than in research when realized IR undershoots the IC-and-breadth prediction -- if the IC itself still measures the same out of sample, the shortfall is very often sitting entirely in the transfer coefficient, i.e. in how much the implementation constraints are bending the portfolio away from the signal, not in the signal itself.`,
    followUp: `Would relaxing the position-size cap alone (keeping long-only and sector caps) necessarily raise the transfer coefficient? (Usually yes, since it removes one source of divergence between constrained and unconstrained weights, but not always -- if the position cap wasn't actually binding for most names to begin with, relaxing it changes very little, so the right diagnostic is checking which constraint is binding most often, the same "which constraint is actually binding" logic used elsewhere in portfolio construction.)`,
  },
  {
    id: "qr-analytics-20261215-rolling-sharpe-window-outlier-rolloff",
    module: "analytics",
    title: "A rolling 12-month Sharpe ratio can jump sharply on a day nothing happened, just because an old outlier return finally rolled out of the window",
    difficulty: "warmup",
    question: `You're charting a strategy's rolling 252-day Sharpe ratio. On a completely quiet trading day with a tiny, unremarkable return, the rolling Sharpe jumps noticeably. Nothing newsworthy happened today -- so why did the chart move?`,
    thinking: `A rolling-window statistic depends on the ENTIRE window, not just the day you just added -- it's computed fresh from all 252 days currently inside the window, and every day the window slides forward by one, it also drops the oldest day off the back. If that departing day was itself an outlier, a big win or a sharp loss from a year ago, removing it from the mean and standard deviation calculation can move the Sharpe ratio by more than today's ordinary return possibly could on its own -- the chart isn't reacting to today, it's reacting to the ABSENCE of a day from a year ago. This is worth recognizing on sight, because it's easy to misread a rolling-Sharpe jump as "something changed about the strategy today" when the real story is "the window's composition changed," and the two call for completely different reactions -- one needs investigation, the other doesn't.`,
    answer: `A rolling window's statistic depends on every day still inside it, including the oldest day about to drop off -- if that departing day was a big outlier return from a year ago, removing it from the mean/std calculation can shift the Sharpe ratio more than today's ordinary return ever could. The jump reflects a changed window composition, not a changed strategy, and checking what fell OFF the back of the window, not just what was added, is the first thing to look at before concluding anything changed today.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(1)
n = 300
returns = pd.Series(rng.normal(0.0005, 0.01, n))
returns.iloc[20] = -0.15   # one large outlier loss, 20 days into the series

rolling_sharpe = (
    returns.rolling(252).mean() / returns.rolling(252).std() * np.sqrt(252)
)

# the day the outlier is still INSIDE the 252-day window vs the day it just left it
still_inside = rolling_sharpe.iloc[271]   # window = days [20, 271], outlier included
just_dropped = rolling_sharpe.iloc[272]   # window = days [21, 272], outlier excluded

print(round(still_inside, 2))  # lower -- the outlier is dragging the window's Sharpe down
print(round(just_dropped, 2))  # noticeably higher -- same day's actual return, no news`,
    trap: `Investigating today's trading activity or news for an explanation when a rolling Sharpe chart jumps, without first checking whether the move is explained entirely by which day fell off the back end of the window.`,
  },
  {
    id: "qr-analytics-20261216-brinson-allocation-selection-attribution",
    module: "analytics",
    title: "Brinson attribution splits a portfolio's excess return over its benchmark into an allocation effect (overweighting the right sectors) and a selection effect (picking the right names within a sector) -- conflating them hides which skill is actually driving performance",
    difficulty: "hard",
    question: `Your portfolio beat its benchmark by 3% this quarter. Your PM wants to know: did that come from overweighting the sectors that happened to do well, or from picking better names within each sector? How do you decompose that, and why does it matter?`,
    thinking: `Brinson attribution breaks total excess return into pieces by comparing your portfolio's sector weights and sector returns against the benchmark's. The allocation effect asks: if you'd held the benchmark's exact stocks within each sector but YOUR sector weights, how much excess return would that alone produce -- it isolates the value of your sector tilts. The selection effect asks the complementary question: if you'd held the benchmark's sector weights but YOUR stock picks within each sector, how much excess return comes from picking better names -- it isolates stock-picking skill independent of any sector bet. The two effects are computed from the same cross tabulation of your weight and the benchmark's weight against your return and the benchmark's return per sector, and they matter because a PM who thinks they're a good stock-picker but is actually just riding sector momentum needs to know the difference before the next regime shift, when that sector momentum reverses.`,
    answer: `Brinson attribution decomposes excess return into an allocation effect (value from over- or underweighting sectors relative to the benchmark, holding stock selection at the benchmark's within-sector picks) and a selection effect (value from which stocks you picked within each sector, holding sector weights at the benchmark's). Computing both from the same per-sector weight and return data tells the PM whether outperformance came from sector timing or genuine stock selection, which have very different odds of persisting.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["Tech", "Energy", "Healthcare"],
    "port_weight": [0.50, 0.10, 0.40],
    "bench_weight": [0.30, 0.30, 0.40],
    "port_return": [0.08, 0.02, 0.05],
    "bench_return": [0.06, 0.04, 0.05],
})

# allocation: value from YOUR weight vs benchmark weight, using the BENCHMARK's
# own sector return -- isolates the sector-tilt decision from stock-picking
df["allocation"] = (df["port_weight"] - df["bench_weight"]) * df["bench_return"]

# selection: value from YOUR stock picks' return vs the benchmark's return
# within the sector, using the BENCHMARK's weight -- isolates picking skill
df["selection"] = df["bench_weight"] * (df["port_return"] - df["bench_return"])

total_excess = (df["port_weight"] * df["port_return"]).sum() - (df["bench_weight"] * df["bench_return"]).sum()
print(df[["sector", "allocation", "selection"]])
print("allocation total:", round(df["allocation"].sum(), 4))
print("selection total:", round(df["selection"].sum(), 4))
print("total excess return:", round(total_excess, 4))`,
    trap: `Reporting only total excess return without decomposing it -- a PM can look skilled purely from a lucky sector overweight even with mediocre or negative stock selection, and that distinction disappears unless allocation and selection are reported separately.`,
    followUp: `What happens to the decomposition if there's also an interaction term? (The simple two-term Brinson model leaves a residual interaction effect, weight difference times return difference, that some frameworks report as a third term and others fold into selection by convention -- know which convention your shop uses before comparing numbers across teams.)`,
  },
  {
    id: "qr-analytics-20261217-market-neutral-benchmark-vs-cash",
    module: "analytics",
    title: "Benchmarking a market-neutral book against the S&P 500 judges it by a standard it was never trying to meet",
    difficulty: "warmup",
    question: `A long-short, dollar-neutral strategy returned 8% this year while the S&P 500 returned 20%. Someone on the desk calls it a disappointing year. Is that the right way to read the number?`,
    thinking: `A market-neutral book is explicitly constructed to have ~0 net exposure to the market's direction, which means it isn't trying to capture the market's return at all -- comparing it to the S&P is comparing two strategies with totally different jobs. The right baseline for a market-neutral book is roughly cash (a risk-free rate, or sometimes 0%), because that's the return you'd get for taking zero directional market bet; the 8% is then compared against that baseline, not against whatever the market happened to do, and judged on risk-adjusted terms (Sharpe, Information Ratio) rather than raw return next to a benchmark it was designed to be independent from. A year the S&P returns 20% and the market-neutral book returns 8% over cash with low volatility can be a genuinely excellent year for what the strategy is supposed to deliver -- diversifying return uncorrelated with the market, not beating it.`,
    answer: `A market-neutral book's mandate is near-zero correlation to market direction, so the S&P isn't its benchmark -- cash (the risk-free rate) is, since that's the return available for taking no market bet at all. 8% over cash with low volatility and low market correlation can be a strong result even in a year the S&P returns 20%, because the two strategies are being judged against entirely different jobs.`,
    trap: `Reflexively comparing every strategy's return to "the market" regardless of its mandate -- a benchmark should represent the return available from NOT running the strategy's specific bet, and for a market-neutral book that's cash, not an equity index it was deliberately built to avoid correlating with.`,
    followUp: `What's the analogous mistake for a benchmark-relative long-only mandate? (Comparing it to cash instead of its stated benchmark -- there the S&P (or whatever index it's mandated against) is the right comparison, and Information Ratio, not Sharpe against cash, is the metric that matches that mandate.)`,
  },
  {
    id: "qr-analytics-20261218-time-weighted-vs-dollar-weighted-return",
    module: "analytics",
    title: "A large subscription right before a strong quarter can make the fund-level return diverge sharply from what an investor present the whole period actually earned -- time-weighted versus dollar-weighted return",
    difficulty: "hard",
    question: `Your fund's AUM grew from $100M to $150M mid-year because of a large new subscription, arriving right before a strong quarter. The PM reports a 25% return for the year. An investor who was invested since January computes their own personal return and gets 14%. Both numbers can be correct at the same time -- why, and which one belongs on a marketing tearsheet versus on that individual investor's statement?`,
    thinking: `This is the distinction between time-weighted return (TWR) and dollar-weighted (money-weighted) return, which is essentially an IRR on the fund's cash flows. TWR breaks the period into sub-periods at every external cash flow, compounds each sub-period's percentage return, and deliberately ignores how much money was actually in the fund during each sub-period -- which isolates the manager's skill from the TIMING of flows the manager doesn't control. MWR/IRR does the opposite on purpose: it weights each sub-period's return by how much capital was actually at risk during it, so a large subscription landing right before a strong quarter mechanically pulls the fund-level MWR toward that quarter's return, even though an investor who held the whole year experienced a smaller blended result because their own capital was exposed to the weaker early months too. Neither number is wrong -- they're answering different questions, and GIPS-style reporting mandates TWR specifically so one manager's track record is comparable to another's without being distorted by whatever flow timing happened to occur.`,
    answer: `This is time-weighted return (TWR) versus dollar-weighted/money-weighted return (MWR, essentially an IRR). TWR compounds sub-period returns split at each cash flow while ignoring flow size, isolating manager skill from flow timing; MWR weights returns by how much capital was actually invested when they occurred, so a large subscription right before a strong quarter pulls the fund-level MWR above what a full-period investor actually earned. GIPS-compliant marketing reports TWR for cross-manager comparability; an individual investor's own statement should reflect their personal MWR/IRR on their own capital.`,
    python: `import numpy as np
import numpy_financial as npf

# quarterly fund values and one large mid-year subscription
values = [100, 108, 150, 172, 190]       # fund value at each quarter boundary ($M)
flows =  [0,   0,   40,  0,   0]          # external subscription of $40M before Q3

# time-weighted: compound each sub-period's return, net of that period's own flow
sub_period_returns = []
for i in range(1, len(values)):
    start = values[i - 1]
    end = values[i] - flows[i]  # strip the flow back out before computing that period's return
    sub_period_returns.append(end / start - 1)
twr = np.prod([1 + r for r in sub_period_returns]) - 1

# dollar-weighted: solve for the IRR of (initial value), flows, and ending value as cash flows
cashflows = [-values[0]] + [-f for f in flows[1:]] + [values[-1]]
mwr = npf.irr(cashflows)

print("TWR:", round(twr, 4), "  MWR (IRR):", round(mwr, 4))`,
    trap: `Reporting a single fund-level blended return number to an individual investor as if it were their own personal return -- when their own capital's flow timing differs from the fund's composite flow timing, the two figures are genuinely different numbers, and handing over the wrong one misrepresents what that investor actually experienced.`,
    followUp: `What does strict GIPS compliance require about WHEN the portfolio gets valued for TWR purposes? (Valuing the portfolio at every external cash flow date, not just at month-end -- approximated in practice by valuing at least daily, since a large flow landing mid-month and only being split at month-end reintroduces exactly the same distortion TWR is meant to remove.)`,
  },
  {
    id: "qr-analytics-20261219-information-ratio-vs-sharpe-different-denominator",
    module: "analytics",
    title: "Information ratio and Sharpe ratio can tell very different stories about the same strategy, because they divide by different kinds of risk",
    difficulty: "warmup",
    question: `A long-only strategy benchmarked against the S&P 500 reports a Sharpe ratio of 1.2 and an information ratio of 0.3. A teammate asks why the second number is so much lower than the first, and whether that means the strategy is actually bad. How do you explain the gap?`,
    thinking: `Write down what each ratio's denominator actually measures, because the numbers aren't two estimates of the same thing. Sharpe divides the strategy's TOTAL excess return (over the risk-free rate) by its TOTAL volatility -- every source of return variation counts against it, including whatever the strategy earns just from being correlated with the overall market going up most of the time. Information ratio divides ACTIVE return (strategy minus benchmark, not minus risk-free) by TRACKING ERROR -- the volatility of just the difference between the strategy and its benchmark. A long-only strategy that's mostly just long the market, with a modest tilt on top, has most of its total volatility explained by market exposure it shares with the benchmark; that shared component inflates the Sharpe's numerator and contributes to its denominator in a way that roughly cancels, while contributing almost nothing to tracking error, since the benchmark has that same market exposure too. So a respectable Sharpe driven mostly by beta, with a small, noisy active tilt on top, naturally produces a much smaller information ratio -- the IR is specifically answering "how good is your SKILL versus the benchmark," stripped of market exposure both share, while Sharpe answers "how good is the whole package, market exposure included."`,
    answer: `They're not measuring the same risk. Sharpe divides total excess return by total volatility, so a long-only strategy's shared market exposure with its benchmark inflates the Sharpe numerator while contributing to, but roughly cancelling in, the denominator. Information ratio instead divides active return (strategy minus benchmark) by tracking error -- the volatility of just the difference -- which strips out exactly that shared market component. A decent Sharpe driven mostly by beta with a modest, noisy active tilt on top naturally produces a much lower IR, because the IR is specifically grading the skill layered on top of the market exposure, not the market exposure itself. 0.3 isn't necessarily bad for a long-only tilt strategy -- it needs its own context (a 0.5+ IR is usually considered strong), not a direct comparison to the Sharpe number.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 1000
market_ret = rng.normal(0.0004, 0.01, n)       # shared market factor
active_tilt = rng.normal(0.00005, 0.004, n)     # the strategy's actual skill, noisy
rf = 0.00005

strategy_ret = market_ret + active_tilt          # mostly beta, modest tilt on top
benchmark_ret = market_ret                       # benchmark has the same market exposure

sharpe = (strategy_ret.mean() - rf) / strategy_ret.std() * np.sqrt(252)

active_ret = strategy_ret - benchmark_ret        # tracking error series
info_ratio = active_ret.mean() / active_ret.std() * np.sqrt(252)

print("Sharpe:            ", round(sharpe, 2))
print("Information ratio: ", round(info_ratio, 2))
# Sharpe picks up the shared market exposure; IR isolates just the tilt`,
    trap: `Treating IR as "a worse version of Sharpe" and concluding the strategy underperforms because 0.3 is a smaller number than 1.2. They're on different scales measuring different things -- a 0.3 information ratio needs to be judged against typical active-management IRs (where anything above roughly 0.5 is considered strong and consistently above 1.0 is rare), not against the Sharpe ratio computed on the same strategy.`,
    followUp: `What happens to the information ratio, holding the strategy's actual positions fixed, if you swap the benchmark for one the strategy happens to be less correlated with? (Tracking error goes up because the strategy and the new benchmark diverge more, so the IR's denominator grows and the ratio falls -- the IR is a statement about skill relative to a SPECIFIC benchmark choice, and picking a different, less-appropriate benchmark can make an identical set of positions look like it has much less skill.)`,
  },
  {
    id: "qr-analytics-20261220-hit-rate-alone-misleading-without-payoff-ratio",
    module: "analytics",
    title: "A strategy with a 30% win rate sounds bad in isolation, but can be highly profitable if the average win is large enough relative to the average loss -- hit rate only means something alongside the payoff ratio and the breakeven win rate it implies",
    difficulty: "warmup",
    question: `A new systematic strategy shows a 30% hit rate across 2,000 trades -- it loses money on 7 out of every 10 trades. Your PM's first reaction is that this looks broken. You pull the trade log and it's actually been solidly profitable. How is that possible, and what two additional numbers do you need to explain it?`,
    thinking: `Separate two questions a single hit-rate number conflates: how often you're right, and how much you make when right versus how much you lose when wrong. A strategy can be profitable at a low hit rate if its average win is a large enough multiple of its average loss -- that ratio is the payoff ratio (average win / average loss), and the two combine into a breakeven hit rate: 1 / (1 + payoff ratio), the minimum win rate needed to break even at that payoff ratio. A trend-following or options-buying style often looks exactly like this -- frequent small losses funded by occasional large wins -- while a mean-reversion or premium-selling style tends to invert it, a high hit rate funding rare but large losses. Hit rate alone tells you nothing about which regime you're in.`,
    answer: `A low hit rate can still be profitable if the payoff ratio -- average win divided by average loss -- is high enough. The breakeven hit rate for a given payoff ratio is 1/(1+payoff ratio): at a 3.65x payoff ratio, you only need to win about 21.5% of the time to break even, so a 30% hit rate with that payoff profile is comfortably profitable, not broken. You need hit rate, average win, and average loss together (or equivalently hit rate and payoff ratio) -- any one alone doesn't tell you whether the strategy makes money.`,
    python: `import numpy as np

rng = np.random.default_rng(7)
n_trades = 2000
is_win = rng.random(n_trades) < 0.30                        # 30% hit rate
win_pnl = rng.gamma(shape=2.0, scale=150, size=n_trades)     # avg win ~300
loss_pnl = -rng.gamma(shape=2.0, scale=40, size=n_trades)    # avg loss ~80

hit_rate = is_win.mean()
avg_win = win_pnl[is_win].mean()
avg_loss = -loss_pnl[~is_win].mean()
payoff_ratio = avg_win / avg_loss
breakeven_hit_rate = 1 / (1 + payoff_ratio)

print("hit rate:", round(hit_rate, 3))                      # 0.3
print("payoff ratio:", round(payoff_ratio, 2))               # 3.65
print("breakeven hit rate needed:", round(breakeven_hit_rate, 3))  # 0.215
print("total pnl:", round(float(np.where(is_win, win_pnl, loss_pnl).sum()), 0))  # 64175
# 30% hit rate comfortably clears a ~21.5% breakeven -- solidly profitable`,
    trap: `Judging a strategy's quality from hit rate alone in either direction -- a high hit rate with a bad payoff ratio (many small wins funding one rare catastrophic loss) can be a net loser despite "winning most of the time," exactly the failure mode that blows up strategies that look great until the one day they don't.`,
    followUp: `Which style typically has a low hit rate with a high payoff ratio, versus the reverse? (Trend-following and long-volatility strategies typically show low hit rate, high payoff ratio -- lots of small false signals funded by rare big trends or tail moves; premium-selling and mean-reversion strategies typically invert it -- high hit rate, low payoff ratio, collecting small gains most of the time against rare but large losses when the thesis fails.)`,
  },
  {
    id: "qr-analytics-20261221-long-short-carry-vs-price-return-decomposition",
    module: "analytics",
    title: "A dollar-neutral long-short book's total return splits into a price-return component and a net financing carry component -- and a 'flat' book can still make or lose money purely from carry",
    difficulty: "core",
    question: `Your long-short book is dollar-neutral, and this month the long and short legs' PRICE moves roughly canceled out -- yet the book posted a small positive return. The PM asks where that return came from if price action was a wash. What's the other component, and how do you decompose it?`,
    thinking: `For a dollar-neutral long-short book, total P&L has at least two separable sources: the price-return spread between the long and short legs (which can genuinely net to near zero if both sides moved together), and the FINANCING/carry leg. On the short side you typically receive a rebate on the cash proceeds from the short sale, minus the stock's own borrow fee you pay the lender; on the long side you pay financing or margin interest on the capital deployed. Net financing carry equals short rebate earned, minus borrow fee paid, minus long financing cost -- and it accrues daily regardless of whether prices moved at all. In a flat-price month this carry leg can be the ENTIRE realized return, and decomposing it explicitly matters: it tells the PM the signal was flat and the book just collected a structural, largely signal-independent spread from financing rates, which behaves very differently across rate regimes than genuine stock-picking skill.`,
    answer: `The other source is net financing carry -- short-sale rebate interest received, minus the stock borrow fee paid, minus financing or margin interest paid on the long leg's capital. It accrues daily independent of price moves, so in a month where the long and short legs' prices roughly offset, carry can be the entire realized return. Decompose total return into price-return spread plus net carry explicitly, because conflating the two means mistaking a structural financing-rate effect for signal skill.`,
    python: `# one month, dollar-neutral book: long and short legs' prices roughly offset
long_price_return = 0.0120    # 1.2% on the long leg's notional
short_price_return = 0.0110   # the shorted name ALSO rose ~1.1% -- you owe that move

# price-return spread: long leg gain minus what you owe on the short's move
price_spread = long_price_return - short_price_return  # a near wash, not exactly zero

short_rebate_rate_monthly = 0.0030    # interest earned on short-sale cash proceeds
borrow_fee_rate_monthly = 0.0008      # fee paid to borrow the shorted stock
long_financing_rate_monthly = 0.0012  # margin interest paid on long capital

net_carry = short_rebate_rate_monthly - borrow_fee_rate_monthly - long_financing_rate_monthly

total_return = price_spread + net_carry

print(round(price_spread, 4))   # 0.0010 -- price action really was close to a wash
print(round(net_carry, 4))      # 0.0010 -- but carry alone added another 10bps
print(round(total_return, 4))   # 0.0020 -- the small positive return the PM noticed`,
    trap: `Attributing the whole month's positive return to "the signal worked" without decomposing it. If it was actually carry-driven, that return is sensitive to prevailing short-rebate and borrow-fee levels -- which move with the broader rate environment -- not to the quality of the long and short picks, and will behave completely differently once rates change.`,
    followUp: `How would a persistently hard-to-borrow short name change this decomposition? Its borrow fee can exceed the short rebate entirely, turning that position's carry NEGATIVE even while the book stays dollar-neutral overall -- so carry should really be computed per position and summed, not estimated as one blended book-level rate, especially when a handful of names are expensive to borrow.`,
  },
  {
    id: "qr-analytics-20261222-sleeve-level-treynor-mazuy-market-timing-decomposition",
    module: "analytics",
    title: "A whole-book Treynor-Mazuy market-timing test shows significant timing skill -- but it's entirely one sleeve, and testing the aggregate hides that",
    difficulty: "core",
    question: `You run a Treynor-Mazuy regression (excess return regressed on market excess return plus market excess return squared) on your fund's combined daily returns and get a significant positive coefficient on the squared term, suggesting real market-timing skill. The fund has three sleeves run by different PMs. How would you find out if that timing signal is real and broad, or just one sleeve, and why does testing only the aggregate risk missing that?`,
    thinking: `A whole-book regression averages away any heterogeneity across sleeves -- a coefficient that's significantly positive in aggregate is equally consistent with every sleeve timing the market a little, or one sleeve timing it a lot while the other two contribute pure noise around zero, and the aggregate test alone can't distinguish them. The fix is mechanical: rerun the identical Treynor-Mazuy regression separately on each sleeve's own daily return series, holding everything else -- the market series, the time window -- fixed, and compare the three coefficients and their own significance. If only one sleeve's coefficient is significant and the other two are statistically indistinguishable from zero, the fund-level finding is really a statement about that one PM, not about the firm's aggregate process, which matters enormously for capital allocation and for whether the "skill" is likely to persist if that PM leaves or the sleeve gets resized.`,
    answer: `Rerun the same Treynor-Mazuy regression separately on each sleeve's own return series against the same market factor and window, then compare the three coefficients and their individual significance. If the timing coefficient is significant in only one sleeve, the aggregate finding is really describing that one PM's process, not a firm-wide skill -- a distinction that matters directly for capital allocation and for how much the result should be expected to persist.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 500
mkt_excess = rng.normal(0.0003, 0.01, n)

# sleeve A genuinely times the market (its exposure to the squared term is
# real); sleeves B and C are pure noise around a flat beta -- no real timing
sleeve_a = 0.5 * mkt_excess + 3.0 * mkt_excess**2 + rng.normal(0, 0.005, n)
sleeve_b = 0.4 * mkt_excess + rng.normal(0, 0.006, n)
sleeve_c = 0.3 * mkt_excess + rng.normal(0, 0.006, n)
fund = (sleeve_a + sleeve_b + sleeve_c) / 3

def treynor_mazuy(sleeve_returns, mkt):
    x = sm.add_constant(np.column_stack([mkt, mkt**2]))
    model = sm.OLS(sleeve_returns, x).fit()
    return model.params[2], model.pvalues[2]  # squared-term coef, p-value

for name, series in [("fund", fund), ("sleeve_a", sleeve_a),
                      ("sleeve_b", sleeve_b), ("sleeve_c", sleeve_c)]:
    coef, pval = treynor_mazuy(series, mkt_excess)
    print(name, "timing coef:", round(coef, 3), "p-value:", round(pval, 4))
# the fund-level coefficient looks significant, but only sleeve_a's does --
# averaging hid that it's a one-PM effect, not a firm-wide one`,
    trap: `Concluding from a significant whole-book coefficient that "the firm's process times the market well." Averaging three sleeves together can manufacture an aggregate signal that's entirely attributable to one PM's genuine skill, with the other two contributing nothing but noise that happened not to cancel it out.`,
    followUp: `What if two sleeves show modest, individually-insignificant positive coefficients that nonetheless add up to the fund-level significance, with no single sleeve dominating? That's a genuinely different and more reassuring finding than one sleeve driving everything -- broad, if individually weak, timing ability is more likely to persist through a single PM's departure than a result concentrated in one book.`,
  },
  {
    id: "qr-analytics-20261223-calendar-year-vs-trailing-twelve-month-return",
    module: "analytics",
    title: "A tearsheet's 'annual return' can mean calendar-year-to-date or trailing-twelve-months -- they're different numbers for the same strategy on any non-year-end report date",
    difficulty: "warmup",
    question: `Two tearsheets both report "2026 annual return: 14%" for the same strategy, both generated on the same day in late November. One computed it from January 1 through the latest available close; the other computed a trailing 12-month window ending on that same November date. Why don't these two numbers have to agree, and which one is "the" 2026 return?`,
    thinking: `Notice these are simply two different, equally well-defined windows that happen to share a casual label. Calendar-year-to-date covers January 1 of THIS year through today, so in late November it's missing the final five or six weeks of the year entirely. Trailing-twelve-months covers the last 365 days regardless of which calendar year they fall in, so it includes roughly the equivalent final weeks of the PRIOR year instead of this year's. Unless the strategy's return happened to be identical in those two non-overlapping tail windows -- the weeks being omitted from this year versus the weeks being swapped in from last year -- the two figures will differ, sometimes by a lot if either tail window had an unusual move. Neither one is wrong on its own; the problem is calling both of them simply "2026 annual return" with no qualifier, which invites a reader to compare two tearsheets built on different conventions as if they measured the exact same thing.`,
    answer: `Calendar-year-to-date and trailing-twelve-months are two different, non-identical windows: the first is January-through-today of the current year, the second swaps in the equivalent recent weeks of the PRIOR year instead of this year's. They only coincide exactly at year-end. Always label which convention a reported "annual return" uses, and never compare two tearsheets' annual figures without first checking they used the same one.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2025-01-01", "2026-11-28", freq="B")
daily_returns = pd.Series(rng.normal(0.0004, 0.01, len(dates)), index=dates)
nav = (1 + daily_returns).cumprod()

as_of = pd.Timestamp("2026-11-28")

# calendar-year-to-date: Jan 1 of THIS year through today
ytd_start = nav.loc["2026-01-01":as_of].iloc[0]
ytd_return = nav.loc[as_of] / ytd_start - 1
print(round(ytd_return, 4))

# trailing twelve months: the last 365 days, spanning into last year
ttm_start_date = as_of - pd.Timedelta(days=365)
ttm_start = nav.loc[ttm_start_date:as_of].iloc[0]
ttm_return = nav.loc[as_of] / ttm_start - 1
print(round(ttm_return, 4))

# the two numbers differ because they cover non-identical windows --
# ytd is missing Dec 2026, ttm is missing Dec 2025's return instead`,
    trap: `Assuming "annual return" on a tearsheet is self-explanatory without checking the window convention. Comparing a calendar-YTD figure from one fund against a trailing-twelve-month figure from another silently compares two different measurement periods as if they were the same statistic.`,
    followUp: `Does this same ambiguity apply to a reported "quarterly return"? Yes, identically -- calendar-quarter-to-date and trailing-three-months diverge the same way any time you're inside a period rather than exactly at its boundary, and the fix is the same: always state which convention, never assume the reader shares your default.`,
  },
  {
    id: "qr-analytics-20261224-net-of-everything-fee-layering",
    module: "analytics",
    title: "A Sharpe net of financing but gross of management fee overstates what an allocator actually nets",
    difficulty: "core",
    question: `Your tearsheet reports a strategy's Sharpe ratio as "2.1, net of financing costs." An allocator evaluating the fund asks for the Sharpe "net of everything" before committing capital. Why isn't "net of financing costs" already the number they need, and what else has to come out?`,
    thinking: `Treat fee layering as a list of deductions, each of which lives at a different point in the chain from gross trading P&L to what actually lands in an investor's account, and "net of financing" only removes ONE of them -- the cost of borrowing or leverage used to run the strategy itself. On top of that sits the fund's own fee structure: a management fee (a flat percentage of AUM, charged regardless of performance) and typically an incentive/performance fee (a cut of profits, often with a high-water mark gating when it's even charged). Each of those fees changes BOTH the mean and the variance of what the investor actually experiences, and crucially they interact with each other and with financing in a non-additive way -- a performance fee, for instance, asymmetrically shaves gains but doesn't refund losses, which changes the shape of the realized return distribution, not just its average, so you can't get the fully-net number by just subtracting a few more percentage points off the reported Sharpe.`,
    answer: `"Net of financing" only removes the cost of leverage used to run the strategy -- it says nothing about the fund's own management fee (a flat AUM-based charge) or incentive fee (a cut of profits, often gated by a high-water mark). Both of those still need to come out before you get what an investor actually nets, and because a performance fee asymmetrically shaves gains without refunding losses, it changes the shape of the return distribution, not just its mean -- so the fully net Sharpe has to be recomputed from the actual realized-to-investor return series, not estimated by subtracting a few more points off the gross number.`,
    python: `import numpy as np

rng = np.random.default_rng(3)
gross_monthly = rng.normal(0.012, 0.03, size=60)  # already net of financing

mgmt_fee_annual = 0.02
incentive_fee_pct = 0.20

def apply_fees(monthly_returns: np.ndarray, mgmt_annual: float, incentive_pct: float) -> np.ndarray:
    mgmt_monthly = mgmt_annual / 12
    nav = 1.0
    high_water_mark = 1.0
    net_returns = np.empty_like(monthly_returns)

    for i, r in enumerate(monthly_returns):
        nav_before_fees = nav * (1 + r) * (1 - mgmt_monthly)  # flat fee, regardless of P&L
        # incentive fee only on profit ABOVE the prior high-water mark
        if nav_before_fees > high_water_mark:
            profit_above_hwm = nav_before_fees - high_water_mark
            incentive_charge = profit_above_hwm * incentive_pct
            nav_after = nav_before_fees - incentive_charge
            high_water_mark = nav_after
        else:
            nav_after = nav_before_fees
        net_returns[i] = nav_after / nav - 1
        nav = nav_after
    return net_returns

net_to_investor = apply_fees(gross_monthly, mgmt_fee_annual, incentive_fee_pct)

sharpe_gross = gross_monthly.mean() / gross_monthly.std() * np.sqrt(12)
sharpe_net = net_to_investor.mean() / net_to_investor.std() * np.sqrt(12)
print("net-of-financing Sharpe: ", round(sharpe_gross, 2))
print("net-of-everything Sharpe:", round(sharpe_net, 2))`,
    trap: `Estimating the "fully net" Sharpe by subtracting the management and incentive fee percentages off the gross Sharpe as if fees were a simple flat haircut. A high-water-mark-gated incentive fee is path-dependent and asymmetric -- it doesn't apply in loss months and claws nothing back for past losses -- so it reshapes the whole return distribution, and the only correct way to get the net Sharpe is simulating or computing the actual net return series month by month, not adjusting the headline number algebraically.`,
    followUp: `How does a hurdle rate (the fund only takes an incentive fee on returns above some threshold, like T-bill yield) change this further? It adds another path-dependent branch to the fee logic -- the incentive fee now only bites on profit above BOTH the high-water mark AND the hurdle, whichever is more binding in a given period -- so the net return series has to track three running state variables (NAV, high-water mark, and the hurdle's own compounding) instead of two.`,
  },
  {
    id: "qr-analytics-20261225-max-drawdown-definition",
    module: "analytics",
    title: "What max drawdown actually measures, and why two strategies with identical Sharpe ratios can have very different max drawdowns",
    difficulty: "warmup",
    question: `You're comparing two strategies with nearly identical Sharpe ratios. One has a max drawdown of 8%, the other 35%. Your Sharpe ratio says they're equally good risk-adjusted performers. What is max drawdown capturing that Sharpe doesn't, and why would an allocator care?`,
    thinking: `Pin down the actual definition first: max drawdown is the largest peak-to-trough decline in cumulative P&L over the whole track record -- take the running maximum of the equity curve, subtract the current value, and report the worst (largest) of those gaps anywhere in history. Sharpe is built from the mean and standard deviation of PERIOD returns, treating every period independently of when it happened relative to others -- it has no notion of a long losing STREAK versus the same total loss spread out as isolated bad days. Two return series can have identical means and standard deviations while one clusters its losses into one brutal consecutive stretch (deep drawdown) and the other scatters them randomly (shallow drawdown), because autocorrelation and the ORDER of returns matters for drawdown but is invisible to a volatility-based statistic. An allocator cares because a deep drawdown is a survival risk, not just a volatility statistic: it's the scenario where investors redeem, a risk desk cuts your capital, or you simply run out of psychological or actual capital to keep running the strategy, regardless of what the long-run Sharpe says it would have recovered to.`,
    answer: `Max drawdown is the largest peak-to-trough decline in cumulative P&L across the whole history -- it's about the worst continuous losing stretch, not the average variability of returns. Sharpe is built from the mean and standard deviation of period returns and is blind to the ORDER those returns arrive in, so two strategies with identical means and volatilities can have very different drawdowns depending on whether losses cluster together or scatter randomly. Allocators care because a deep drawdown is a survival risk -- redemptions, capital cuts, or a mandate to shut the strategy down -- that a volatility-based statistic alone never captures.`,
    python: `import numpy as np

rng = np.random.default_rng(1)

# same mean and std, but construct one series where losses cluster
# into a single long losing streak, and one where returns are i.i.d.
clustered = np.concatenate([
    rng.normal(0.002, 0.005, 150),
    rng.normal(-0.01, 0.005, 40),      # a long, concentrated losing stretch
    rng.normal(0.002, 0.005, 150),
])
scattered = rng.normal(clustered.mean(), clustered.std(), len(clustered))

def max_drawdown(returns: np.ndarray) -> float:
    equity = (1 + returns).cumprod()
    running_peak = np.maximum.accumulate(equity)
    drawdown = equity / running_peak - 1   # negative number, 0 at new highs
    return drawdown.min()

# nearly identical mean/std (and therefore Sharpe) by construction,
# but very different worst peak-to-trough decline
print(clustered.mean(), clustered.std(), max_drawdown(clustered))
print(scattered.mean(), scattered.std(), max_drawdown(scattered))`,
    trap: `Assuming Sharpe ratio alone screens out dangerous strategies. A strategy can post a great Sharpe while having a drawdown profile that would have gotten it shut down by any real risk desk long before the long-run average return had a chance to show up.`,
  },
  {
    id: "qr-analytics-20261226-correlated-factors-univariate-vs-multivariate-attribution",
    module: "analytics",
    title: "Attributing a fund's returns to value and quality factors using two separate univariate regressions double-counts their shared exposure -- a multivariate regression is needed once the factors are themselves correlated",
    difficulty: "hard",
    question: `You want to attribute a fund's monthly returns to a value factor and a quality factor. You run two separate univariate regressions -- fund return on value alone, then fund return on quality alone -- and get betas of 0.5 and 0.4 respectively, with each regression's own R-squared reasonably high. Summing the two R-squareds to claim "these two factors explain most of the fund's return" overstates things. Why, and what should you do instead?`,
    thinking: `The univariate betas each answer "how does fund return move with THIS factor, ignoring everything else" -- and if value and quality happen to be correlated with each other, which in practice they usually are to some degree since both tend to load on similar macro and sector exposures, part of what the value regression calls "value exposure" is really exposure to the SHARED component between the two, and the quality regression's R-squared is picking up that same shared component a second time from the other side. Summing R-squareds from separate univariate regressions therefore double-counts whatever variance the two factors jointly explain, and the overstatement worsens as the factor correlation rises -- in the limit of two perfectly correlated "factors" you'd nonsensically conclude you'd explained twice the actual explainable variance. The fix is one multivariate regression, fund return on both value and quality simultaneously, whose coefficients are now PARTIAL betas: each measures the fund's exposure to that factor controlling for the other, the only way to answer how much of the fund's return is attributable to value specifically, net of its overlap with quality. The multivariate R-squared, not the sum of two univariate ones, is the honest number for how much of the fund's variance both factors jointly explain.`,
    answer: `Univariate betas and R-squareds each ignore the other factor entirely, so if value and quality are themselves correlated, both separate regressions partly capture the SAME shared component -- summing their R-squareds double-counts that overlap and overstates total explanatory power, worse as the factor correlation rises. The fix is a single multivariate regression of fund return on both factors together: the resulting partial betas measure each factor's exposure net of the other, and the multivariate R-squared, not the sum of two univariate ones, is the honest measure of how much of the fund's variance the factors jointly explain.`,
    python: `import numpy as np
import statsmodels.api as sm

rng = np.random.default_rng(0)
n = 240  # 20 years of monthly data

# value and quality are correlated with each other (both ~0.6 loaded
# on a shared latent factor), which is what creates the double-count
shared = rng.normal(0, 1, n)
value = 0.6 * shared + rng.normal(0, 0.8, n)
quality = 0.6 * shared + rng.normal(0, 0.8, n)
fund_return = 0.5 * value + 0.4 * quality + rng.normal(0, 1, n)

# two separate univariate regressions -- each R-squared partly reflects
# the SAME shared component the other factor is also capturing
r2_value_only = sm.OLS(fund_return, sm.add_constant(value)).fit().rsquared
r2_quality_only = sm.OLS(fund_return, sm.add_constant(quality)).fit().rsquared
print("sum of univariate R2:", round(r2_value_only + r2_quality_only, 3))

# the correct multivariate regression: partial betas net of each other,
# and ONE honest R-squared for how much both factors jointly explain
X = sm.add_constant(np.column_stack([value, quality]))
multi = sm.OLS(fund_return, X).fit()
print("multivariate R2:       ", round(multi.rsquared, 3))
print("partial betas (value, quality):", multi.params[1:].round(3))
# the multivariate R2 comes in well below the naive univariate sum`,
    trap: `Thinking this is only a reporting cosmetics issue. It changes a real decision: a PM deciding whether to add a quality overlay to an existing value-tilted book needs quality's INCREMENTAL explanatory power net of the overlap already captured by value, which only the multivariate partial beta gives -- the univariate quality beta alone overstates how much new diversification or explanatory power the quality sleeve would actually add.`,
  },
];
