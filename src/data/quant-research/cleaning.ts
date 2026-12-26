import type { QRQuestion } from "./index";

// ============================================================
// Module 3 -- Cleaning & Corporate Actions
// split/dividend adjustment, total-return series, outlier
// detection (MAD vs stdev, winsorize vs clip vs drop), stale
// prices, survivorship bias, missing-data policy, bad ticks.
// 13 questions: 3 warmup, 7 core, 3 hard.
// ============================================================

export const cleaningQuestions: QRQuestion[] = [
  {
    id: "qr-cleaning-20260922-negative-prices",
    module: "cleaning",
    title: "Negative prices are not always errors",
    difficulty: "warmup",
    question: `Your cleaning pipeline has a rule: any price less than or equal to zero is a data error, drop the row. On April 20, 2020, the front-month WTI crude oil futures contract settled at about minus 37 dollars a barrel. Was your rule right to drop it?`,
    thinking: `Ask what a price of zero or less would actually mean before assuming it is impossible. For an equity, a negative price genuinely cannot exist -- limited liability means a share is worth zero at worst, so a negative equity print really is always an error. But a futures contract obligates PHYSICAL delivery, and on that specific day, holders of the expiring May WTI contract had nowhere to store the oil they would be forced to take -- storage at the Cushing, Oklahoma delivery point was essentially full -- so some were willing to PAY someone else to take the contract off their hands rather than accept delivery they could not use. That is a real, economically meaningful price, not a fat-fingered tick. A blanket "price <= 0 is an error" rule, written with equities in mind, silently deletes the single most information-dense day in that contract's history. The general lesson: an outlier filter's validity depends on what is actually possible for that INSTRUMENT, not on a rule copied from a different asset class.`,
    answer: `No -- the negative WTI print was a real, economically meaningful price, not an error. Physical-delivery futures can trade negative when storage is full and holders would rather pay to avoid taking delivery than hold the contract to expiry; equities cannot go negative because of limited liability, but that is a fact about equities, not about prices in general. A cleaning rule that assumes "price must be positive" for every instrument type will silently delete the most informative day in a commodity contract's history. Validate outlier filters against what is physically possible for the specific instrument, not a rule inherited from a different asset class.`,
    python: `import pandas as pd

# a naive, asset-class-blind cleaning rule
def drop_nonpositive(px: pd.Series) -> pd.Series:
    return px[px > 0]      # WRONG for physical-delivery futures near expiry

wti_may2020 = pd.Series(
    [17.85, 11.57, -37.63, 10.01],
    index=pd.to_datetime(["2020-04-17", "2020-04-18", "2020-04-20", "2020-04-21"]),
)

cleaned_bad = drop_nonpositive(wti_may2020)
# the -37.63 print -- the whole story of that contract -- is just GONE,
# and nothing about this call warns you that you deleted real data

# instrument-aware rule: only equities and similar limited-liability
# instruments get a hard floor at zero; physical-delivery futures near
# expiry are allowed to go negative and get flagged for review instead
def clean_by_instrument(px: pd.Series, instrument_type: str) -> pd.Series:
    if instrument_type == "equity":
        return px[px > 0]
    return px   # futures, swaps: leave negative prints in, investigate separately

cleaned_ok = clean_by_instrument(wti_may2020, "futures")
assert len(cleaned_ok) == len(wti_may2020)   # nothing silently deleted`,
    trap: `Writing the cleaning rule once for the equity pipeline and reusing it unchanged across every asset class the desk later adds. The rule was never wrong for equities -- it was scoped too narrowly and then applied far outside that scope, which is a design failure in the pipeline, not a one-off bug in the data.`,
    followUp: `A swap's mark-to-market value can also go negative as a completely ordinary, expected state (it is simply out of the money to one counterparty). What does that tell you about writing a single universal "valid price range" table versus one keyed by instrument type?`,
  },
  {
    id: "qr-cleaning-01-split-minus-fifty",
    module: "cleaning",
    title: "The -50% that never happened",
    difficulty: "warmup",
    question: `Your raw price file shows a stock closing at 500 on Tuesday and 250 on Wednesday, and your return series prints -50% -- but the news shows nothing happened to the company. What is going on, and what is the fix?`,
    thinking: `Before assuming a data error, ask what corporate event halves a price overnight while leaving shareholders indifferent: a 2-for-1 stock split. Every holder now owns twice the shares at half the price -- economic value unchanged, so the true return is roughly zero, but raw prices mechanically drop 50%. First lesson of price data: raw prices measure the price of one share, and what one share represents changes over time. If you compute returns from raw prices, every split in your universe injects a huge fake negative return (and reverse splits inject fake positive ones) -- large enough to dominate any statistic they touch. The fix is adjustment: scale prices before the split's ex-date so the series is continuous, using the split ratio as an adjustment factor. Then generalize your suspicion: dividends cause the same problem in miniature -- the price drops by roughly the dividend on the ex-date, which is not a loss to the holder either.`,
    answer: `That is almost certainly a 2-for-1 stock split: shareholders got twice the shares at half the price, so economic return was about zero, but raw prices halved. Returns must be computed from split-adjusted prices -- multiply all prices before the ex-date by the split factor (0.5 here) so the series is continuous. The same logic extends to dividends, where the ex-date price drop is not a holder loss either; ignoring adjustments injects fake returns exactly as large as the corporate action.`,
    python: `import pandas as pd

# raw closes around a 2-for-1 split on 2024-06-12
px = pd.Series(
    [498.0, 500.0, 250.0, 252.0],
    index=pd.to_datetime(["2024-06-10", "2024-06-11",
                          "2024-06-12", "2024-06-13"]),
)

raw_ret = px.pct_change()
# 2024-06-12 shows -0.50 -- a phantom crash; the holder lost nothing

# adjustment factor: 0.5 applies to all dates BEFORE the ex-date,
# so history is scaled onto the post-split share basis
factor = pd.Series(1.0, index=px.index)
factor.loc[: "2024-06-11"] = 0.5          # everything strictly pre-ex-date

adj = px * factor                          # 249.0, 250.0, 250.0, 252.0
adj_ret = adj.pct_change()
# 2024-06-12 now shows 0.0% -- the economics, not the share-count artifact`,
    trap: `"Cleaning" the -50% as an outlier and deleting the row. The move is real data about a real event -- the error is in the units, not the observation. Dropping it desynchronizes the series and leaves every earlier price on the wrong share basis anyway.`,
    followUp: `Why scale the prices before the ex-date rather than after -- what property of today's price do you want to preserve, and what does that choice do to historical price levels?`,
  },
  {
    id: "qr-cleaning-02-survivorship-bias",
    module: "cleaning",
    title: "Survivorship bias",
    difficulty: "warmup",
    question: `A backtest buys the cheapest decile of today's S&P 500 constituents, rebalanced monthly since 2005, and shows a spectacular Sharpe. Before reading a line of code, why are you skeptical?`,
    thinking: `Interrogate the universe definition first, because it quietly conditions on the future: "today's constituents" are the firms that survived and thrived through the whole sample. Every company that went bankrupt, was delisted, or decayed out of the index is excluded from history -- and a cheap-stock strategy is precisely the one that loads up on distressed names, the population where the casualties lived. So the backtest buys 2008's cheap financials but only the ones we now know made it; Lehman never enters the sample. The bias is not a small correction: for value-type strategies on equities it can fabricate several percent a year. Frame it probabilistically: you are estimating expected returns conditional on survival, then deploying capital unconditionally. The fix is a point-in-time universe -- the index membership as it stood on each historical rebalance date -- plus delisted securities kept in the dataset with their delisting returns, so failures cost the backtest what they cost real investors.`,
    answer: `The universe is defined by hindsight: today's members are, by construction, the survivors. Firms that went bankrupt or were delisted -- the very names a cheapest-decile strategy would have bought -- are missing from history, so losses that real capital would have taken never hit the backtest. This survivorship bias alone can add several percent a year to value strategies. I would require a point-in-time membership file and delisting returns included; until then the Sharpe is an artifact, not an anomaly.`,
    trap: `Believing that a "large, liquid" universe is immune. Even blue chips die -- Lehman, Enron, Worldcom were all index members -- and screening on today's tradability (current listing, current market cap) sneaks the same conditioning-on-survival in through the side door.`,
    followUp: `You obtain point-in-time membership but your price vendor has no data after each delisting announcement. What return do you assign to a position that gets delisted, and what does research say about assuming zero?`,
  },
  {
    id: "qr-cleaning-03-winsorize-clip-drop",
    module: "cleaning",
    title: "Winsorize, clip, or drop",
    difficulty: "warmup",
    question: `Your cross-sectional signal -- say earnings yield across 2,000 stocks -- has a handful of extreme values each day that dominate any regression you run. Compare winsorizing, clipping, and dropping. Which default do you pick and why?`,
    thinking: `First be precise, because people blur these. Winsorizing sets values beyond a chosen percentile equal to that percentile -- the 1st/99th, say -- so extremes are pulled to the boundary but the observations survive. Clipping caps values at fixed absolute thresholds; mechanically identical, but the fence is a constant you chose rather than a data-driven quantile. Dropping deletes the rows entirely. Now reason about what each does to information. Extreme earnings yields are often real (distressed firms with collapsed prices) -- the direction is informative even when the magnitude is unstable, so you want to keep the observation while limiting its leverage on your fit. Winsorizing does exactly that. Dropping discards the direction too and shrinks your cross-section, and worse, it changes which stocks are in the portfolio -- a selection effect. Fixed clips ignore that dispersion varies through time: a fence that binds nothing in 2017 truncates half the book in March 2020. Default: winsorize cross-sectionally per date at symmetric percentiles.`,
    answer: `Winsorizing pulls values beyond a percentile in to that percentile; clipping caps at fixed absolute levels; dropping removes the observations. Default: winsorize per date at something like the 1st and 99th percentiles -- extremes usually carry real directional information with unreliable magnitude, so you keep the stock but bound its leverage on the fit. Dropping loses information and induces selection effects; fixed clips ignore time-varying dispersion. Whatever you choose: same rule every day, decided before you see results.`,
    python: `import pandas as pd

# sig: wide DataFrame, rows = dates, columns = stocks (earnings yield)

# winsorize CROSS-SECTIONALLY: fences computed per DATE, not per stock,
# so each day's extreme names get pulled to that day's percentile
lo = sig.quantile(0.01, axis=1)          # per-date 1st percentile
hi = sig.quantile(0.99, axis=1)          # per-date 99th percentile
wins = sig.clip(lower=lo, upper=hi, axis=0)   # broadcast fences across rows

# fixed clipping for comparison: one fence for all of history
clipped = sig.clip(lower=-0.5, upper=0.5)
# binds never in quiet years, savagely in crises -- rarely what you want

# dropping, shown to make its cost visible
dropped = sig.where((sig.ge(lo, axis=0)) & (sig.le(hi, axis=0)))
n_lost = dropped.isna().sum(axis=1) - sig.isna().sum(axis=1)
# ~40 names deleted per day on a 2,000-stock universe -- and the
# deleted names are systematically the distressed ones (selection bias)`,
    trap: `Winsorizing over the whole panel at once -- pooled percentiles across all dates -- instead of within each date. Pooled fences bind almost exclusively in high-dispersion periods, so your "symmetric 1%" treatment actually rewrites entire crisis cross-sections while leaving calm years untouched.`,
    followUp: `Your signal goes into a rank-based portfolio construction anyway. Does winsorizing still change anything, and what does that tell you about where outlier treatment actually matters?`,
  },
  {
    id: "qr-cleaning-04-back-adjustment",
    module: "cleaning",
    title: "Back-adjusting a price series",
    difficulty: "core",
    question: `You have raw daily closes and a table of corporate-action adjustment factors, one per ex-date (0.5 for a 2:1 split, 0.98 for a 2% dividend, etc). Build the back-adjusted price series and explain the mechanics.`,
    thinking: `Fix the convention first: back-adjustment keeps today's price equal to the actual market quote and rescales history, so the series is continuous and current levels are real. That means each historical price must be multiplied by the product of all adjustment factors for ex-dates strictly after that price's date -- events between then and now. Two implementation subtleties decide correctness. Strictly after: the ex-date's own price is already on the new basis (the market gapped that morning), so the ex-date's factor applies only to earlier dates -- an off-by-one here shifts every return around every event. And the multiplicativity: factors compound, so a stock with a split and three dividends needs the running product, computed efficiently as a reversed cumulative product rather than a per-date loop. Sanity checks after building: adjusted return on each ex-date should equal the raw price move net of the action, and the latest adjusted price must equal the latest raw close exactly.`,
    answer: `Back-adjustment leaves the newest price untouched and multiplies each earlier price by the cumulative product of all factors with ex-dates after it. Implementation: align factors onto the price index with 1.0 as default, take a reversed cumulative product, shift by one so each date only absorbs strictly-later events, and multiply. Verify that the last adjusted price equals the last raw price and that ex-date returns become economically sensible. The off-by-one on the ex-date is where implementations usually break.`,
    python: `import pandas as pd

# px: raw close Series, dt index. events: factor per ex-date (e.g. 0.5, 0.98)
f = pd.Series(1.0, index=px.index)     # default: no event, factor 1
f.update(events)                       # place real factors on their ex-dates

# cumulative product of all factors from each date to the END of history
rev_cum = f.iloc[::-1].cumprod().iloc[::-1]
# rev_cum[t] = product of factors on all dates >= t

# each price should absorb only events strictly AFTER its date:
# the ex-date bar already trades on the new basis (market gapped at the open)
adj_mult = rev_cum.shift(-1).fillna(1.0)   # product over dates > t

adj = px * adj_mult

# --- invariants that catch the classic bugs ---
# 1) the present is untouched: latest adjusted == latest raw
assert adj.iloc[-1] == px.iloc[-1]
# 2) no phantom move on ex-dates: adjusted return there should be ordinary
ex_dates = events.index
check = adj.pct_change().loc[ex_dates]     # eyeball: no -50% style spikes`,
    trap: `Applying the ex-date's factor to the ex-date itself (shift omitted). Every price from the ex-date onward gets double-scaled relative to the day before, so each corporate action leaves a residual phantom return -- small for dividends, glaring for splits, and it corrupts exactly the event days people later study.`,
    followUp: `Yesterday's adjusted history changes every time a new dividend goes ex -- the whole past gets rescaled. What does that imply for cached features, stored backtest results, and anything keyed on adjusted price levels?`,
  },
  {
    id: "qr-cleaning-05-total-return",
    module: "cleaning",
    title: "Total-return series",
    difficulty: "core",
    question: `Your split-adjusted prices still ignore dividends, and a colleague's "performance" of a utilities portfolio looks weirdly poor over 20 years. Build a total-return series and explain what it fixes.`,
    thinking: `Separate the two things a shareholder earns: price appreciation and cash distributions. A split-adjusted price series captures only the first. On every ex-dividend date the price drops by roughly the dividend -- money that landed in the holder's pocket but looks like a loss in price-only returns. For high-yield sectors like utilities, that error compounds brutally: 4% a year of "missing" return over 20 years is more than a doubling of terminal wealth. The construction: the day's total return is price change plus dividend per share, both relative to the prior close -- then compound those daily total returns into an index that represents wealth with dividends reinvested. Ask the follow-on questions a practitioner must: reinvested at what price (convention: that day's close), are dividends timestamped by ex-date (the date the price drops -- the only date that makes returns line up), and is withholding tax relevant for the use case?`,
    answer: `Price returns miss dividends: every ex-date the price drops by the dividend, which is a transfer to the holder, not a loss. Total return for a day is (price change plus dividend per share) divided by the prior close; compounding those gives a total-return index -- wealth with dividends reinvested. For a utilities book yielding around 4%, price-only performance understates truth by roughly that much per year, compounded. Key detail: dividends must be aligned on ex-dates, since that is when the price adjusts.`,
    python: `import pandas as pd

# px: split-adjusted close. div: dividend per share, indexed by EX-DATE
# (ex-date alignment is what makes the drop and the cash cancel correctly)
d = div.reindex(px.index).fillna(0.0)      # zero on non-dividend days

# daily total return: capital move plus the cash that left the price
tr = (px + d) / px.shift(1) - 1

# compare with price-only return to see what was being lost
pr = px.pct_change()
gap = tr.sub(pr)          # nonzero exactly on ex-dates, roughly div yield

# total-return index: growth of 1 unit with dividends reinvested at close
tri = (1 + tr.fillna(0.0)).cumprod()

# 20-year illustration of why this matters for utilities:
# 4%/yr yield missed -> (1.04 ** 20) ~ 2.19x understatement of wealth
ann_gap = (1 + tr).prod() ** (252 / len(tr)) - (1 + pr).prod() ** (252 / len(pr))`,
    trap: `Aligning dividends on the payment date instead of the ex-date. The price drops on the ex-date; the cash arrives weeks later. Pay-date alignment leaves a fake loss on the ex-date and a fake windfall on the pay date -- daily statistics get two artifacts instead of none.`,
    followUp: `Vendors often ship an "adjusted close" that folds dividends into the price via ratio adjustment. When is using that equivalent to a true total-return index, and what does it silently assume about reinvestment?`,
  },
  {
    id: "qr-cleaning-06-mad-vs-stdev",
    module: "cleaning",
    title: "MAD vs standard deviation",
    difficulty: "core",
    question: `You flag outliers as observations more than 4 standard deviations from the mean. On the worst data days -- fat-finger prints, flash events -- the filter catches almost nothing. Why does it fail exactly when needed, and what is the robust alternative?`,
    thinking: `Spot the circularity: the standard deviation is computed from the same sample that contains the outliers, and the outliers dominate it -- variance is a mean of squared deviations, so one print 100x too large inflates the estimate quadratically. The filter's own yardstick stretches whenever a big outlier appears, which is why it fails precisely on the bad days: a monstrous error widens the fence enough to walk through it, and can even make legitimate points look extreme (masking and swamping). The cure is estimators whose value is insensitive to a fraction of arbitrarily bad data -- high breakdown point. The median tolerates up to half the data being garbage; the median absolute deviation (MAD) -- the median of absolute distances from the median -- is its scale counterpart. Multiply MAD by 1.4826 to make it comparable to a standard deviation under normality, then flag on robust z-scores. Same threshold, but the yardstick no longer bends.`,
    answer: `The stdev is estimated from the contaminated sample itself, and squaring makes it explode with the very outliers you want to catch -- the fence widens exactly when the bad prints arrive, so they pass. Robust alternative: center on the median and scale by MAD, the median absolute deviation from the median, times 1.4826 to match stdev under normality. Both have 50% breakdown points -- outliers barely move them -- so a robust z-score threshold keeps its meaning on the worst days.`,
    python: `import pandas as pd
import numpy as np

r = px.pct_change().dropna()

# --- classical z-score: the yardstick is contaminated ---
z = (r - r.mean()) / r.std()
# one 1000% fat-finger return inflates r.std() so much that the
# offending point can sit at "only" 3-4 z -- under a 4z fence

# --- robust z-score: median center, MAD scale ---
med = r.median()
mad = (r - med).abs().median()          # median distance from the median
scale = 1.4826 * mad                    # 1.4826: MAD -> stdev units if normal
rz = (r - med) / scale

flag = rz.abs() > 5                     # threshold keeps meaning under stress

# side-by-side on a poisoned sample shows the failure concretely
demo = pd.Series(np.r_[np.random.default_rng(0).normal(0, 0.01, 500), 10.0])
z_max = ((demo - demo.mean()) / demo.std()).iloc[-1]      # ~ 22, but fence moved
m = demo.median()
rz_max = ((demo - m) / (1.4826 * (demo - m).abs().median())).iloc[-1]
# robust z is in the hundreds -- unmissable`,
    trap: `Iterating the classical filter -- remove 4-sigma points, recompute, repeat -- as a fix. It can work but converges unpredictably and order-dependently on multi-outlier days (masking), while MAD gets it right in one pass. If you find yourself looping a z-score filter, you wanted a robust estimator.`,
    followUp: `Your asset's returns are genuinely fat-tailed -- a t-distribution with few degrees of freedom. Now a 5-robust-z day may be real. How do you separate distributional tail events from data errors, mechanically?`,
  },
  {
    id: "qr-cleaning-07-stale-price-detection",
    module: "cleaning",
    title: "Detecting stale prices",
    difficulty: "core",
    question: `Some series in your vendor's small-cap file show the identical close for days or weeks. How do you detect staleness systematically, and why is it more dangerous than missing data?`,
    thinking: `Define the enemy: a stale price is a value that stopped updating while pretending to be fresh -- a frozen feed, an untraded illiquid name carrying yesterday's close forward, or an upstream ffill someone applied before you. It is worse than a NaN because a NaN announces itself, while a stale price fabricates plausible data: zero returns that deflate volatility, damp correlations, and make an illiquid name look like the safest asset in the book. Detection is run-length analysis: find maximal runs of exactly repeated closes and flag runs exceeding a threshold. Choose the threshold with base rates in mind -- for a liquid stock, even two identical consecutive closes to the penny is uncommon; five in a row is essentially impossible organically, while thinly traded small caps repeat legitimately. So condition the threshold on liquidity, and cross-check with volume: repeated price with nonzero volume can be genuine; repeated price with zero volume is a non-observation wearing makeup. Policy: mask stale runs to NaN, then apply your missing-data rules.`,
    answer: `Compute run lengths of exactly repeated closes and flag runs beyond a liquidity-dependent threshold -- a liquid name repeating five closes to the penny is effectively impossible organically, while small caps repeat legitimately, so cross-check volume: repeats on zero volume are non-observations in disguise. Staleness is worse than missingness because it fabricates zero returns that shrink volatility and correlations instead of honestly reporting absence. Policy: convert detected stale runs to NaN and handle them under the missing-data rules.`,
    python: `import pandas as pd

# run-length encoding of repeated closes, fully vectorized:
# a new run starts wherever the close CHANGES vs the prior day
new_run = px.ne(px.shift())
run_id = new_run.cumsum()                    # same id = same repeated value
run_len = px.groupby(run_id).transform("size")

# liquidity-aware threshold: tight for liquid names, loose for small caps
liquid = volume.rolling(60).median() > 100_000
limit = liquid.map({True: 3, False: 10})

stale = run_len > limit

# volume cross-check: repeated price + zero volume = no real observation
stale_hard = stale & volume.eq(0)

# policy: stale prints become explicit missing data, not silent zeros
px_clean = px.mask(stale_hard)
r = px_clean.pct_change()      # no fabricated 0% returns from frozen prints

# monitoring: staleness share per name -- a rising share flags a dying feed
stale_share = stale_hard.groupby(px.index.year).mean()`,
    trap: `Screening for staleness with returns == 0 after the pipeline has already forward-filled -- at that point genuine holidays, legitimate flat days, and fills are indistinguishable. Staleness detection must run on the rawest prices available, before any fill touches them.`,
    followUp: `A stale-priced small cap shows annualized volatility of 8% while its peers show 45%. Your risk model loves it and sizes it up 5x. Walk me through the chain from the frozen feed to the oversized position.`,
  },
  {
    id: "qr-cleaning-08-ffill-right-vs-deadly",
    module: "cleaning",
    title: "When forward-fill is right vs deadly",
    difficulty: "core",
    question: `Give me the cases where forward-filling financial data is correct, the cases where it is catastrophic, and the underlying principle that separates them.`,
    thinking: `Look for the principle rather than a list: forward-fill is legitimate exactly when the quantity is a state -- something that persists until an event changes it -- and deadly when the quantity is a flow or an innovation, something that exists only in its own period. A stock's last traded price is a state: between trades, the best estimate of the price is the last print, so short-horizon ffill of prices is honest (with a limit, and not across delistings). Shares outstanding, index membership, latest reported book value: states -- ffill is not merely acceptable, it is the point-in-time-correct representation of what was known. Returns are the canonical flow: yesterday's +2% happened yesterday; filling it forward asserts the stock repeated the gain on a day nothing was observed -- fabricated P&L. Volume is a flow (fill with 0 if anything, meaning "no trades", and only if that is true). Signals built on differences inherit flow-ness. Corollary: fill inputs upstream (prices), then recompute flows -- never fill the flows.`,
    answer: `Correct: state variables that persist until an event changes them -- last price over short gaps with a limit, shares outstanding, index membership, latest reported fundamentals. Forward-filling states is exactly what point-in-time correctness means. Catastrophic: flows and innovations -- returns, volume, P&L -- where filling forward fabricates events that never occurred; a filled return is invented profit. Principle: ffill states, never flows; when a flow has gaps, fill the underlying state and recompute the flow from it.`,
    python: `import pandas as pd

# --- RIGHT: prices are states; bridge short gaps, cap the claim ---
px_f = px.reindex(master).ffill(limit=3)      # holidays, brief halts

# --- RIGHT: fundamentals are states between reports ---
# quarterly book value known from its release date onward:
bv_daily = book_value.reindex(master).ffill() # this IS point-in-time truth

# --- DEADLY: returns are flows ---
r = px.pct_change()
r_bad = r.reindex(master).ffill()
# every gap now repeats the last day's return as if it recurred:
# a +3% day before a 4-day halt becomes five +3% days -- invented P&L

# the correct route for gapped returns: fill the STATE, recompute the flow
r_ok = px.reindex(master).ffill(limit=3).pct_change()
# filled price days now yield 0% (price unchanged) -- economically honest
# for a held position, and NaN beyond the limit

# --- DEADLY in disguise: volume ---
vol_bad = volume.reindex(master).ffill()      # copies real trading volume
vol_ok = volume.reindex(master)               # leave NaN, or fillna(0) only
                                              # where "no session" is the truth`,
    trap: `Forward-filling a returns matrix directly because "that is what we do with prices". Prices and returns sit on opposite sides of the state/flow line: a filled price implies a zero return (defensible); a filled return implies the move happened twice (fabrication). Many real pipelines have shipped this bug.`,
    followUp: `Your fundamentals table is keyed by fiscal quarter-end, but the numbers only became public 45 days later. What does the ffill-from-quarter-end version leak, and what should the fill actually start from?`,
  },
  {
    id: "qr-cleaning-09-bad-tick-filter",
    module: "cleaning",
    title: "Filtering bad ticks",
    difficulty: "core",
    question: `In intraday trade data you occasionally see a print far off the market -- say 50% away for one observation -- after which prices continue as before. Design a bad-tick filter and tell me how you avoid deleting real jumps.`,
    thinking: `Characterize the signature before designing the filter: a bad tick is off-market and unconfirmed -- the price departs and immediately comes back, because the next trades ignore it. A real jump (news, halt reopen) departs and stays. That suggests the jump-and-revert test: flag prints whose return is extreme relative to local volatility and whose subsequent return roughly cancels it. Use robust local scale (a rolling median absolute deviation, not rolling stdev, or the outlier corrupts its own threshold), and make the fence adaptive -- 50 basis points is an outrage in a mega-cap and noise in a micro-cap. Validate against confirming evidence where available: size of the print, whether the trade carried an off-exchange or late condition code, and whether quotes moved with it. Then be honest about the irreducible tradeoff: any filter aggressive enough to catch every error will occasionally eat a genuine flash move -- so log everything removed, keep raw data immutable, and treat the filter as a view, not a correction of the source.`,
    answer: `Exploit the signature: bad ticks revert, real jumps persist. Flag a print when its return exceeds k times a rolling robust scale (MAD-based, so the tick cannot inflate its own threshold) and the next return cancels most of the move; corroborate with trade condition codes and whether quotes followed. Real news moves depart and stay, so they pass. Accept the residual tradeoff explicitly: keep raw data immutable, log every removal, and tune k on known error cases rather than to make charts pretty.`,
    python: `import pandas as pd

p = trades["price"]
r = p.pct_change()

# robust local scale: rolling MAD, so an error can't stretch its own fence
med = r.rolling(200).median()
mad = (r - med).abs().rolling(200).median()
scale = 1.4826 * mad

big = (r - med).abs() > 10 * scale        # candidate: way outside local noise

# reversion test: the NEXT return unwinds most of the move
# (r + r.shift(-1)) ~ 0 for an isolated bad print; stays large for real jumps
unwound = (r + r.shift(-1)).abs() < 0.25 * r.abs()

bad = big & unwound

# corroboration where the feed provides it: condition codes, size
# bad &= trades["cond"].isin(BAD_CONDITIONS) | (trades["size"] < 10)

# treat as a VIEW: raw stays raw, removals are logged, filter is versioned
clean = p.mask(bad)
removed = trades.loc[bad]                  # audit trail of what we suppressed
# a real flash move fails "unwound" and survives -- by design`,
    trap: `Fencing with rolling standard deviation instead of a robust scale. The bad tick lands, inflates the rolling stdev for the next N bars, and the filter goes blind right after each error -- letting the second bad print through and occasionally flagging the innocent recovery bar instead.`,
  },
  {
    id: "qr-cleaning-10-missing-return-policy",
    module: "cleaning",
    title: "NaN vs zero in a returns panel",
    difficulty: "core",
    question: `In your daily returns matrix, some cells are NaN -- names not yet listed, halted, or with feed gaps. A teammate proposes fillna(0) so "the math stops breaking". What does that decision actually do, and what is your policy?`,
    thinking: `Pin down the semantics: NaN says "no observation exists"; 0 says "we observed a flat day". fillna(0) converts ignorance into a specific factual claim, thousands of times. Trace the consequences through each consumer. Volatility: fake zeros shrink it, most severely for the gappiest (least liquid, most dangerous) names. Correlations: dragged toward zero, so diversification is overstated. Cross-sectional ranks: a zero return outranks half the universe on a down day -- unlisted stocks start winning momentum contests. Rolling means: silently averaged over fictional flat days. The alternative default -- leave NaN and let pandas' NaN-aware machinery skip them -- has its own subtlety: statistics get computed over different day counts per name (use min_periods to keep estimates honest), and corr goes pairwise-complete. But those are visible, manageable costs. Zeros are invisible ones. Policy: NaN in, NaN through, with explicit masks; convert to 0 only at the final P&L-aggregation step, where "no position, no return" is genuinely true.`,
    answer: `fillna(0) asserts a flat trading day where nothing was observed. That deflates volatility (worst for illiquid names), pulls correlations toward zero, and lets non-existent observations win cross-sectional ranks on down days. My policy: keep NaN through the research pipeline -- pandas statistics skip them, with min_periods guarding against thin windows -- and materialize zeros only where they are literally true, such as portfolio P&L when the position is zero. The distinction between "not observed" and "observed flat" must survive to the last step.`,
    python: `import pandas as pd

# r: dates x stocks daily returns with honest NaNs

# --- what fillna(0) does, made visible ---
r0 = r.fillna(0.0)
vol_true = r.std() * (252 ** 0.5)      # NaN-aware: real observations only
vol_fake = r0.std() * (252 ** 0.5)     # diluted by fictional flat days
# names with sparse history show the biggest (fake) vol reduction

# ranks: on a -1% market day, a fake 0 beats half the real universe
ranks_bad = r0.rank(axis=1, pct=True)
ranks_ok = r.rank(axis=1, pct=True)    # NaNs excluded from ranking entirely

# --- honest-NaN discipline for rolling stats ---
mom = r.rolling(21, min_periods=15).mean()
# min_periods: refuse an estimate from too few real observations,
# instead of quietly averaging whatever exists

# --- the one place zeros are TRUE: realized portfolio P&L ---
w = weights.shift(1)                   # yesterday's weights earn today
pnl = (w * r).sum(axis=1)              # sum skips NaN: no position, no P&L
# equivalently: unheld or unobserved names contribute exactly 0 here,
# because the CLAIM "this contributed nothing to the book" is true`,
    trap: `Doing r.corr() on the zero-filled panel and admiring how stable the correlation matrix became. The stability is the artifact: fake zeros are uncorrelated with everything, so every pairwise estimate shrinks toward zero in proportion to the fill rate -- the gappiest names look like the best diversifiers.`,
    followUp: `Two names, one with 10 years of history and one with 10 months, both show a rolling 1-year Sharpe. What does min_periods decide here, and what bias appears if you rank the two on that statistic anyway?`,
  },
  {
    id: "qr-cleaning-11-adjustment-method-choice",
    module: "cleaning",
    title: "Ratio vs subtraction adjustment",
    difficulty: "hard",
    question: `Dividends can be folded into history multiplicatively (scale prices before the ex-date by 1 minus dividend over price) or by subtraction (subtract future dividends from earlier prices). Contrast the two -- what does each preserve, and where does each break?`,
    thinking: `Ask what invariant each method preserves, because that decides its use case. Ratio (multiplicative) adjustment preserves percentage returns: after scaling, the ex-date's adjusted return equals the true holder return, and compounding adjusted prices reproduces total-return growth -- which is why research and backtesting live on ratio-adjusted or total-return series. Its cost: historical price levels lose meaning (a stock that paid dividends for 40 years shows absurdly low adjusted prices decades back), and per-share dollar arithmetic on history goes wrong. Subtraction adjustment preserves dollar differences -- point moves match actual per-share P&L, which is why futures back-adjustment traditionally subtracts roll gaps -- but it distorts percentage returns (same dollar drop on a lower adjusted base inflates the percentage) and, on long histories with heavy payers, adjusted prices can go negative, at which point returns become meaningless. So: ratio for anything statistical in return space; subtraction only where per-unit dollar P&L is the object, and even then watch the zero crossing.`,
    answer: `Ratio adjustment multiplies pre-ex-date history by (1 minus dividend/price), preserving percentage returns -- adjusted-price returns equal true holder returns, so it is the right basis for statistics and backtests; the cost is that deep-history price levels become fictitious. Subtraction preserves dollar-per-share differences -- natural for futures-style P&L -- but distorts percentage returns and can drive old prices negative on long dividend-heavy histories, destroying return math entirely. Choose by invariant: returns work means ratio; dollar-point work means subtraction, with the negativity hazard checked.`,
    python: `import pandas as pd

# px: raw closes. div: dividend per share on ex-dates (0 elsewhere)
d = div.reindex(px.index).fillna(0.0)

# --- ratio method: preserves RETURNS ---
# factor on each ex-date: fraction of prior close that survives the payout
fct = 1.0 - d / px.shift(1)
fct = fct.fillna(1.0)
rev = fct.iloc[::-1].cumprod().iloc[::-1]     # product of factors >= t
ratio_adj = px * rev.shift(-1).fillna(1.0)    # strictly-later events only

# invariant check: adjusted return on ex-date == holder's total return
lhs = ratio_adj.pct_change()
rhs = (px + d) / px.shift(1) - 1
# lhs and rhs agree on ex-dates (up to float noise)

# --- subtraction method: preserves DOLLAR moves ---
fut_div = d.iloc[::-1].cumsum().iloc[::-1]    # all dividends >= t
sub_adj = px - fut_div.shift(-1).fillna(0.0)  # subtract strictly-later cash

# invariant check: dollar difference preserved day to day
# (sub_adj.diff() == px.diff() away from ex-dates; on ex-dates the
#  dividend drop is removed from the diff -- pure price P&L remains)

# the hazard: heavy payers over decades
went_negative = (sub_adj <= 0).any()          # if True, return math is dead`,
    trap: `Computing percentage returns off a subtraction-adjusted series. Near the zero crossing the denominators shrink toward nothing, so ordinary dividend drops become triple-digit "returns" -- and every risk and performance number downstream is garbage while looking superficially plausible far from the crossing.`,
    followUp: `Continuous futures series face the same choice at every roll: back-adjust by ratio or by difference. Why does the convention differ from equities, and which is right for a vol-targeted strategy backtest?`,
  },
  {
    id: "qr-cleaning-12-outlier-or-real",
    module: "cleaning",
    title: "Outlier or real event?",
    difficulty: "hard",
    question: `Your robust filter flags a -40% daily return in a mid-cap. It might be a data error; it might be a real collapse -- a fraud revelation, a failed drug trial. You cannot eyeball 3,000 stocks. Design the decision process.`,
    thinking: `Frame it as classification with asymmetric costs, and use evidence beyond the price itself. A real -40% is corroborated by its context: massive volume, sustained follow-through (the price stays down), the same move in every other vendor's feed, and usually news. A data error is uncorroborated: normal volume, immediate reversion, absent from the second source. That yields an automated evidence checklist -- cross-vendor agreement, volume ratio versus trailing median, next-day reversion, corporate-action file check (the most common false alarm is an unadjusted split, which reverts never but shows a clean ratio like exactly -50%) -- and a scoring rule that auto-clears the two easy corners: confirmed-real (keep untouched) and confirmed-error (mask, report to vendor). Only the ambiguous middle goes to a human, which is now dozens of cases, not thousands. Then state the cost asymmetry that governs the thresholds: deleting real crashes truncates the loss tail exactly where risk models need it most -- so when in doubt, keep the observation and flag it, never silently delete.`,
    answer: `Automate an evidence score per flagged move: does a second vendor show it, is volume a large multiple of its trailing median, does the price follow through rather than revert next day, and does the corporate-action file explain it -- unadjusted splits are the classic false alarm, betrayed by clean ratios like exactly minus a half. Auto-keep confirmed-real, auto-mask confirmed-error, queue only the ambiguous residual for human review. Bias the thresholds toward keeping: deleting genuine crashes trims exactly the tail your risk estimates exist to capture.`,
    trap: `A cleaning pass that "successfully removes all extreme returns" -- if the pipeline output has no -40% days over decades of equities, the filter has been deleting history's real disasters, and every downstream tail-risk number (VaR, stress loss, drawdown) is fiction. The absence of outliers is itself a red flag.`,
    followUp: `Which direction of misclassification hurts a risk model more, and which hurts an alpha signal more? Would you run the same filter thresholds for both consumers of the data?`,
  },
  {
    id: "qr-cleaning-13-delisting-returns",
    module: "cleaning",
    title: "Delisting returns",
    difficulty: "hard",
    question: `Your point-in-time universe includes stocks that later delist, but the price feed just stops on the last trading day. Your backtest currently drops the position at its final price as if you sold there. What is wrong with that, and what should you do?`,
    thinking: `Ask what really happened to a holder after the final print, because your backtest's assumption -- clean exit at the last quote -- is often the one outcome that was impossible. Delistings split by cause. Mergers and acquisitions: the holder received cash or acquirer shares, typically near or above the last price -- benign, terms knowable. Involuntary delistings -- bankruptcy, exchange non-compliance -- are the dangerous branch: the last exchange print happens before the end, and the shares then trade off-exchange far lower or expire worthless; classic research on this (Shumway) showed databases systematically omitted these terminal returns, and that assuming zero overstates small-cap and distressed-strategy performance materially. So the policy: join a delisting file with codes and delisting returns; where the true terminal return is missing for an involuntary delisting, impute a conservative default (empirical literature suggests around -30%, worse for certain exchanges); apply it as one final return, then remove the name. The backtest must eat the ending real money ate.`,
    answer: `Stopping at the last price assumes you sold at it -- for involuntary delistings that exit rarely existed; shares often went to near-zero off-exchange. Mergers, by contrast, usually paid out near the final price. Policy: merge a delisting-events file, apply each cause's actual terminal return as one final observation, and where it is unknown for involuntary cases impute a conservative default -- the empirical literature centers near -30% -- before removing the name. Otherwise the backtest systematically overstates returns exactly in distressed, small-cap territory.`,
    python: `import pandas as pd
import numpy as np

# r: dates x stocks returns.  delist: one row per delisted name with
# columns [ticker, dl_date, dl_code, dl_ret] (dl_ret often NaN when
# the terminal value was never captured by the vendor)

ev = delist.set_index("ticker")

# conservative imputation ONLY where the truth is missing:
# mergers (code M) missing -> assume exit at last price (0.0 extra return)
# involuntary (code X) missing -> literature-based -30% terminal return
imputed = ev["dl_ret"].copy()
is_merger = ev["dl_code"].eq("M")
imputed = imputed.fillna(pd.Series(np.where(is_merger, 0.0, -0.30),
                                   index=ev.index))

# stamp the terminal return into the panel on each delisting date
for tkr, row in ev.iterrows():          # small table (events), loop is fine
    d = row["dl_date"]
    if d in r.index and tkr in r.columns:
        r.loc[d, tkr] = imputed.loc[tkr]
        r.loc[r.index > d, tkr] = np.nan     # the name is gone after that

# sanity: aggregate impact -- how much performance was being overstated?
# rerun the backtest with and without terminal returns; the delta is the
# survivorship-at-exit bias you were previously booking as alpha`,
    trap: `Treating "the feed went quiet" as a graceful exit at the last quote. That books the one trade nobody could make -- selling a collapsing name at its final exchange print -- and the bias concentrates in exactly the strategies (small-cap value, distressed momentum) where delistings cluster.`,
    followUp: `Your delisting file has the code but no return for 20% of involuntary cases. How would you estimate a defensible imputation from your own data rather than citing the literature's -30%?`,
  },
  {
    id: "qr-cleaning-20260808-ex-date-vs-pay-date",
    module: "cleaning",
    title: "Ex-date vs pay-date for dividends",
    difficulty: "core",
    question: `Your total-return series applies each dividend on its PAY date, which lands two to four weeks after the ex-dividend date. A daily backtest shows a small return trough after every ex-date, followed by a jump on pay date, that no live trader would actually experience. What is wrong, and which date should the dividend be booked on?`,
    thinking: `Separate the mechanics from the accounting. Ex-date is when the price mechanically drops by roughly the dividend amount -- the market prices in the payment the moment you are no longer entitled to it, whether or not cash has moved. Pay date is purely administrative, when cash physically settles into an account, and is irrelevant to the price series. Your raw price series already embodies the ex-date drop. If the total-return series only credits the offsetting cash weeks later on pay date, there is a window where the drop has been recorded but the compensation has not -- an artificial trough -- followed by a fake jump when the credit finally posts. The fix: book the dividend on ex-date so the total-return series stays whole exactly when the mechanical loss is realized. This is the standard total-return-index convention.`,
    answer: `Book on ex-date. The price already dropped by the dividend amount on ex-date -- that is the mechanical event -- so the total-return series must credit the cash the same day to stay flat through that drop. Booking on pay-date, weeks later, creates an artificial trough between the two dates and a fake jump when the credit finally posts.`,
    python: `import pandas as pd

# raw: daily close prices (already reflects the ex-date drop mechanically)
# divs: dividend cash amounts indexed by DATE PAID (vendor's default key)
# corp_actions: mapping from pay_date -> ex_date, from the same vendor

# WRONG: crediting cash on the vendor's default pay-date index
# tr_wrong = raw.pct_change().add(
#     divs.reindex(raw.index, fill_value=0) / raw.shift(1), fill_value=0
# )  # trough between ex-date and pay-date, jump on pay-date

# RIGHT: remap dividend cash onto ex-date before building total return
divs_by_ex = divs.rename(index=corp_actions["ex_date"].to_dict())
divs_by_ex = divs_by_ex.reindex(raw.index, fill_value=0.0)

simple_ret = raw.pct_change()
div_yield = divs_by_ex / raw.shift(1)          # cash relative to prior close
total_ret = simple_ret + div_yield             # whole through the ex-date drop
tr_index = (1.0 + total_ret.fillna(0.0)).cumprod()`,
    trap: `Trusting the vendor's default dividend-date column without checking which date it actually is. Corporate-actions files are usually keyed by pay-date because that is what accounting cares about; if the file also carries an ex-date column, joining on the wrong one is an easy, silent mistake that only shows up as a faint, recurring artifact in the return series.`,
    followUp: `A company announces a dividend, sets an ex-date, then cuts or cancels the payment before pay-date due to financial distress -- after your total-return series already booked it on ex-date. How does a point-in-time-correct series handle that retraction without introducing lookahead?`,
  },
  {
    id: "qr-cleaning-20260809-spinoffs",
    module: "cleaning",
    title: "Spin-offs: a corporate action that isn't a split or dividend",
    difficulty: "hard",
    question: `Company A spins off its cloud division as a new public company B: every holder of A receives 0.25 shares of B for each share of A, and A's price drops by roughly the value of what was distributed. Your adjustment pipeline only knows how to handle splits (a ratio factor) and cash dividends (add back the cash). What breaks, and how do you adjust for a spin-off correctly?`,
    thinking: `Recognize a spin-off as a hybrid your two existing handlers were not built for. Like a split, the price mechanically drops on the ex-date with no economic loss to the holder -- so a split-style ratio adjustment is needed to keep A's own return series clean of that drop. Unlike a split, what the holder receives is not more shares of A; it is shares of a DIFFERENT security B with its own independent price series, so a cash-dividend-style "add back one distributed amount" does not work either, since B keeps moving on its own after the spin. Getting total return right means holding both legs: scale A's pre-spin history down by the ratio implied by B's ex-date value, AND separately track B's post-spin returns weighted by the distribution ratio as part of the same holder position. Adjusting A alone and never adding B quietly deletes real, sometimes substantial, continuing performance -- spin-offs frequently outperform in the period right after separation.`,
    answer: `A spin-off drops A's price mechanically, like a split, but distributes value into a genuinely separate security B, unlike a dividend's cash. Adjusting A alone with a split-style ratio factor cleans up A's own return series but silently discards B's subsequent performance from total return. Correct handling: apply the ratio adjustment to A's pre-spin history, and separately track B's post-spin returns weighted by the distribution ratio as part of the same holder position, combining both legs into one total-return series.`,
    python: `import pandas as pd

# A: price of the parent. B: price of the spun-off entity, starts trading on ex-date.
# ratio: shares of B received per share of A (e.g. 0.25)
ratio = 0.25
a_pre_ex_close = 180.0          # A's close ON the ex-date (already reflects the drop)
b_ex_date_open = 40.0           # B's first print
a_price_before_adj = 190.0      # A's close the day BEFORE the ex-date

distributed_value = ratio * b_ex_date_open      # value handed to each A share

# split-style adjustment factor for A's OWN history -- same mechanics as a
# plain split, scaling pre-ex-date A prices so A's return series alone is clean
adj_factor = a_pre_ex_close / (a_price_before_adj - distributed_value + a_pre_ex_close)
# (illustrative -- production pipelines get this ratio from the vendor's
# corporate-action file rather than back-solving it)

# the total return a HOLDER actually experienced needs BOTH legs: one share
# of A held through the spin becomes 1 share of A_adjusted + ratio shares of B
a_adj = a_series * adj_factor                    # adjusted parent leg
combined_value = a_adj + ratio * b_series.reindex(a_series.index, fill_value=0.0)
holder_return = combined_value.pct_change()
# adjusting A alone and never adding the B leg understates total return by
# whatever B does after the spin -- sometimes the larger half of the story`,
    trap: `Treating a spin-off's ex-date price drop purely as noise to adjust away, exactly like a split, and never adding B into the portfolio at all. The return series looks clean and continuous -- no obvious gap, no red flag in review -- while quietly deleting a real, often substantial, second leg of performance.`,
    followUp: `Your point-in-time universe file only tracks membership of A, and B does not exist in your security master until weeks after it starts trading. How does that gap between B's first trade and its appearance in your data compound the spin-off adjustment problem?`,
  },
  {
    id: "qr-cleaning-20260810-winsorize-methods",
    module: "cleaning",
    title: "Winsorizing outliers: percentile clip vs MAD vs z-score",
    difficulty: "hard",
    question: `A daily feature has occasional extreme values that you want to cap rather than delete, so a handful of fat-fingered prints don't dominate a cross-sectional regression. A teammate proposes clipping at the 1st and 99th percentile every day. Walk through that choice against z-score capping and MAD-based capping, and where each breaks.`,
    thinking: `All three are the same idea, cap extreme values rather than drop the row, but they differ in which statistic decides "extreme", and that choice matters exactly because the thing you are protecting against, outliers, is also the thing that can corrupt the statistic used to detect them. Z-score capping (mean plus or minus k standard deviations) is the most fragile: the mean and especially the standard deviation are themselves dragged by the outlier you are trying to cap, so one huge fat-finger can inflate the std enough that even genuinely extreme days no longer look extreme. Percentile clipping is order-based rather than magnitude-based, so a single huge outlier cannot distort the threshold -- far more robust, but it always caps exactly the same fraction of names every day even when nothing was actually unusual, needlessly compressing a legitimately wide, calm distribution. MAD-based capping (median plus or minus k times the median absolute deviation) keeps that robustness while staying magnitude-aware, capping fewer names on calm days and more on genuinely wild ones -- the more common professional default.`,
    answer: `Z-score capping uses mean and std, which the outlier itself distorts, so it can under-cap exactly the days it needs to catch -- avoid it for heavy-tailed data. Percentile clipping (1st/99th) is robust to any single outlier but always trims a fixed fraction of names regardless of whether the day was actually wild or calm. MAD-based capping (median plus k times median absolute deviation) combines robustness with being magnitude-aware, adapting to how extreme the day actually is -- the standard professional default for cross-sectional winsorization.`,
    python: `import pandas as pd
import numpy as np

# cs: one day's cross-section of a feature, one value per ticker
cs = pd.Series([1.2, 1.5, 1.1, 1.3, 1.4, 55.0, 1.0, 1.6])   # 55.0 is a fat-finger

# z-score capping -- FRAGILE: the outlier itself inflates std,
# so the cap threshold can end up too loose to catch it
mu, sd = cs.mean(), cs.std()
z_capped = cs.clip(mu - 3 * sd, mu + 3 * sd)

# percentile capping -- robust to the outlier, but always trims a FIXED
# fraction of names, even on a day where nothing was actually unusual
pct_capped = cs.clip(cs.quantile(0.01), cs.quantile(0.99))

# MAD-based capping -- robust AND magnitude-aware: 1.4826x scales MAD to
# be comparable to std under normality, so k plays the same role as in z-score
med = cs.median()
mad = (cs - med).abs().median() * 1.4826
mad_capped = cs.clip(med - 3 * mad, med + 3 * mad)

print(z_capped.max(), pct_capped.max(), mad_capped.max())
# z_capped.max() is pulled toward 55 by its own inflated std;
# mad_capped.max() stays tight around the genuine data`,
    trap: `Fitting the z-score capping threshold (mean and std) on the same, uncapped data it is about to cap. The single extreme value can inflate std enough that the cap barely touches it -- a fat-finger that should have been squashed to the 99th-percentile range survives mostly intact because the very statistic meant to catch it was computed on data that includes it.`,
    followUp: `Your MAD-based cap works well on liquid large caps but caps almost every micro-cap's return every single day. What does that tell you about using a single k across the whole universe, and what would you change?`,
  },
  {
    id: "qr-cleaning-20260811-ticker-recycling",
    module: "cleaning",
    title: "Ticker recycling: when a symbol changes companies",
    difficulty: "hard",
    question: `Ticker "XYZ" belonged to a company that went bankrupt and delisted in 2011. In 2019, an unrelated company IPO'd and was assigned the same now-available ticker "XYZ". Your price database is keyed by ticker alone, sorted by date. What breaks, and how should the data actually be keyed?`,
    thinking: `A ticker is a mutable label an exchange assigns and can reassign once it is vacated -- it is not a permanent identifier for the company, even though every naive join in a research pipeline treats it like one. Sort a ticker-keyed table by date and it looks perfectly continuous: 2011's last row for XYZ sits right above 2019's first row for XYZ, with no marker that the underlying company changed entirely. A pct_change() computed straight through that seam produces a return connecting a 2011 bankruptcy's last quoted price to an unrelated 2019 IPO's first quoted price -- a number with no economic meaning that nonetheless looks like ordinary data, easily absorbed into a rolling window as unremarkable noise after an eight-year gap. It gets worse than a bad return: any side table joined by ticker -- sector, fundamentals, index membership -- can attach the WRONG company's attributes to the wrong era's prices, and a point-in-time universe reconstruction keyed on ticker can flicker a dead company back into the live universe under its successor's data. The fix is architectural: key everything on a permanent security identifier (an internal surrogate id, or an external one like FIGI or CUSIP/SEDOL) that is never reassigned, and store ticker as a time-varying ATTRIBUTE of that id -- a ticker-history table of (permanent_id, ticker, start_date, end_date) -- so any ticker-keyed vendor feed must first resolve through a point-in-time ticker-to-id mapping before it touches the master price table.`,
    answer: `Ticker-keyed history silently splices two unrelated companies into one continuous-looking series -- a naive pct_change across the reuse boundary produces a meaningless return connecting a 2011 delisting's last price to a 2019 IPO's first price, and any side table joined by ticker can attach one company's attributes to the other's era. The fix is to key everything on a permanent, never-reassigned security identifier and store ticker as a time-bounded attribute of that id -- a (permanent_id, ticker, start_date, end_date) mapping table -- so any ticker-based vendor feed resolves through that point-in-time mapping before touching the master price table.`,
    python: `import pandas as pd

# WRONG: ticker as the primary key -- two unrelated companies, one series
px = pd.DataFrame({
    "date":   pd.to_datetime(["2011-03-01", "2011-03-02", "2019-06-10", "2019-06-11"]),
    "ticker": ["XYZ", "XYZ", "XYZ", "XYZ"],
    "close":  [2.10, 0.05, 40.00, 41.20],   # first two: a bankrupt co; last two: an unrelated IPO
})
bad_ret = px.set_index("date")["close"].pct_change()
# the 2019-06-10 row shows a huge "return" from splicing two companies
# together across the eight-year gap -- a data artifact, not a market move

# RIGHT: a permanent id, with ticker as a time-bounded ATTRIBUTE of that id
ticker_history = pd.DataFrame({
    "permid":     ["PID_001", "PID_047"],
    "ticker":     ["XYZ", "XYZ"],
    "start_date": pd.to_datetime(["2005-01-01", "2019-06-10"]),
    "end_date":   pd.to_datetime(["2011-03-02", pd.NaT]),
})

def resolve_permid(ticker, date, history):
    # point-in-time resolution: which company owned this ticker on this date
    hit = history[(history["ticker"] == ticker) &
                  (history["start_date"] <= date) &
                  (history["end_date"].isna() | (date <= history["end_date"]))]
    return hit["permid"].iloc[0] if len(hit) else None

# every vendor feed keyed by ticker gets resolved through this BEFORE
# joining onto the master price table -- returns are then computed
# per permid, so the 2011-to-2019 seam simply cannot connect`,
    trap: `Treating ticker recycling as if it were a corporate rename (same company, new symbol) and handling it with the adjustment machinery built for that case. Recycling is the opposite structure -- two DIFFERENT companies sharing one label at different times -- so any logic built for continuity (splice the history, carry the old identifier's metadata forward) actively makes the corruption worse instead of fixing it.`,
    followUp: `The merge_asof by="ticker" pattern from the point-in-time module joins vendor fundamentals onto prices within each ticker group. What does ticker recycling do to that join specifically, and does adding a tolerance window fix it? (No -- by="ticker" groups both eras of XYZ together as one series, so a merge_asof can hand 2011's bankrupt-company fundamentals to a 2019 price row within tolerance; only resolving to a permanent id before the join fixes it.)`,
  },
  {
    id: "qr-cleaning-20260812-fx-cross-listed",
    module: "cleaning",
    title: "FX mismatches for cross-listed shares",
    difficulty: "core",
    question: `You're comparing a stock's ADR (American Depositary Receipt, trades in USD on a US exchange) to its home-market listing (trades in EUR on the Frankfurt exchange), expecting the two to move together after adjusting for the ADR ratio. Some days show a large, unexplained gap. What's the likely cause, and how do you fix the comparison?`,
    thinking: `Write down what actually determines the ADR's USD price: roughly the local EUR price, converted at the prevailing FX rate, divided by the ADR ratio (local shares per ADR). If you compare the raw EUR price to the raw USD price without ever converting through EUR/USD, you are comparing two numbers denominated in different currencies -- any FX move alone will look like a parity break that has nothing to do with either listing being mispriced. Even after converting currency correctly, a second, subtler gap remains: Frankfurt and the US exchange do not trade at the same time, so a "same calendar day" close-to-close comparison bakes in whatever happened in the hours between the two closes. On a volatile day that timing gap alone can look like a data error.`,
    answer: `The likely cause is comparing prices in different currencies without converting, plus non-overlapping trading sessions. Convert the local EUR price to USD using the FX rate at a consistent snapshot time before dividing by the ADR ratio, then compare to the ADR's USD price. Even after that, same-calendar-day closes aren't simultaneous -- Frankfurt closes hours before the US session ends -- so residual gaps on volatile days are partly a timing artifact, not just a data-quality issue.`,
    python: `import pandas as pd

# local listing: EUR price, home-market close
local = pd.DataFrame({"date": dates, "close_eur": local_close})
fx = pd.DataFrame({"date": dates, "eurusd": fx_rate})        # EUR->USD rate
adr = pd.DataFrame({"date": dates, "close_usd": adr_close})  # ADR, USD

ADR_RATIO = 2   # 1 ADR represents 2 local shares -- check the prospectus, not guess

parity = local.merge(fx, on="date").merge(adr, on="date")

# convert EUR close to USD, THEN apply the ADR ratio -- both steps must
# happen before any comparison between the two listings is meaningful
parity["implied_adr_usd"] = parity["close_eur"] * parity["eurusd"] / ADR_RATIO

parity["gap_bps"] = (parity["close_usd"] / parity["implied_adr_usd"] - 1) * 1e4

# residual gaps can still be real: Frankfurt closes ~5-6 hours before the
# US session, so on a day with a big US-session move the ADR "sees" news
# the local close never priced in -- not a data bug, a synchrony limit
big_gaps = parity.loc[parity["gap_bps"].abs() > 50]`,
    trap: `Dividing the raw EUR close by the raw USD close (or vice versa) without ever pulling in the FX rate, then treating any day the ratio drifts as a data-quality issue. Most of that "issue" is just the EUR/USD exchange rate moving, which has nothing to do with the stock.`,
    followUp: `Your FX rate series is a daily snapshot taken at 4pm London time, but the local market closes at 5:30pm CET and the ADR at 4pm ET. Which FX timing convention would minimize the residual timing gap, and is it even achievable with the data you have?`,
  },
  {
    id: "qr-cleaning-20260813-negative-prices-log-returns",
    module: "cleaning",
    title: "Negative prices and why log returns break",
    difficulty: "hard",
    question: `In April 2020, front-month WTI crude oil futures traded to about -37 dollars a barrel -- a genuine, real print, not a data error. Your pipeline computes daily log returns as np.log(price_t / price_t_minus_1) for every instrument uniformly. What happens on that day, and how do you handle an asset class where price can legitimately go negative?`,
    thinking: `Log returns rest on an assumption most people never state out loud: price is a positive quantity, so the ratio price_t over price_t_minus_1 is always positive and its log is always defined. Equities and most cash instruments satisfy that by construction -- a share price cannot go negative. Futures on physical commodities do not carry that guarantee, because the contract is a claim on a delivery obligation, and when storage capacity runs out, someone will pay YOU to take the delivery burden off their hands -- price crosses zero. The moment price_t or price_t_minus_1 is negative or zero, the ratio is negative or undefined, and log of a negative number is not a real number: you get NaN, silently, with no exception raised by default in numpy. A NaN log return doesn't just corrupt that one day -- it poisons every downstream cumulative product and rolling statistic that touches it. Log returns are a convenience for compounding, not a law of nature; simple returns, price_t over price_t_minus_1 minus one, stay perfectly well-defined and interpretable even when price is negative, so the honest fix is asset-class-aware: use log returns where positivity is guaranteed, fall back to simple returns for asset classes where it structurally is not.`,
    answer: `On the day price goes negative, np.log of a negative ratio returns NaN silently, no exception raised -- and that single NaN poisons every downstream cumulative product or rolling window that includes it. Log returns implicitly assume strictly positive prices, which holds for equities but not for physical-delivery futures, where price can legitimately cross zero when storage runs out. Fix: use log returns only for asset classes with guaranteed positivity; for anything that can go negative or hit zero (some commodity futures, some rate/spread instruments), use simple returns, price_t minus price_t_minus_1 divided by price_t_minus_1, which stays well-defined and interpretable at any sign.`,
    python: `import numpy as np
import pandas as pd

wti = pd.Series([25.0, 20.0, -37.6, 10.0])   # the real April 2020 shape

log_ret = np.log(wti / wti.shift(1))
# log_ret on the -37.6 day: log of a NEGATIVE ratio -> NaN, no error raised
print(log_ret.isna().sum())   # at least 2 NaNs: the negative day AND the day after

simple_ret = wti.pct_change()
# well-defined at every step, including the crossing: interpretable as
# "dollars gained or lost per dollar of prior price" even when that prior
# price itself was negative
print(simple_ret.round(3).tolist())

# a NaN log return silently kills a cumulative product downstream --
# ONE bad day breaks the entire compounded series from that point on
cum_log = np.exp(log_ret.cumsum())     # NaN forever after the break
cum_simple = (1 + simple_ret.fillna(0)).cumprod()   # stays computable`,
    trap: `Applying the same log-return pipeline to every instrument in a multi-asset research stack because "that's the standard" and only noticing the NaN contamination weeks later in a cumulative P&L chart that goes flat and then NaN. The fix people reach for under pressure -- clip prices to a small positive floor before logging -- silently invents a return magnitude for a day the real market printed impossible economics, which is worse than surfacing the NaN.`,
    followUp: `A rates desk's spread instrument, computed as the difference of two yields, is legitimately zero or negative on many ordinary days, not just as a rare tail event. Does that change your default recommendation for which return convention to use for spread-based instruments generally?`,
  },
  {
    id: "qr-cleaning-20260814-bid-ask-bounce",
    module: "cleaning",
    title: "Bid-ask bounce: last-trade price vs midpoint",
    difficulty: "core",
    question: `You're building a returns series from tick data and have both the last-trade price and the bid/ask quotes at each timestamp. Using last-trade price, your high-frequency return series looks noisier than the underlying quotes suggest it should be. What's going on, and what do you use instead?`,
    thinking: `Trades don't happen at one "fair" price -- they happen at the bid when a seller crosses, or the ask when a buyer crosses, and the print bounces back and forth between those two levels even when the underlying quote (the market's actual view of value) hasn't moved at all. That bouncing shows up as return variance in a last-trade series that isn't real volatility, it's pure microstructure noise from which side of the spread the last print happened to hit. The midpoint, (bid+ask)/2, isn't affected by which side traded, so it isolates the quote's genuine movement. This matters a lot at high frequency: realized-vol estimates inflate, return autocorrelation turns artificially negative (each bounce tends to reverse the previous one), and anything computed on last-trade returns picks up noise variance that has nothing to do with real risk or signal.`,
    answer: `Bid-ask bounce: trades alternate hitting the bid and lifting the ask, so last-trade prices bounce between two levels even with zero real price movement, adding noise variance and spurious negative autocorrelation to high-frequency returns. Use the midpoint (bid+ask)/2 instead -- it isn't affected by which side of the spread the last trade happened to cross, so it isolates genuine quote movement from execution-side noise.`,
    python: `import pandas as pd

bid = pd.Series([100.00, 100.00, 100.01, 100.01, 100.00, 100.02])
ask = pd.Series([100.02, 100.02, 100.03, 100.03, 100.02, 100.04])
# a trade alternates hitting the bid and lifting the ask -- pure bounce, no real move
last = pd.Series([100.02, 100.00, 100.03, 100.01, 100.02, 100.04])

mid = (bid + ask) / 2
ret_last = last.pct_change()
ret_mid = mid.pct_change()

print("std(last-trade returns):", ret_last.std())   # inflated by bounce
print("std(midpoint returns):  ", ret_mid.std())     # isolates the real quote move`,
    trap: `Computing realized volatility directly from last-trade returns at high frequency -- the bounce inflates the estimate, and the effect gets worse as your sampling frequency increases, not better.`,
  },
  {
    id: "qr-cleaning-20260815-special-dividends",
    module: "cleaning",
    title: "Special dividends in a total-return adjustment",
    difficulty: "core",
    question: `A stock trading at $50 pays a one-time special dividend of $5 (10% of price) alongside its regular $0.30 quarterly dividend. Your total-return adjustment pipeline applies the same ex-date adjustment factor formula to both. Is that correct, and does anything downstream still need to treat the special dividend differently?`,
    thinking: `Separate the price-series math from the feature-engineering question, because the answer differs for each. For the adjustment factor itself, size doesn't matter -- (1 - dividend / close) applied at the ex-date keeps the total-return series continuous whether the payout is $0.30 or $5, so the mechanical adjustment is correct as-is. The real issue is what a special dividend MEANS: it's usually a one-off capital return (post-sale cash, a lever against a buyback, deleveraging), not part of the stock's recurring payout policy. Any feature built from trailing dividends -- a trailing-twelve-month yield, say -- will sum the special dividend right in with the regular ones and produce a yield spike that looks like a genuine re-rating, when it's actually a one-time event that tells you nothing about ongoing yield. So the fix isn't in the price adjustment, it's in flagging the special dividend so yield-based features can exclude or isolate it.`,
    answer: `The price/return adjustment is correct as-is -- dividing out (1 - div/close) at the ex-date works the same regardless of dividend size, so the total-return series stays continuous. What needs different treatment is any feature built on top of dividends: a trailing-yield feature that sums all ex-div cash without excluding flagged specials will show a false yield spike from a one-time payout. Vendors typically flag special vs regular dividends -- carry that flag through and exclude specials from any "sustainable yield" feature.`,
    python: `import pandas as pd

divs = pd.DataFrame({
    "ex_date": pd.to_datetime(["2026-03-15", "2026-06-15", "2026-06-15"]),
    "amount":  [0.30, 0.30, 5.00],
    "is_special": [False, False, True],
})
close_before_ex = 50.0

# adjustment factor: identical formula regardless of dividend size --
# this part of the pipeline needs NO special-case logic
adj_factor = 1 - divs["amount"] / close_before_ex

# trailing-12m yield feature: exclude specials, or it spikes on a one-off
ttm_regular = divs.loc[~divs["is_special"], "amount"].sum()
ttm_all = divs["amount"].sum()
# ttm_all / close_before_ex reads as an 11% yield -- not a real, repeatable rate
# ttm_regular / close_before_ex is the number a yield-based signal should use`,
    trap: `Building a trailing-dividend-yield feature by summing raw ex-div cash amounts without checking a special-dividend flag. The feature silently spikes on the payout quarter and looks exactly like a legitimate high-yield signal to any downstream ranking or z-score step, with no error to catch it.`,
    followUp: `A company does a large special dividend instead of an equivalent buyback. Should a total-shareholder-yield feature treat the two the same, and why does payout form matter for who's holding the stock?`,
  },
  {
    id: "qr-cleaning-20260816-gics-sector-reclassification",
    module: "cleaning",
    title: "GICS sector reclassification mid-history",
    difficulty: "hard",
    question: `GICS periodically restructures its sector definitions -- the 2018 split of Telecom into a broadened Communication Services sector pulled in names like Google and Netflix from Technology and Consumer Discretionary. If your sector-neutralization step joins every stock to TODAY'S static GICS sector for its entire history, what breaks, and how do you fix it?`,
    thinking: `Sector-relative signals -- rank within sector, demean by sector -- implicitly assume "sector" is a stable, meaningful grouping across your whole backtest window. Join a static, current mapping backward across history and every reclassified stock gets analyzed against a peer group it didn't actually belong to on those historical dates: Google's pre-2018 returns end up compared against telecom names it never traded alongside, corrupting both the neutralization math and the point-in-time discipline this whole module cares about -- you're using classification information (the 2018 restructuring) before it existed. The fix is structurally identical to every other PIT problem: sector membership needs its own dated table, ticker paired with sector and an effective date, joined with an as-of merge exactly like a corporate action or an analyst estimate. Practically: pull a vendor's historical GICS vintage file if one exists; failing that, at minimum flag and exclude the handful of names affected by a known restructuring date rather than pretend the mapping was always static.`,
    answer: `A static current-day sector join leaks future classification information backward and corrupts every historical sector-relative computation for reclassified names -- the same point-in-time problem this track keeps returning to. Fix it with a dated sector-membership table (ticker, sector, effective date) and an as-of merge, so each date's neutralization uses the sector that actually applied on that date, not today's.`,
    python: `import pandas as pd

# sector_history: one row per (ticker, sector) SPAN, with an effective start date
sector_history = pd.DataFrame({
    "ticker": ["GOOGL", "GOOGL", "NFLX", "NFLX"],
    "sector": ["Technology", "Communication Services",
               "Consumer Discretionary", "Communication Services"],
    "effective_date": pd.to_datetime(
        ["2004-01-01", "2018-09-24", "2002-01-01", "2018-09-24"]
    ),
}).sort_values("effective_date")

panel = pd.DataFrame({
    "date": pd.to_datetime(
        ["2017-06-01", "2019-06-01", "2017-06-01", "2019-06-01"]
    ),
    "ticker": ["GOOGL", "GOOGL", "NFLX", "NFLX"],
}).sort_values("date")

# as-of join: each row gets the sector effective ON OR BEFORE its date,
# grouped by ticker so different names' timelines don't bleed together
panel = pd.merge_asof(
    panel, sector_history, on="date", by="ticker", direction="backward"
)
# 2017 rows land in the pre-restructuring sector; 2019 rows get the new one`,
    trap: `Backfilling missing sector history by forward-filling from the earliest available vintage snapshot. If your vendor snapshot only starts in 2020, forward-filling it backward reintroduces the exact static-mapping bug for any earlier date -- you need the true historical mapping or an honest gap, not an extrapolation dressed up as one.`,
    followUp: `A stock was reclassified but you only have today's mapping and a news date for when it happened. Is a single-cutover approximation -- old sector before the date, new sector after -- good enough, and what does it still miss?`,
  },
  {
    id: "qr-cleaning-20260817-share-count-adjustments",
    module: "cleaning",
    title: "Share-count adjustments: buybacks and secondary offerings distorting market-cap history",
    difficulty: "core",
    question: `You're building a historical market-cap panel (price times shares outstanding) to use as a size factor. A company you're tracking bought back 15% of its shares over the past two years through steady open-market repurchases. What breaks if you just multiply today's price by today's shares-outstanding and apply it across the whole history, and how do you fix it?`,
    thinking: `Shares outstanding isn't a constant -- it drifts continuously from buybacks, secondary offerings, and employee equity issuance, on top of the discrete jumps from splits. If you take one shares-outstanding snapshot (today's) and multiply it by every historical price, you silently rewrite history: a company that repurchased 15% of its float now looks like it had 15% fewer shares two years ago than it actually did, so its historical market cap -- and any size-based feature or universe filter built off it -- is wrong for the entire lookback, not just wrong going forward. The fix is the same point-in-time discipline as prices and fundamentals: carry a shares-outstanding TIME SERIES (most vendors report it quarterly, from filings), not a single point value, and join it as-of each date so market cap on any given day reflects the share count that actually existed then.`,
    answer: `Multiplying today's shares-outstanding across all of history silently backdates the effect of every buyback and issuance, distorting historical market cap and any size factor built on it. Instead carry a shares-outstanding time series (reported quarterly in filings) and as-of join it to price so each day's market cap uses the share count that actually existed that day, not today's.`,
    python: `import pandas as pd

# shares_hist: quarterly shares-outstanding snapshots from filings
# prices: daily price series
shares_hist = pd.DataFrame({
    "report_date": pd.to_datetime(["2024-01-15", "2024-04-15", "2024-07-15", "2024-10-15"]),
    "shares_out": [100_000_000, 97_000_000, 95_500_000, 94_000_000],  # buybacks shrinking float
}).sort_values("report_date")

prices = pd.DataFrame({
    "date": pd.date_range("2024-01-01", "2024-12-31", freq="B"),
})
prices["price"] = 50.0  # placeholder daily closes

# as-of join: each price date gets the MOST RECENTLY REPORTED share count
# as of that date, not today's -- backward direction is the PIT-safe one
merged = pd.merge_asof(
    prices.sort_values("date"), shares_hist,
    left_on="date", right_on="report_date", direction="backward",
)
merged["market_cap"] = merged["price"] * merged["shares_out"]`,
    trap: `Applying the shares-outstanding correction only for splits (a clean, well-flagged corporate action) and assuming buybacks/issuance don't matter because they're gradual. Gradual drift compounds -- 15% over two years is a large, systematic size-factor error, not noise.`,
  },
  {
    id: "qr-cleaning-20260818-halted-zero-volume",
    module: "cleaning",
    title: "Halted trading masquerading as a zero return",
    difficulty: "core",
    question: `A stock gets halted for a pending news announcement at 11am and doesn't resume until the next session. In your daily returns panel, that day shows close equal to previous close, return exactly 0.0, and volume near zero. If you don't special-case this, what goes wrong downstream, and how do you detect it?`,
    thinking: `A halted day's zero return looks identical to a genuinely flat, uneventful trading day -- but it's not the same event. A real flat day means the market saw the stock and priced it unchanged; a halt means the market never got to price it at all that session, and the "zero" is really a missing observation wearing a zero's clothes. This matters most for anything that treats return equal to zero as information: a mean-reversion signal reading "no move" as a real data point, a volatility estimator that includes a fake zero-variance observation and understates vol, or a position that should have been cut pre-halt but the backtest's flat P&L that day hides the risk that was actually sitting there uncovered. The tell is volume, not the return itself -- a genuine flat day still trades close to its normal volume, while a halt shows volume collapsing toward zero. Flagging days where volume is a small fraction of, say, its 20-day trailing median lets you mask them as NaN instead of a false zero.`,
    answer: `A halt's zero return and a genuinely flat day look identical in the price series alone, but a halt is a missing observation, not a real zero -- treating it as real understates volatility and corrupts any signal that reads "no move" as information. Detect it by volume, not price: flag days where volume drops far below its trailing median (e.g. under 5-10% of a 20-day rolling median) and mask those returns as NaN rather than letting them pass as flat, uneventful trading.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-08-01", periods=10, freq="B")
close = pd.Series([50.0, 50.2, 49.8, 49.8, 49.8, 50.1, 50.3, 50.0, 50.4, 50.6], index=dates)
volume = pd.Series([1.2e6, 1.1e6, 1.3e6, 0.02e6, 0.01e6, 1.4e6, 1.2e6, 1.3e6, 1.1e6, 1.2e6], index=dates)

ret = close.pct_change()

# flag halts by volume collapse relative to a trailing median, not by return==0
median_vol = volume.rolling(20, min_periods=5).median()
is_halted = volume < 0.05 * median_vol

# mask the fake flat return instead of letting it pass as a real zero
ret_clean = ret.mask(is_halted, np.nan)`,
    trap: `Using return == 0 itself as the halt filter. Plenty of genuinely flat days exist (illiquid small caps, options near expiry with no flow) and plenty of near-halts still print a tiny nonzero last-tick move -- volume is the signal that generalizes, price alone doesn't.`,
    followUp: `What do you do with the NaN once it's flagged -- drop the day from the panel entirely, or forward-fill through it? (Depends on use: for a return series feeding a Sharpe calc, drop or adjust the annualization factor for the missing day; for a price level feeding a lookback window, forward-fill the price but keep the return masked so it doesn't get double-counted as a real move.)`,
  },
  {
    id: "qr-cleaning-20260819-interpolate-lookahead",
    module: "cleaning",
    title: "Why interpolate() is a lookahead crime for prices",
    difficulty: "warmup",
    question: `A price series has a 3-day gap from a feed outage, and a teammate proposes df["close"].interpolate() to smoothly fill it instead of ffill(), arguing a straight line between the two known prices is more realistic than a flat line. Do you agree?`,
    thinking: `Picture what interpolate() needs to fill a point in the middle of a gap: both the last known value BEFORE the gap and the next known value AFTER it, drawing a line (or curve) between them. That "value after" is the crime -- for a point-in-time system, the price once the gap ends is information that did not exist yet while the gap was live. A backtest replaying day 2 of a 3-day outage would compute a return using a price that smoothly glides toward a level not printed for another day -- straightforward look-ahead bias, and a persuasive one, because the interpolated series looks MORE realistic than a flat-filled one, which is exactly why it is dangerous: it fools visual inspection precisely when you'd want a red flag. ffill's flat line is economically defensible (best available estimate given only what's known so far) and, crucially, uses zero information from the future. Interpolation is safe only for a value computed entirely after the fact, for a purpose that never claims to be point-in-time -- a smoothed historical chart for a report, never anything feeding a backtest or live signal.`,
    answer: `No. interpolate() fills a gap using both the value before AND the value after -- for a live or backtested system, the "after" value did not exist yet while the gap was open, so interpolation silently leaks future information into every filled day. It also looks more convincing than ffill's flat line, which makes the bug harder to catch on inspection. ffill uses only past information and is the point-in-time-safe choice; interpolation belongs only in a purely retrospective, non-tradable presentation like a historical chart.`,
    python: `import pandas as pd
import numpy as np

px = pd.Series(
    [100.0, np.nan, np.nan, np.nan, 112.0],
    index=pd.date_range("2026-08-01", periods=5, freq="D"),
)

# WRONG for backtesting: interpolate uses the value AFTER the gap (112.0)
# to smoothly fill the days INSIDE the gap -- those days didn't know that yet
leaked = px.interpolate()
# day 2 becomes 103.0, day 3 becomes 106.0, day 4 becomes 109.0 --
# a smooth glide path toward a price the market hadn't printed yet

# RIGHT for backtesting: ffill only ever uses information already observed
safe = px.ffill(limit=3)
# every filled day repeats 100.0 -- the honest "last known price" estimate

# the tell: a fill value that depends on ANY future observation is unsafe
uses_future = leaked.loc["2026-08-02"] != safe.loc["2026-08-02"]
assert uses_future`,
    trap: `Justifying interpolate() because the filled series "looks smoother and more realistic" than ffill's flat line. Realism is not the criterion here -- point-in-time availability is. A smoother-looking series that leaks the future is strictly worse for research than an honest, ugly, flat-filled one.`,
    followUp: `You only ever use interpolate() to fill gaps in a report generated after the full dataset is finalized, never inside a backtest loop. Is that safe, and what discipline keeps it from creeping into research code later? (Safe for a pure end-of-history presentation -- the danger is entirely about WHEN in the pipeline it runs; wall it off in a reporting/visualization module that research code never imports, so the boundary is structural, not just a rule people remember.)`,
  },
  {
    id: "qr-cleaning-20260820-rights-issue-adjustment",
    module: "cleaning",
    title: "Adjusting for a rights issue",
    difficulty: "hard",
    question: `A company announces a rights issue: existing holders may buy 1 new share for every 4 held, at a subscription price of 60 when the stock trades at 100 -- a discount meant to guarantee uptake. On the ex-rights date the stock mechanically drops even though nobody who exercises loses value. Your adjustment pipeline handles splits (ratio) and dividends (cash) but has never seen a rights issue. What is the correct adjustment, and how does it differ from a plain split?`,
    thinking: `Unpack what a rights issue actually is economically before adjusting anything. It is neither a pure share-count change (a split gives the SAME shareholders more shares of the SAME company for free) nor a cash payout (a dividend) -- it is existing holders being offered NEW shares below market price, which dilutes per-share value across more shares outstanding over the same enterprise value, while simultaneously giving holders the option to buy in cheap and keep their proportional stake whole. The key number is the theoretical ex-rights price (TERP): the share-count-weighted average of the pre-rights price and the subscription price, because that is literally what happens to the firm's per-share value once new shares get added at the subscription price alongside the old shares at the old price. The adjustment factor -- TERP divided by the pre-rights price -- applies to history before the ex-date exactly like a split factor. But unlike a pure split, "the return was really zero" only holds for a holder who exercises their rights; someone who does neither exercises nor sells them is genuinely diluted, so a backtest assuming universal exercise is a modeling choice, not a certainty, worth flagging explicitly.`,
    answer: `Compute the theoretical ex-rights price (TERP): (old_price times old_shares plus subscription_price times new_shares), divided by (old_shares plus new_shares) -- a share-count-weighted average of the pre-rights price and the subscription price. The adjustment factor is TERP divided by the pre-rights close, applied to history before the ex-date exactly like a split factor. Unlike a plain split, this assumes full exercise by every holder -- a reasonable modeling choice for a passive total-return construction, but a real non-exercising holder is genuinely diluted, and renounceable rights sold to others represent a cash inflow a price-only series still misses entirely.`,
    python: `import pandas as pd

old_price = 100.0
subscription_price = 60.0
ratio_old_to_new = 4        # 1 new share per 4 held

old_shares = ratio_old_to_new
new_shares = 1
terp = (old_price * old_shares + subscription_price * new_shares) / (
    old_shares + new_shares
)
# terp = (100*4 + 60*1) / 5 = 92.0 -- the mechanically fair post-rights price

adj_factor = terp / old_price   # 0.92, same mechanical role as a split factor

# apply exactly like any other corporate action: scale history strictly
# BEFORE the ex-date by adj_factor, same convention as the split-adjustment card
px_adjusted_before_ex = old_price * adj_factor   # == terp by construction

# sanity check: a fully-exercising holder's position value is unchanged
# across the ex-date, net of the cash they paid in for the new shares
value_before = old_shares * old_price
value_after = (
    old_shares * terp + new_shares * terp - new_shares * subscription_price
)
assert abs(value_before - value_after) < 1e-9`,
    trap: `Treating the ex-rights price drop as noise and back-adjusting with the raw observed price ratio instead of the TERP formula -- or worse, ignoring the subscription price entirely and assuming the drop is unexplained. Both the magnitude of the adjustment and the "everyone comes out whole" story depend on the actual subscription price and take-up ratio, not on the size of the observed move alone.`,
    followUp: `A shareholder chooses not to exercise and does not sell the rights either -- they simply lapse. What actually happens to their economic position, and why does that make "rights issues are return-neutral like splits" strictly true only for a hypothetical fully-exercising holder? (They are diluted for real: their shares are now worth TERP instead of the old price, with no offsetting new shares or cash -- a genuine loss versus the pre-announcement value, which is why a total-return index construction's full-exercise assumption is a modeling convenience, not a universal truth.)`,
  },
  {
    id: "qr-cleaning-20260821-bid-ask-bounce",
    module: "cleaning",
    title: "Bid-ask bounce: spurious negative autocorrelation in trade prices",
    difficulty: "core",
    question: `You compute the lag-1 autocorrelation of trade-by-trade price changes for a liquid stock and find it's reliably negative, around -0.3, even over calm periods with no news. A junior researcher gets excited that this looks like a tradeable short-term reversal signal. Should they be?`,
    thinking: `Before crediting the market with a signal, ask what mechanical process could manufacture negative autocorrelation with zero economic content. Every trade prints at either the bid or the ask, and market orders alternate somewhat randomly between hitting the bid (a sell-initiated trade) and lifting the ask (a buy-initiated trade) even when the true underlying value hasn't moved at all -- so consecutive trade prices bounce back and forth across the spread purely from this order-flow alternation, not from any real price change. A trade at the ask followed by a trade at the bid looks like a decline in price, and the next trade back at the ask looks like a reversal -- pure microstructure noise generating exactly the negative-lag-1-autocorrelation signature a genuine reversal strategy would also produce. The width of the spread sets the scale: bid-ask bounce induces autocorrelation approximately equal to minus one quarter under a simple two-state bounce model, and it exists at essentially every liquid, actively quoted name regardless of any information content, which is why real return series are built from MIDPOINT prices rather than raw trade prints whenever the point of the analysis is genuine price discovery.`,
    answer: `No -- that's the bid-ask bounce, not a reversal signal. Trades alternately print near the bid and the ask as buy- and sell-initiated orders arrive, so consecutive trade prices mechanically bounce back and forth across the spread even when the true value hasn't moved, generating negative lag-1 autocorrelation (roughly -0.25 under a simple bounce model) purely as a microstructure artifact present at essentially every liquid name. It vanishes once you compute autocorrelation on the bid-ask MIDPOINT instead of raw trade prices. Any reversal signal built from tick-level trade prices needs this ruled out before it's trusted.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 5000
mid = 100.0 + np.cumsum(rng.normal(0, 0.001, n))   # true midpoint: a slow random walk
half_spread = 0.02

# each trade randomly hits the bid or lifts the ask -- NO real price information
side = rng.choice([-1, 1], size=n)                  # -1 = sell at bid, +1 = buy at ask
trade_price = mid + side * half_spread

ret_trade = pd.Series(trade_price).pct_change()
ret_mid = pd.Series(mid).pct_change()

print(round(ret_trade.autocorr(lag=1), 3))   # strongly negative -- pure bounce artifact
print(round(ret_mid.autocorr(lag=1), 3))     # near zero -- the true process has no reversal

# a "reversal signal" built on trade_price would just be re-discovering the
# spread-crossing mechanics, not predicting anything about future value`,
    trap: `Backtesting a tick-level reversal strategy on trade prices, seeing a beautiful Sharpe, and not noticing the strategy's entire edge is being paid the half-spread every time it correctly predicts the bounce -- which nets to roughly zero or negative once you actually cross the spread yourself to trade it, since the "predictable" move IS the spread you'd have to pay to capture it.`,
    followUp: `You switch to midpoint-based returns and the strong negative autocorrelation mostly disappears, but a small negative autocorrelation of about -0.05 remains. What are two genuine, non-bounce explanations worth investigating before assuming that residual is noise? (Order-flow-driven price impact that partially reverts -- a large trade temporarily pushes the midpoint away from fair value and it drifts back -- and stale-quote effects where the midpoint itself lags the true price during fast moves, both real, economically meaningful microstructure phenomena distinct from pure bounce.)`,
  },
  {
    id: "qr-cleaning-20260822-negative-prices-real",
    module: "cleaning",
    title: "When a negative price is real: WTI crude, April 2020",
    difficulty: "core",
    question: `Your bad-tick filter has a rule: any price at or below zero is a data error, mask it. In April 2020 the front-month WTI crude oil futures contract traded as low as -37.63 dollars per barrel. Was your filter right to mask that, and what does the episode teach about hardcoding sign-based sanity checks?`,
    thinking: `Ask what a price actually represents before hardcoding a constraint on it. Equity and most cash prices really cannot go negative -- limited liability floors a share at zero -- so price <= 0 is a safe, near-universal check there. A futures contract's price is different: it is the cost of entering a forward obligation, and a physically-settled contract can, rarely, go negative when the marginal holder would rather pay someone to take delivery than accept it themselves. That is exactly what happened when collapsing COVID demand met nearly-full storage at the Cushing delivery point right before contract expiry -- holders paid buyers to take the obligation off their hands. The lesson is not "never filter negative prices"; equities still deserve that check. It is that a bad-tick filter's assumptions must be justified per asset class and per contract mechanics, not copy-pasted as one universal rule -- and a value corroborated across every vendor, sustained for hours, tied to a known physical story, is evidence of a real event, not noise.`,
    answer: `The filter was wrong for that instrument. Physically-settled commodity futures near expiry can legitimately trade negative when storage is full and someone must pay to avoid taking delivery, which is exactly what happened to WTI in April 2020. A blanket price <= 0 rule is correct for equities, where limited liability floors the price at zero, but that assumption is asset-class-specific, not universal. Corroboration across every vendor and sustained duration, not the sign alone, is what should decide real event versus data error.`,
    python: `import pandas as pd

# per-asset-class sanity rules -- NOT one blanket rule shared everywhere
ASSET_PRICE_FLOORS = {
    "equity": 0.0,          # limited liability: price cannot legitimately hit zero or below
    "futures_physical": None,  # physically-settled contracts can go negative near expiry
    "futures_cash": 0.0,       # cash-settled contracts still shouldn't go negative
}

def flag_bad_price(asset_class: str, price: float) -> bool:
    floor = ASSET_PRICE_FLOORS[asset_class]
    if floor is None:
        return False   # no sign-based check for this class -- corroborate differently
    return price <= floor

# 2020-04-20: WTI front-month settled at -37.63 -- a real, corroborated event
wti_settle = -37.63
print(flag_bad_price("futures_physical", wti_settle))   # False -- not auto-masked

# an equity at -0.01 would still be a near-certain data error
print(flag_bad_price("equity", -0.01))                  # True -- correctly flagged

# corroboration check for the ambiguous cases: does every vendor agree,
# and does it persist rather than instantly revert?
def corroborated(price_by_vendor: dict, min_agree: int = 3) -> bool:
    negatives = sum(1 for p in price_by_vendor.values() if p < 0)
    return negatives >= min_agree`,
    trap: `Hardcoding a single "price must be positive" assertion shared across every instrument type in an ETL pipeline, so the loader for equities and the loader for physically-settled futures inherit the same invalid assumption -- silently deleting the single most information-rich print of the year for anyone whose options or CTA strategy needed to see it.`,
  },
  {
    id: "qr-cleaning-20260823-consolidated-tape-duplicates",
    module: "cleaning",
    title: "Consolidated tape duplicate trades across reporting exchanges",
    difficulty: "warmup",
    question: `You pull US equity trade prints from a consolidated feed (the SIP), and your daily volume totals for a stock come in noticeably higher than the exchange's own reported volume. A teammate suspects duplicate trades. Why would the same trade appear more than once, and why can't you fix it by just calling drop_duplicates() on price, size, and timestamp?`,
    thinking: `A single execution in the US equity market is disseminated to the consolidated tape by the exchange or trade-reporting facility where it happened, and different venues can report trades that print at the same price and size within the same second purely because that price level is genuinely active market-wide -- two real, distinct trades, not one trade counted twice. That's exactly why price plus size plus timestamp-rounded-to-the-second is not a safe dedup key: it cannot tell "the same trade reported twice" apart from "two different trades that happen to look identical," and blindly dropping matches on that key silently deletes real volume, understating turnover and corrupting anything built on trade counts. A trustworthy key needs something that actually identifies the individual execution -- an exchange sequence number or trade ID if the feed carries one, or at minimum the specific reporting facility field plus a much tighter timestamp tolerance (microseconds, not seconds) combined with corroborating that true duplicate reports of one execution are rare and specific to certain reporting scenarios, not a blanket assumption to dedup away.`,
    answer: `Different venues and trade-reporting facilities can each report a real, distinct trade at the same price and size within the same second simply because that price level is actively trading market-wide -- so price, size, and second-level timestamp cannot distinguish a true duplicate report from two genuinely separate executions. Dropping on that key silently deletes real volume. The safer key is an actual execution identifier (exchange sequence number or trade ID) when the feed provides one, or at minimum microsecond-level timestamps plus the reporting-facility field, treating true duplicate reports as a narrow, specific case rather than a blanket rule.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["XYZ"] * 4,
    "ts": pd.to_datetime([
        "2026-08-23 14:30:01.123456", "2026-08-23 14:30:01.123456",  # true duplicate report
        "2026-08-23 14:30:01.500000", "2026-08-23 14:30:01.500000",  # two REAL distinct trades
    ]),
    "price": [100.05, 100.05, 100.05, 100.05],
    "size": [200, 200, 200, 200],
    "exchange_seq_id": ["A-88213", "A-88213", "B-40021", "C-91177"],  # only the first pair matches
})

# WRONG: dedup on price + size + timestamp -- deletes real volume from
# the two distinct trades that happen to share a price, size, and second
wrong = trades.drop_duplicates(subset=["ticker", "ts", "price", "size"])
print(wrong["size"].sum())   # 400 -- two of the four real 200-share trades vanished

# RIGHT: dedup on the actual execution identifier
right = trades.drop_duplicates(subset=["exchange_seq_id"])
print(right["size"].sum())   # 600 -- only the genuine duplicate report is removed`,
    trap: `Treating "our volume total is higher than the exchange's own number" as proof of duplication and reaching straight for drop_duplicates() on the visible fields, without checking whether the exchange's own reported number even includes the same off-exchange and dark-pool prints the consolidated tape carries -- a volume mismatch can be a scope difference, not a duplication bug, and deduping on the wrong key manufactures a second bug on top of a false diagnosis of the first.`,
  },
  {
    id: "qr-cleaning-20260824-unflagged-split-detection",
    module: "cleaning",
    title: "Detecting an unflagged stock split from raw price and volume",
    difficulty: "hard",
    question: `Your corporate-actions vendor missed a 2-for-1 split for one ticker. The raw price series shows an overnight drop of almost exactly 50%, and volume roughly doubles that same day, with no earnings release or news event around it. How would you programmatically flag this as a probable unflagged split rather than a real crash, and how would you backfill the adjustment?`,
    thinking: `A genuine crash and a split can produce an identical overnight percentage return, so the return alone can't distinguish them -- you need a signal that behaves differently under the two hypotheses. The key economic fact: a split conserves market value (shares outstanding multiplies by the inverse of the price ratio, so price times shares is unchanged) while a real crash destroys value with no change in share count. So check whether shares outstanding or reported volume jumps by roughly the inverse of the price ratio on the same day -- a coincidental doubling of volume alongside a halving of price is a strong split signature a crash rarely produces. Second, split ratios cluster on a small set of canonical values (0.5, 0.667, 0.333, 0.2), so scoring the observed ratio against that set with a tight tolerance filters out coincidences. Combine both signals into a confidence flag rather than an automatic correction, because misclassifying a real crash as a split and dividing it away is a far worse failure than leaving one split unflagged for a day.`,
    answer: `Distinguish them by whether the drop is consistent with conserved market value: a real split leaves price times shares-outstanding roughly unchanged and shares-outstanding (or reported volume, as a proxy) jumps by close to the inverse of the price ratio that same day, while a genuine crash destroys value with no share-count change. Score the observed ratio against canonical split ratios (0.5, 0.667, 0.333, 0.2, with a tight tolerance) and require the volume/shares co-movement before flagging. Treat a match as a low-confidence flag for human confirmation, not an automatic adjustment -- silently dividing away a real crash as a phantom split is worse than one temporarily unflagged split.`,
    python: `import pandas as pd
import numpy as np

CANONICAL_RATIOS = np.array([0.5, 2 / 3, 1 / 3, 0.2, 0.25, 4])  # common split/reverse-split ratios

def flag_unflagged_split(prices: pd.Series, volume: pd.Series, tol: float = 0.03) -> pd.Series:
    ret = prices.pct_change() + 1.0                 # overnight price ratio (new / old)
    vol_ratio = volume / volume.shift(1)             # same-day volume jump

    # a split's price ratio and volume ratio should be near-perfect inverses
    # of each other (halve the price, double the shares trading)
    implied_ratio_match = (ret * vol_ratio - 1.0).abs() < tol

    # AND the price ratio itself should sit near a canonical split fraction,
    # not just any coincidental halving
    nearest_canonical_gap = ret.apply(lambda r: np.min(np.abs(CANONICAL_RATIOS - r)))
    canonical_match = nearest_canonical_gap < tol

    return implied_ratio_match & canonical_match     # both must hold -- low false-positive flag

# a flagged row is a candidate for human review, never an auto-adjustment:
# flip a real crash into a "split" and you divide away a genuine loss`,
    trap: `Auto-applying the inferred split ratio to production data without human review. A real -50% crash that happens to coincide with elevated volume would match the same heuristic and get silently divided away, erasing an actual loss from the adjusted price history -- a much more damaging bug than one temporarily unflagged split.`,
    followUp: `The vendor eventually posts the correct split three days later, with the correct ratio and ex-date. Your heuristic already backfilled an adjustment with a slightly different inferred ratio. What reconciliation step prevents the two adjustments from double-applying to history?`,
  },
  {
    id: "qr-cleaning-20260825-premarket-afterhours-close",
    module: "cleaning",
    title: "Pre-market and after-hours prints polluting the 'daily close'",
    difficulty: "core",
    question: `Your vendor's daily bar file defines "close" as the last trade price of the day. For a handful of illiquid small-caps, that close is sometimes wildly different from the 4:00pm regular-session print -- because the last trade of the day was a single after-hours execution at a stale, thinly-traded price. How do you detect and fix this before it corrupts your returns series?`,
    thinking: `Separate two different definitions of "close" that vendors conflate: the official closing auction / last regular-session print at 4:00pm, versus literally the last trade timestamped anywhere in the 24-hour window, which for a name that barely trades can be an after-hours execution hours later at a price nobody else agreed to. For liquid large-caps these coincide almost always, so the bug hides in exactly the names you're least likely to spot-check. The detection signal is timestamp, not price: if you have trade-level or tick data, filter to the official regular-session window (typically 9:30am-4:00pm local exchange time) before taking the last price, rather than trusting a pre-aggregated "close" field blindly. If you only have the vendor's daily bar with no timestamp, a proxy check is comparing that close against the day's VWAP or the next day's open -- a lone after-hours print tends to be a large, isolated deviation with little volume around it. Whichever fix you pick, the point is the same: define "close" by session boundary, not by "whatever traded last."`,
    answer: `The vendor's "close" is contaminated because it means "last trade of the calendar day," not "last trade of the regular session" -- for illiquid names those differ, and a stale after-hours print gets recorded as the official close. Fix it by filtering trade-level data to the regular session window (e.g. 9:30am-4:00pm exchange local time) before taking the last price, rather than trusting a pre-aggregated close field. Without tick data, flag suspicious closes by comparing against same-day VWAP or surrounding volume -- an isolated, low-volume print far from the day's traded range is the signature to catch.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime([
        "2026-08-25 15:58:00", "2026-08-25 16:00:00", "2026-08-25 19:47:00",
    ]),
    "price": [12.40, 12.38, 9.10],   # the 19:47 print is a lone after-hours execution
    "volume": [500, 1200, 25],
})

session_start = trades["ts"].dt.normalize() + pd.Timedelta(hours=9, minutes=30)
session_end = trades["ts"].dt.normalize() + pd.Timedelta(hours=16)
in_session = trades["ts"].between(session_start, session_end)

# WRONG: last trade of the calendar day, after-hours included
close_wrong = trades.sort_values("ts")["price"].iloc[-1]   # 9.10 -- a phantom close

# RIGHT: last trade within the regular session only
close_right = trades.loc[in_session].sort_values("ts")["price"].iloc[-1]   # 12.38

# no tick data available: flag by comparing the vendor close against
# a volume-weighted price and the surrounding day's range
vwap = (trades["price"] * trades["volume"]).sum() / trades["volume"].sum()
suspect = abs(close_wrong / vwap - 1) > 0.15   # a large, isolated deviation`,
    trap: `Trusting a vendor's daily bar file's "close" field as always meaning the 4:00pm print, purely because that's true for the liquid names you happen to check first. The bug concentrates in exactly the illiquid, low-volume names least likely to get a manual spot check, and it corrupts every return computed off that day's close.`,
  },
  {
    id: "qr-cleaning-20260826-currency-redenomination",
    module: "cleaning",
    title: "Currency redenomination: adjusting a price series when old units become new units",
    difficulty: "hard",
    question: `A frontier-market stock in your history was quoted in an old currency that then redenominated -- the government dropped some zeros and issued a new currency unit (say, 1000 old units become 1 new unit) on a specific date. Your raw price feed just switches units on that date with no flag. What does this do to a naive returns calculation, and how do you detect and fix it?`,
    thinking: `Recognize this is structurally identical to a stock split -- the underlying economic value of one share is continuous across the redenomination date, only the counting unit changes -- so a naive pct_change() computed straight through that date registers something like a 99.9% single-day crash, exactly the way an unflagged stock split would. The detection signature is the same too: an implausible single-day return magnitude with no matching news or corporate-action flag, and often a suspiciously round conversion ratio (1000:1, 10000:1) if you compute the ratio of price levels immediately before and after the jump. The fix is also structurally a split adjustment: back-adjust every price before the change date by dividing by the redenomination ratio, so the return series is continuous across the boundary. The genuine difference from a corporate split: because this is a government monetary action rather than a corporate one, there's no shares-outstanding series to cross-check against -- the price discontinuity itself is often your only detection signal.`,
    answer: `It behaves exactly like an unflagged stock split -- treat the currency's old-to-new ratio as a split factor. Detect it the same way you'd detect an unflagged split: an implausible single-day return (often -99%+) with a suspiciously round before/after price ratio (1000:1, 10000:1) and no volume anomaly you'd expect from a real crash. Fix it by back-adjusting every price before the redenomination date by dividing by that ratio, so the series is continuous in economic value across the boundary. The key difference from a corporate split: there's no shares-outstanding series to cross-check against, since the redenomination is a government monetary action, not a corporate one -- the price discontinuity itself is often your only detection signal.`,
    python: `import pandas as pd
import numpy as np

prices = pd.Series(
    [1250.0, 1275.0, 1260.0, 1.28, 1.31, 1.29],  # 1000x drop at index 3
    index=pd.date_range("2020-01-01", periods=6),
)

naive_returns = prices.pct_change()
print(naive_returns.round(4))   # -0.999 on the redenomination day -- looks like a crash

# detect: a price ratio suspiciously close to a round power of ten
ratio = prices / prices.shift(1)
candidates = [1e-1, 1e-2, 1e-3, 1e-4]
break_pos = next(
    (i for i, r in enumerate(ratio) if not np.isnan(r) and any(abs(r - c) / c < 0.02 for c in candidates)),
    None,
)

# fix: divide every price before the break by the redenomination factor --
# identical mechanics to a stock-split adjustment
if break_pos is not None:
    factor = round(1 / ratio.iloc[break_pos], -int(np.floor(np.log10(1 / ratio.iloc[break_pos]))))
    adjusted = prices.copy()
    adjusted.iloc[:break_pos] = adjusted.iloc[:break_pos] / factor
    print(adjusted.pct_change().round(4))  # continuous returns across the boundary`,
    trap: `Treating this as a data error to drop or forward-fill through, rather than a legitimate value-preserving unit change that needs a split-style adjustment -- dropping the observation loses real trading days, and forward-filling the pre-change price into post-change units silently corrupts everything after it by three orders of magnitude.`,
    followUp: `The same frontier market later redenominates AGAIN with a smaller, less round ratio (say, 3.5:1, as part of a currency peg adjustment). Does your round-ratio detection heuristic still work, and what would you use instead?`,
  },
  {
    id: "qr-cleaning-20260827-ipo-seasoning",
    module: "cleaning",
    title: "IPO seasoning: excluding the first weeks of noisy post-listing price discovery",
    difficulty: "core",
    question: `A stock IPO'd three weeks ago and already shows up in your universe with wild daily swings -- +18%, -12%, +9% in its first five sessions -- before settling into normal volatility. Your vol-scaling feature is getting badly distorted by these names. What's happening, and how do you handle newly listed stocks in your pipeline?`,
    thinking: `Price discovery is genuinely noisier right after listing rather than this being bad data. A newly IPO'd stock has no trading history to anchor expectations, an unstable float in the first days before insider lockups fully bind, disproportionate participation from momentum flow chasing the listing, and market makers who haven't yet calibrated their own risk models to the name -- all of which mechanically inflate realized volatility for a period that has nothing to do with the stock's steady-state risk. This isn't a data error to clean, it's a real but transient regime, so the fix is a seasoning rule: exclude a name from any feature that assumes a stable vol or return regime (rolling vol, cross-sectional z-scores, momentum lookbacks) for a fixed window post-IPO -- commonly 20 to 60 trading days depending on the desk -- rather than trying to statistically detect and downweight the noise name by name, which is fragile and adds a tunable parameter with no principled way to set it per name.`,
    answer: `Post-IPO price discovery is genuinely more volatile -- no trading history to anchor around, an unsettled float before lockups bind, momentum flow chasing the listing -- so it's a real transient regime, not a data error. Apply a seasoning rule: exclude newly listed names from any feature that assumes a stable vol or return regime (rolling vol, momentum, cross-sectional z-scores) for a fixed window, typically 20-60 trading days post-listing, rather than trying to detect and downweight the noise per name.`,
    python: `import pandas as pd

# panel indexed by (date, ticker); this name IPO'd on 2026-08-01
prices = pd.DataFrame({
    "date": pd.to_datetime(["2026-08-01", "2026-08-15", "2026-08-27"]),
    "ticker": ["NEWCO", "NEWCO", "NEWCO"],
    "close": [42.0, 51.0, 47.5],
})

SEASONING_DAYS = 20  # trading days -- use a calendar-aware trading-day count in practice

# trading-day age since listing, per name (1-indexed rank of each row within its ticker)
prices["days_since_ipo"] = (
    prices.groupby("ticker")["date"].rank(method="first").astype(int) - 1
)

# mask features that assume a stable regime; keep raw prices intact so
# the name still appears in the panel once it's seasoned
prices["is_seasoned"] = prices["days_since_ipo"] >= SEASONING_DAYS
print(prices[["date", "days_since_ipo", "is_seasoned"]])`,
    trap: `Applying the seasoning window using CALENDAR days since listing instead of trading days, which under- or over-excludes depending on how many market holidays fall in the window -- and forgetting that a name delisted or acquired shortly after IPO may never accumulate enough seasoned history to ever enter the universe, quietly shrinking your effective universe if the exclusion isn't monitored.`,
    followUp: `A momentum feature needs 252 trading days of history to compute 12-1 momentum. A stock IPO'd 100 days ago. Do you backfill its pre-IPO history somehow, drop it from the momentum feature entirely, or something else -- and what does each choice imply for survivorship in the universe you're scoring?`,
  },
  {
    id: "qr-cleaning-20260828-cross-vendor-reconciliation",
    module: "cleaning",
    title: "Reconciling daily closes when two vendors disagree by more than a tolerance",
    difficulty: "core",
    question: `You pull daily closes for the same universe from two vendors, A and B. Most tickers agree to the penny on any given day, but a handful differ by more than 1%. How do you decide, in a repeatable way, which vendor's price to trust for those tickers -- and what do you do with the ones you can't confidently resolve?`,
    thinking: `Flag any pair above a relative-difference tolerance, then resolve the tie with an INDEPENDENT signal rather than a coin flip or a fixed "always trust vendor A" default -- check which vendor's price is consistent with that same ticker's recent history (a lone one-day jump on one feed and not the other is a strong tell), or cross-check against a third reference like consolidated tape volume or an exchange-reported close. Anything the independent check can't resolve should become NaN and get logged for a human to look at, not silently defaulted -- a fixed default vendor guarantees you're systematically wrong on exactly the subset of days a vendor had a stale-price or unadjusted-split bug, which is precisely when getting it wrong matters most.`,
    answer: `Flag pairs above a relative-difference tolerance, then break the tie with an independent signal -- consistency with that ticker's own recent price history, or agreement with a third reference like consolidated tape volume -- rather than a fixed "always trust vendor A" default. Anything the independent check can't resolve should be set to NaN and logged for review; silently defaulting to one vendor guarantees you're systematically wrong on exactly the days a vendor's feed has a stale-price or unadjusted-split bug.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-08-27", "2026-08-28", "2026-08-28"]),
    "close_a": [190.10, 191.30, 402.50],
    "close_b": [190.12, 199.80, 402.55],  # AAPL 08-28: B looks stale/wrong
})

# relative discrepancy between the two feeds
df["rel_diff"] = (df["close_a"] - df["close_b"]).abs() / df[["close_a", "close_b"]].mean(axis=1)
flagged = df[df["rel_diff"] > 0.01].copy()

# independent check: does vendor A's price move smoothly from ITS OWN prior close?
prior_a = df.groupby("ticker")["close_a"].shift(1)
flagged["a_pct_move"] = (flagged["close_a"] / prior_a.reindex(flagged.index) - 1).abs()
flagged["b_pct_move"] = (flagged["close_b"] / prior_a.reindex(flagged.index) - 1).abs()

# trust whichever vendor is closer to its own recent trajectory;
# anything still ambiguous (both jump similarly) goes to NaN for review
resolved_close = np.where(
    flagged["a_pct_move"] < flagged["b_pct_move"], flagged["close_a"],
    np.where(flagged["b_pct_move"] < flagged["a_pct_move"], flagged["close_b"], np.nan),
)
print(resolved_close)`,
    trap: `Always defaulting to "vendor A" as primary without an independent check. This quietly biases the whole dataset toward whichever vendor happens to have a stale-price or unadjusted-split bug during the specific discrepancy window, and because the override is consistent, it can pass a naive spot-check that only looks at a handful of random days.`,
    followUp: `Vendor A revises its history retroactively more often than vendor B -- it issues delayed corrections a few days after the fact. Does that change which vendor you'd pick as primary, and why might a live "primary feed plus retroactive patch" pipeline leak information vendor A didn't actually have in real time?`,
  },
  {
    id: "qr-cleaning-20260829-scale-error",
    module: "cleaning",
    title: "Spotting a silent 100x scale error (cents vs dollars) in a vendor feed",
    difficulty: "warmup",
    question: `One ticker's close price column jumps from the 40-60 range to the 4000-6000 range on a single date, then stays there for the rest of history, with no split or corporate action on record. What's the most likely cause, and how do you check for it fast across an entire universe rather than by eyeballing one chart at a time?`,
    thinking: `A clean 100x (or 1/100x) jump with no split event and no partial-day transition is the signature of a units change -- a vendor silently switching a column from dollars to cents (or vice versa) somewhere upstream, often after a data-source migration. The distinguishing feature versus a real corporate action is that a real split changes volume by the inverse ratio at the same time (shares outstanding scales the opposite way), while a units bug leaves volume untouched -- so checking whether the price jump is accompanied by a matching inverse jump in volume is a fast, vectorizable way to tell a units bug from a real split across a whole universe at once, instead of eyeballing one chart.`,
    answer: `A vendor silently switching units (dollars to cents) somewhere upstream, most commonly after a data-source migration -- the giveaway versus a real split is that volume doesn't move to compensate. Scan the whole universe at once by grouping on ticker, taking the ratio of each day's close to the prior day's close, and flagging ratios near exactly 100 (or 0.01) that aren't matched by an inverse jump in volume that day.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": ["XYZ"] * 5,
    "date": pd.date_range("2026-08-25", periods=5),
    "close": [52.10, 53.40, 5310.00, 5340.00, 5298.00],  # jumps 100x on day 3
    "volume": [1_200_000, 1_150_000, 1_180_000, 1_205_000, 1_190_000],  # unchanged
})

df["price_ratio"] = df.groupby("ticker")["close"].pct_change() + 1
df["volume_ratio"] = df.groupby("ticker")["volume"].pct_change() + 1

# a real split moves volume roughly inversely to price; a units bug doesn't
suspect = df[(df["price_ratio"].sub(100).abs() < 1) & (df["volume_ratio"].sub(1).abs() < 0.2)]
print(suspect[["ticker", "date", "price_ratio", "volume_ratio"]])
# price jumped ~100x, volume barely moved -- units bug, not a split`,
    trap: `Treating any large price jump as "must be a split" and auto-adjusting for it. A units bug adjusted like a split leaves the price series looking smooth while actually being wrong by a factor of 100 in whichever direction the bug ran, which is far harder to catch after the fact than the original discontinuity was.`,
    followUp: `The scale error only affects a handful of tickers and only for a specific date range that happens to match when the vendor migrated data centers. How would you confirm the root cause without access to the vendor's internal systems?`,
  },
  {
    id: "qr-cleaning-20260830-negative-prices",
    module: "cleaning",
    title: "Negative prices and the log-return computation that breaks",
    difficulty: "hard",
    question: `In April 2020, WTI crude oil front-month futures traded at roughly minus 37 dollars a barrel for one day before recovering. Your cleaning pipeline computes daily log returns as log(price_t / price_t-1) for every instrument in the universe, uniformly. What happens on and around that day, and how do you handle instruments where price can genuinely go negative?`,
    thinking: `Log returns implicitly assume price is a strictly positive quantity -- the log of a ratio of two positive numbers is always well-defined, but the moment either price crosses zero, log(price_t / price_t-1) either takes the log of a negative number (undefined, NaN in floating point) or divides by a price near zero (a numerically enormous, meaningless ratio). This isn't a data error to clean away: a negative futures price is a real, unusual but economically genuine market state here caused by physical delivery constraints and negative storage capacity, not a fat-fingered tick. So the fix isn't outlier filtering, it's recognizing that log returns are simply the wrong return convention for any instrument whose price can cross zero -- which rules out log returns (and often simple percentage returns too, since a move from -37 to +20 is not meaningfully "a return") for physical commodities, spreads, and some rates instruments. The honest approach: use simple price DIFFERENCES for instruments where the price level itself, not a percentage of it, is the economically meaningful quantity, and flag any instrument whose historical price ever crossed zero so downstream code doesn't apply equity-style return conventions without checking.`,
    answer: `Log returns divide by and take the log of the price level, both of which break the moment price crosses zero -- log(price_t/price_t-1) becomes undefined or numerically meaningless right around and including that day, not because of a data error but because a negative futures price is a real, if rare, market state driven by physical delivery and storage constraints. The fix is not outlier filtering; it's recognizing log (and often simple percentage) returns are the wrong convention for any zero-crossing instrument, and switching to simple price differences for those instruments, with an explicit flag on any name whose price history has ever gone negative.`,
    python: `import pandas as pd
import numpy as np

wti = pd.Series(
    [22.5, 20.1, 18.3, -37.6, 10.0, 16.5],
    index=pd.date_range("2020-04-17", periods=6, freq="B"),
)

# WRONG for this instrument: log returns break the moment price crosses zero
log_ret = np.log(wti / wti.shift(1))
print(log_ret)   # NaN on the negative-price day: log of a negative ratio

# also broken: simple percentage return distorts near zero
pct_ret = wti.pct_change()
print(pct_ret)   # a swing recovering from -37.6 to 10.0 is not economically
                  # meaningful expressed as a "percent return"

# RIGHT for zero-crossing instruments: simple price DIFFERENCE, not ratio --
# the dollar P&L per contract is well-defined at any price level, including negative
price_diff = wti.diff()
print(price_diff)

# flag any instrument whose price history has ever gone negative, so
# downstream code stops applying equity-style log-return conventions to it
ever_negative = wti.min() < 0
print(ever_negative)`,
    trap: `Treating the -37.6 print as a bad tick and dropping or winsorizing it out of the series before computing returns. That erases a real, economically important market event (and the P&L anyone actually holding the contract experienced) rather than fixing the actual bug, which is the choice of return convention, not the data point.`,
    followUp: `Interest rate instruments (some European government bond yields, certain swap spreads) have also traded negative for extended periods, not just one anomalous day. Does that change your answer about which return convention to default to for that whole asset class? (Yes -- for an asset class where negative levels are a persistent regime rather than a single-day anomaly, price/level differences should be the DEFAULT convention for that class, not a special case bolted on after the fact.)`,
  },
  {
    id: "qr-cleaning-20260831-free-float-adjustment",
    module: "cleaning",
    title: "Free-float adjustment: why market-cap weighting uses free float, not shares outstanding",
    difficulty: "core",
    question: `You're building a market-cap-weighted universe. A company has 500M shares outstanding, but its founder holds a locked, non-traded stake of 300M shares. Do you weight the position using all 500M shares or only the roughly 200M that actually trade? Why does it matter?`,
    thinking: `Free float is shares outstanding minus locked, strategic, insider, and government stakes that aren't available to trade. Index providers like MSCI and FTSE use free-float-adjusted market cap for a concrete reason: weighting on total shares overstates how much of the company's market value is actually accessible. If you size a position off the full-share market cap, you're implicitly assuming you can source liquidity that doesn't exist -- only the floating shares can realistically change hands without moving the price a lot. This also matters for benchmark tracking: if your process weights on total shares but the benchmark you're measured against uses free float, you carry a structural size tilt versus that benchmark that has nothing to do with your actual views. Float percentages aren't fixed at IPO either -- they get revised as lockups expire and insiders sell down.`,
    answer: `Use free float, not total shares outstanding, when the weight is meant to reflect what's actually tradable. Free float excludes locked, strategic, and insider stakes that never trade, so weighting on total shares overstates how much of the company's market cap is accessible -- you'd size a position assuming liquidity that doesn't exist. Standard indices (MSCI, FTSE) publish free-float-adjusted weights for exactly this reason, and float percentages get revised over time as lockups expire or insiders sell down.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["ACME"],
    "shares_outstanding": [500_000_000],
    "locked_insider_shares": [300_000_000],   # founder's non-traded stake
    "price": [40.0],
})

df["free_float_shares"] = df["shares_outstanding"] - df["locked_insider_shares"]
df["free_float_pct"] = df["free_float_shares"] / df["shares_outstanding"]

df["full_market_cap"] = df["shares_outstanding"] * df["price"]
df["float_adjusted_market_cap"] = df["free_float_shares"] * df["price"]

print(df[["free_float_pct", "full_market_cap", "float_adjusted_market_cap"]])
# full cap: 20.0bn, float-adjusted cap: 8.0bn -- weighting on the former
# assumes liquidity in shares that will never actually trade

# universe weights should come from the float-adjusted number
universe = pd.DataFrame({
    "ticker": ["ACME", "OTHER"],
    "float_adjusted_market_cap": [8_000_000_000, 12_000_000_000],
})
universe["weight"] = (
    universe["float_adjusted_market_cap"] / universe["float_adjusted_market_cap"].sum()
)
print(universe)`,
    trap: `Treating free float as a static number set once at IPO. Lockup expirations, insider selling, and buybacks all change free float over time, so a stale float adjustment silently misweights a name for months until someone refreshes the input.`,
    followUp: `A stock's lockup expires next month and the founder is expected to sell down. Should your free-float adjustment already reflect the post-lockup float today, or wait until shares actually trade? (Wait until it's actually effective -- anticipating the change is the same lookahead mistake as using tomorrow's known-but-not-yet-effective index membership.)`,
  },
  {
    id: "qr-cleaning-20260901-crossed-locked-quotes",
    module: "cleaning",
    title: "Crossed and locked quotes: bid >= ask in raw NBBO data",
    difficulty: "core",
    question: `You're building features off the raw NBBO (National Best Bid and Offer) quote feed and notice some rows where the bid price is greater than or equal to the ask price. Is that a data error you should drop, and what could actually cause it?`,
    thinking: `A locked market (bid == ask) or a crossed market (bid > ask) looks like an obvious data error, but both can happen legitimately for a few microseconds during fast-moving conditions -- different exchanges update their own quotes at slightly different times, and the "best" bid on one venue can briefly exceed the "best" ask on another before the NBBO recalculates, especially around news prints or the open. The question is whether you're building a feature that needs the mechanically-correct NBBO at every instant (in which case a locked/crossed observation is real market microstructure, not noise, and dropping it silently biases your quoted-spread feature toward calmer periods) or whether you just need a clean midpoint series (in which case a locked/crossed quote makes the midpoint ambiguous and you likely want to flag and either hold the last valid midpoint or drop just that instant). Either way, the fix is never "delete rows where bid >= ask" without first checking how often it happens and around what kind of events -- a spike in crossed quotes right at 9:30 is a market-open artifact, not a vendor error, while a persistent crossed quote for one symbol all day is worth escalating.`,
    answer: `Locked (bid == ask) and briefly crossed (bid > ask) markets are real, if short-lived, microstructure events -- different venues update at slightly different times, so the consolidated NBBO can transiently invert around fast prints or the open. Don't blanket-drop those rows; instead flag them and check their timing. If you need a clean midpoint, hold the last valid midpoint through a crossed instant rather than computing an ambiguous mid; if you're studying spread or liquidity, a crossed quote is itself a data point about market stress, not something to discard.`,
    python: `import pandas as pd
import numpy as np

quotes = pd.DataFrame({
    "ts": pd.to_datetime([
        "2024-01-02 09:30:00.001", "2024-01-02 09:30:00.050",
        "2024-01-02 10:15:00.000", "2024-01-02 10:15:00.010",
    ]),
    "bid": [100.02, 100.00, 50.10, 50.12],
    "ask": [100.01, 100.05, 50.15, 50.11],   # last row is crossed: bid > ask
})

crossed = quotes["bid"] >= quotes["ask"]
print(quotes[crossed])   # inspect timing before deciding anything

# a clean midpoint that HOLDS through a crossed instant instead of
# computing an ambiguous (or inverted) mid at that moment
quotes["mid_raw"] = (quotes["bid"] + quotes["ask"]) / 2
quotes["mid_valid"] = quotes["mid_raw"].where(~crossed)
quotes["mid_clean"] = quotes["mid_valid"].ffill()
print(quotes[["ts", "bid", "ask", "mid_clean"]])

# quantify how often it happens and where -- a burst right at the open
# is a microstructure artifact, not a reason to distrust the whole feed
crossed_rate_by_hour = quotes.assign(hour=quotes["ts"].dt.hour)["hour"].where(crossed).value_counts()
print(crossed_rate_by_hour)`,
    trap: `Filtering out every row where bid >= ask before computing spread statistics. That silently removes exactly the moments of highest market stress from a liquidity study, biasing the measured spread downward and understating tail risk in exactly the conditions a risk model most needs to capture.`,
    followUp: `If crossed quotes cluster heavily in the first 100 milliseconds after the open every single day, does that change your NBBO source, your feature calculation, or neither? (It usually argues for a short exclusion window right at the open for anything sensitive to the instantaneous midpoint, since that specific artifact is a known, structural quirk of how consolidated quotes reconcile at the bell -- not something a longer-term data fix will remove.)`,
  },
  {
    id: "qr-cleaning-20260902-fat-finger-rolling-mad",
    module: "cleaning",
    title: "Flagging a fat-finger print without deleting real flash-crash moves",
    difficulty: "core",
    question: `A trade print shows a price 40% away from the trade a millisecond earlier, then the very next print reverts back. Fat-finger error, or a real (if brief) move? Design a rule that catches the former without silently deleting genuine spikes and crashes.`,
    thinking: `A fixed percentage threshold ("flag anything >X% away from the last price") doesn't adapt to how volatile a name or a moment already is -- 5% is enormous for a quiet utility stock and unremarkable for a small-cap during earnings. A rolling median absolute deviation (MAD) gives a robust, locally-adaptive scale instead of assuming one global threshold, but the rolling stats have to be computed causally, using only PAST prints (shift by one before rolling), otherwise the bad print itself drags its own baseline toward it and can hide from the filter. Deviation alone still isn't enough to call something an error, though -- a real flash crash also deviates hugely from its rolling baseline. The second ingredient is reversion: check whether the very next print snaps back close to the pre-spike level. A fat-finger reverts almost immediately; a real move sustains. Only flags that also revert should get treated as bad ticks.`,
    answer: `Compute a rolling median and MAD over a trailing, shift(1)-lagged window so the candidate print never contaminates its own baseline, and flag prints whose robust z-score (deviation from rolling median, scaled by 1.4826x MAD) exceeds a threshold like 8. Then only classify a flagged print as a genuine fat-finger error if the very next print reverts back near the pre-spike level -- deviation alone can't distinguish an erroneous print from a real, sustained move like a flash crash.`,
    python: `import pandas as pd

trades = pd.Series(
    [100.00, 100.02, 99.98, 100.01, 99.99, 100.03, 99.97, 100.01, 99.99, 100.02,
     140.00, 100.01],   # a quiet run of prints, then one fat-finger spike and its reversion
    name="price",
)

window = 5
# shift(1) makes the rolling median/MAD strictly PAST data -- excluding the
# candidate print itself so a bad tick can't drag its own baseline toward it
past = trades.shift(1)
rolling_median = past.rolling(window, min_periods=3).median()
rolling_mad = (past - rolling_median).abs().rolling(window, min_periods=3).median()

# 1.4826 rescales MAD to be comparable to a standard deviation under normality
robust_z = (trades - rolling_median).abs() / (1.4826 * rolling_mad)
flagged = robust_z > 8

# a real move sustains; a fat-finger reverts almost immediately -- only treat
# a flagged print as an ERROR if the next print snaps back near the pre-spike level
reverted = (trades.shift(-1) - rolling_median).abs() / (1.4826 * rolling_mad) < 2
is_fat_finger = flagged & reverted

print(pd.DataFrame({"price": trades, "flagged": flagged, "is_fat_finger": is_fat_finger}))
# only row 10 (140.00) is flagged AND classified a fat-finger -- it deviates
# hugely from its rolling baseline and the very next print reverts near it`,
    trap: `Flagging on deviation alone and dropping every outlier from the dataset. That silently deletes real flash-crash or limit-up events the strategy actually needs to see and evaluate risk against, quietly warping backtested P&L and risk metrics around exactly the moments that matter most. Confirming reversion first is what separates a keystroke error from a real, tradable event.`,
  },
  {
    id: "qr-cleaning-20260903-double-adjustment",
    module: "cleaning",
    title: "Detecting a price series that's been split-adjusted twice",
    difficulty: "hard",
    question: `You pull a 10-year daily price history for a stock that's had two 2-for-1 splits, and the earliest prices look implausibly low -- like the stock IPO'd near $2 when an old prospectus says the real price was about $8. What's the likely bug, and how would you detect it systematically across a whole universe rather than by spot-checking one name you happen to know well?`,
    thinking: `The signature here is a price history adjusted for the same corporate action more than once -- the vendor's raw feed already comes back-adjusted for splits, and a downstream pipeline applies its own split adjustment on top from a separately-sourced corporate actions table, compounding a real 2-for-1 into an effective 4x understatement instead of 2x. This is easy to miss on any single name, since the resulting series still looks like a plausible, monotonically consistent price history -- it just starts too low -- so the right check isn't reading prices, it's reconciling: pick a window spanning a known split and confirm the adjustment factor actually applied end-to-end equals the action's true documented ratio, not some multiple of it. At the universe level, the systematic version compares each name's adjusted-vs-unadjusted price ratio around every known corporate action date against that action's documented ratio, and flags any name where the implied factor comes out a clean integer multiple (2x, 4x) of the true one -- that clean multiple is the fingerprint of double-application, not random data noise.`,
    answer: `The prices were split-adjusted twice -- once already applied upstream by the data vendor, and again by a downstream corporate-actions pipeline using an independently-sourced actions table, compounding a real 2-for-1 into an effective 4x understatement. Detect it systematically by reconciling the adjustment factor implied by adjusted-vs-unadjusted price ratios around each known corporate action date against that action's documented ratio, and flag any name where the implied factor is a clean integer multiple of the true one -- that's the signature of double-application, not noise.`,
    python: `import pandas as pd

# raw_close: unadjusted price as reported on the day
# adj_close: what the vendor delivers (already split-adjusted upstream)
# split_ratio: the corp-action table's documented ratio for a 2:1 split (0.5)
df = pd.DataFrame({
    "date": pd.to_datetime(["2020-06-01", "2020-06-02"]),  # around a documented 2:1 split
    "raw_close": [16.00, 8.10],
    "adj_close": [4.00, 8.10],   # vendor already halved the pre-split price once
    "split_ratio": [0.5, 1.0],   # corp-action table says one 2:1 split effective 6/2
})

# implied factor = how much the vendor's own adjustment already shrank raw_close
df["implied_factor"] = df["adj_close"] / df["raw_close"]

# comparing implied_factor to the documented split_ratio reveals whether the
# vendor's price is already correctly adjusted -- multiplying by split_ratio
# again on top of an already-adjusted price would double-count the split
df["already_adjusted"] = df["implied_factor"].round(4) == df["split_ratio"].round(4)

print(df[["date", "raw_close", "adj_close", "implied_factor", "split_ratio", "already_adjusted"]])
# 6/1's implied_factor of 0.25 vs a documented split_ratio of 0.5 means the
# vendor's own adjustment (0.5) was already applied once by 6/1's neighbor day too --
# reapplying split_ratio would silently compound it a second time`,
    trap: `Trusting that "adjusted" always means "needs no further adjustment," or the opposite -- always re-applying a corporate actions table blindly regardless of whether the source price is already adjusted. Both assumptions break silently; the only robust fix is reconciling the vendor's own implied adjustment against the documented corporate action, not assuming either party's convention.`,
    followUp: `If raw unadjusted prices aren't available from the vendor to compute implied_factor directly, what's a cheaper universe-wide smoke test? (Screen for single-day returns near -50% or -75% -- exactly what an undocumented or double-applied 2:1 or 4:1 split produces -- clustered around known corporate action dates, which flags candidates for manual reconciliation without needing the raw price series.)`,
  },
  {
    id: "qr-cleaning-20260904-ffill-vs-interpolate",
    module: "cleaning",
    title: "Forward-filling vs interpolating missing daily closes",
    difficulty: "warmup",
    question: `Your daily close price series has a few missing days scattered through it, not holidays, presumably a data outage. Should you forward-fill the last known price, linearly interpolate between the surrounding prices, or drop the rows? Walk through the tradeoff.`,
    thinking: `Think about what a price actually represents: the last traded value, not a smoothly evolving quantity. Linear interpolation invents price movement that never happened and, worse, leaks future information into the missing day -- the interpolated value for day t depends on day t+1's price, which you wouldn't have known at the time. Forward-fill only uses information already available as of the missing day, so it's point-in-time safe even though it understates volatility with an artificial zero return on the filled day. Dropping the row is sometimes right too, but it silently breaks any fixed-length rolling window computed later, since the window now spans a different number of calendar days than it looks like it does. Default to forward-fill for prices; never interpolate.`,
    answer: `Forward-fill, not interpolate -- interpolation uses the next known price, which wasn't available at the time and constitutes lookahead bias, plus it invents a price move that never traded. Forward-fill only ever uses information available as of that day, at the cost of an artificial zero return on the filled day. Dropping rows is an option too but it breaks fixed-length rolling windows downstream.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=7, freq="D")
closes = pd.Series([100.0, 101.0, np.nan, np.nan, 104.0, 105.0, 106.0], index=dates)

# WRONG for prices: interpolate() blends toward day+1's price, which wasn't
# known yet on the missing day -- this is lookahead bias baked into the fill
leaky = closes.interpolate()
print(leaky)   # day 3 becomes 102.33, informed by day 5's 104.0

# RIGHT: forward-fill only ever uses information available as of that day
safe = closes.ffill()
print(safe)   # days 3-4 both hold at 101.0, the last real print

# the cost: forward-filled days show an exact zero return, understating
# realized volatility on those days -- acceptable, and clearly flaggable
returns = safe.pct_change()
print(returns)`,
    trap: `Using .interpolate() out of habit because it "looks smoother" and produces a nicer-looking chart -- for a price series, smoother is a red flag, not a feature, since it means information from the future leaked into the past.`,
  },
  {
    id: "qr-cleaning-20260905-dual-share-class",
    module: "cleaning",
    title: "Dual share classes: GOOG vs GOOGL as distinct instruments, not duplicate rows",
    difficulty: "warmup",
    question: `Your universe includes both GOOG and GOOGL -- Alphabet's two publicly traded share classes. A junior teammate flags them as "probably a data error, duplicate company." Are they duplicates you should drop, and how should you actually treat them in a cross-sectional universe?`,
    thinking: `Same underlying company, but not the same instrument: GOOGL carries voting rights and GOOG doesn't, and while they track each other closely they are not literally identical in price at all times -- there's a persistent small class-specific spread driven by that voting-rights difference and by each class's own float and index membership. Deduplicating them into one row would be actively wrong, not conservative: you'd be discarding two real, independently-tradeable prices and, if only one class is in a benchmark index (historically only GOOGL was in some index vintages), silently misconstruct any index-relative or index-membership feature. The right move is to keep both as separate instruments with separate CUSIPs/tickers, and instead be deliberate about company-level aggregation elsewhere -- e.g. if a feature is meant to represent "Alphabet" exposure at the company level for a sector-cap constraint, sum the two classes' market caps and positions explicitly, rather than assuming the row-level panel should already be deduplicated to one row per company.`,
    answer: `Not duplicates -- GOOG and GOOGL are distinct, independently-priced instruments (different voting rights, different index memberships) that happen to share an issuer. Keep both as separate rows in the instrument-level panel; if a use case genuinely needs company-level exposure (e.g. a sector cap), aggregate market cap and position size across share classes explicitly at that point, rather than deduplicating the panel itself.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["GOOG", "GOOGL", "AAPL"],
    "cusip_issuer": ["02079K3", "02079K1", "037833"],   # same issuer prefix for GOOG/GOOGL
    "market_cap": [900e9, 905e9, 3_000e9],
    "position": [10_000, -4_000, 5_000],
})

# company-level exposure: explicit aggregation, done deliberately where it's needed --
# NOT a blanket dedup of the instrument-level panel
company_exposure = (
    panel.groupby("cusip_issuer")
    .agg(total_market_cap=("market_cap", "sum"), net_position=("position", "sum"))
)
print(company_exposure)
# GOOG+GOOGL roll up to one Alphabet-level row here, but the original panel
# above still carries both instruments separately for pricing and trading`,
    trap: `Dropping one of GOOG/GOOGL as a "duplicate" during data cleaning based on ticker string similarity or high price correlation -- correlation near 1.0 between two names is a reason to check the relationship, not a general license to auto-deduplicate, since plenty of genuinely distinct instruments (an ADR and its underlying, a stock and a tracking ETF) are also highly correlated without being interchangeable.`,
  },
  {
    id: "qr-cleaning-20260906-stale-frozen-price-detection",
    module: "cleaning",
    title: "Detecting a frozen/stale price feed vs a genuinely quiet trading day",
    difficulty: "core",
    question: `A small-cap's daily close has printed exactly 14.32 for the last 9 trading days in a row. Is that a real, extremely quiet stock, or a feed that's stuck returning yesterday's value? How do you tell the two apart systematically across a whole universe rather than eyeballing one name you happened to notice?`,
    thinking: `A single repeated close isn't inherently suspicious -- a genuinely illiquid micro-cap can go days without a print that moves the last-traded price. What's actually diagnostic is a corroborating series that a stuck feed usually fails to fake alongside the price: volume should still fluctuate day to day even if the close doesn't move, since some shares still change hands at that price. A frozen feed often repeats or zeroes out volume too, since it isn't pulling any new data at all, not just a stale price field. So the systematic check isn't "how many identical closes in a row" alone -- it's identical closes AND flat-or-zero volume together, scored across the whole universe with a rolling streak counter, and cross-referenced against whether other names in the same sector traded normally that day (ruling out an exchange-wide halt rather than a feed bug specific to one name).`,
    answer: `Don't judge on the repeated close alone -- a real illiquid stock can go quiet. Compute a rolling streak of identical closes AND check whether volume moved during that streak; a stuck feed usually repeats or zeroes volume too, while a genuinely quiet stock still shows some volume even at an unchanged price. Cross-check against an independent vendor or another quiet-but-liquid sector peer to rule out an exchange-wide halt before concluding it's a feed bug specific to this name.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": pd.date_range("2026-08-20", periods=10, freq="B"),
    "close":  [14.30, 14.32, 14.32, 14.32, 14.32, 14.32, 14.32, 14.32, 14.32, 14.32],
    "volume": [5_200, 3_100, 0, 0, 0, 0, 0, 0, 0, 0],   # volume also froze/zeroed out
})

# streak length of identical closes, reset whenever the price actually moves
same_as_prev = df["close"].eq(df["close"].shift())
streak_id = (~same_as_prev).cumsum()
df["close_streak"] = df.groupby(streak_id).cumcount() + 1

# the corroborating signal: a stuck FEED usually zeroes/repeats volume too,
# a genuinely quiet STOCK still shows some real (if small) volume trading through
df["suspect"] = (df["close_streak"] >= 5) & (df["volume"] == 0)

print(df[["date", "close", "volume", "close_streak", "suspect"]])
# rows where suspect is True: long unchanged-price streak AND zero volume --
# the combination a real illiquid name rarely produces for this long`,
    trap: `Flagging every long run of identical closes as a data error and forward-filling or dropping it. Some micro-caps genuinely trade this way for weeks, and blanket-flagging on price alone turns a real, if boring, quiet period into a manufactured gap -- the volume corroboration is what separates "no one traded" from "the feed stopped updating."`,
  },
  {
    id: "qr-cleaning-20260907-leveraged-etf-daily-rebalancing-decay",
    module: "cleaning",
    title: "Why a leveraged ETF's multi-day return diverges from N times the underlying's return",
    difficulty: "core",
    question: `A 2x leveraged ETF tracks its underlying index by rebalancing its exposure back to exactly 2x every day. Over one volatile month the underlying index is roughly flat, but the leveraged ETF is down 8%. Is that a data error in your feed, and what should you check before assuming so?`,
    thinking: `This is real, not a bug -- it's a mechanical consequence of daily rebalancing to a fixed multiple, sometimes called volatility decay or beta slippage. Because the fund resets to exactly 2x exposure at the end of every single day, compounding a fixed daily multiple over many days is NOT the same as 2x the compounded multi-day return of the underlying -- the two only coincide exactly for a single day. Path matters: a choppy, high-realized-vol period with an underlying that ends flat can still leave the leveraged ETF meaningfully down, because the fund captured 2x each day's move but losses and gains don't cancel symmetrically once compounded (a -5% day followed by a +5.3% day gets you back to flat on the underlying, but 2x'd and compounded, the leveraged version ends up worse than flat). The practical check: if you're building a return series for this instrument and comparing it against N times the underlying's return, the comparison should be checked daily, not over any longer window, and the divergence should scale with realized volatility over the period, not with a bug in either feed.`,
    answer: `Not a data error -- it's daily rebalancing decay (volatility decay), a mechanical property of resetting to a fixed leverage multiple every day. Daily compounding of a fixed multiple isn't the same as multiplying the multi-day underlying return by that multiple; the two only agree exactly over one day. The gap grows with realized volatility over the period, even when the underlying ends roughly flat, so before treating it as a feed bug, check that the ETF's DAILY returns are close to N times the underlying's daily returns -- that's the actual invariant to verify, not the multi-day levels.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 21   # one volatile month of trading days
underlying_daily = rng.normal(0.0, 0.03, size=n)   # choppy, ends roughly flat by construction
underlying_daily[-1] = -underlying_daily[:-1].sum()   # force underlying to end ~flat

leverage = 2.0
etf_daily = leverage * underlying_daily   # daily rebalancing: exactly 2x EACH day

underlying_cum = (1 + underlying_daily).prod() - 1
etf_cum = (1 + etf_daily).prod() - 1

print(f"underlying cumulative return: {underlying_cum:.2%}")   # ~0%
print(f"2x ETF cumulative return:     {etf_cum:.2%}")          # meaningfully negative, not ~0%

# the actual invariant to check per day -- this SHOULD hold exactly
check = np.allclose(etf_daily, leverage * underlying_daily)
print("daily 2x relationship holds:", check)   # True -- the decay is in compounding, not the daily feed`,
    trap: `Concluding the ETF feed is wrong because cumulative_return_etf != leverage * cumulative_return_underlying over the month, and going hunting for a data bug. That equation is never supposed to hold beyond a single day for a daily-rebalanced product -- checking it over any longer window is testing the wrong invariant.`,
    followUp: `How would you adjust a backtest that's supposed to model holding this ETF over a multi-week horizon? (Simulate the actual daily rebalancing explicitly -- compound the daily leveraged return day by day -- rather than approximating the position as a static N x underlying exposure held over the whole window, since that static approximation is exactly the assumption that breaks down here.)`,
  },
  {
    id: "qr-cleaning-20260908-ipo-first-day-return",
    module: "cleaning",
    title: "The IPO first-day pop: a return your model shouldn't see",
    difficulty: "hard",
    question: `You compute a short-term reversal feature (bet against last month's return) across your whole universe, and it consistently loses money on names that IPO'd in the last few weeks -- while working fine everywhere else. What is happening, and how do you handle new listings in a return-based feature?`,
    thinking: `An IPO's first trading day is not an ordinary trading day economically: the offering price is set by underwriters through a bookbuilding process, not by continuous market trading, and the first print is famous for gapping sharply -- average US IPO first-day pops have historically run in the double-digit percent range, occasionally far higher for hot listings. A reversal feature trades on the assumption that big recent moves are liquidity-driven overreactions likely to partially revert -- but an IPO pop is not noise to fade, it is a one-time repricing from an artificial offer price to a market-discovered price, with no economic reason to revert the way a panic sell-off in an already-public stock does. Feeding that return into the same signal as an ordinary stock mistakes the mechanism: you are shorting genuine price discovery and calling it mean reversion. The fix is an explicit seasoning window, not just graceful handling of missing pre-IPO history.`,
    answer: `A newly public stock's first-day return is not tradeable market noise -- it is the one-time gap between an underwriter-set offer price and the market's true discovered price, and it does not revert the way an ordinary overreaction does. A reversal (or momentum) signal that includes it is shorting genuine price discovery. Fix: apply an explicit seasoning window -- exclude a name from return-based signals for its first 20-30 trading days regardless of how much return history is technically available, not just treat the missing pre-IPO history as NaN.`,
    python: `import pandas as pd
import numpy as np

# rets: wide DataFrame of daily returns, dates x tickers
# ipo_date: Series, ticker -> first trading date

SEASONING_DAYS = 25   # roughly one month of trading days

trading_day_count = (~rets.isna()).cumsum()   # days since each ticker's first real print
days_since_ipo = trading_day_count.where(rets.notna())

seasoned = days_since_ipo >= SEASONING_DAYS

# a reversal feature built the naive way includes the IPO pop in its input
raw_strev = -rets.rolling(21).sum()

# masked version: no signal at all for names still inside their seasoning window,
# rather than a signal computed FROM the very pop that shouldn't be traded
strev = raw_strev.where(seasoned)

# sanity check: how many name-days does seasoning actually remove?
print((~seasoned & rets.notna()).sum().sum())`,
    trap: `Handling this by simply leaving the pre-IPO history as NaN and trusting that a 21-day rolling window will "naturally" produce NaN until enough real history accumulates. It does not protect you: by day 21 the window is full of real (but IPO-pop-contaminated) trading days, so the signal computes cleanly and confidently -- it just computes the wrong thing, with no NaN anywhere to flag it.`,
    followUp: `Your universe also includes SPAC mergers and direct listings, which have very different first-day dynamics than a traditional underwritten IPO. Should they get the same seasoning window, and how would you find out empirically rather than assuming?`,
  },
  {
    id: "qr-cleaning-20260909-ticker-symbol-reuse",
    module: "cleaning",
    title: "Ticker symbol reuse: a delisted company's symbol reassigned to a new, unrelated company",
    difficulty: "hard",
    question: `You're building a 10-year history keyed by ticker symbol. You notice ticker "XYZ" has a return of +400% in one month in 2019, then a gap, then resumes trading with completely different fundamentals (market cap 50x smaller) in 2021. What's the likely explanation, and why is ticker the wrong join key for this?`,
    thinking: `Exchanges recycle ticker symbols: once a company delists (acquired, bankrupt, went private), the symbol is eventually freed up and can be reassigned to a brand-new, completely unrelated company months or years later. If your pipeline joins fundamentals or corporate actions purely on the ticker STRING, you'll silently splice together two different companies' histories as if they were one continuous entity -- the "+400% return" is really "old company's last trade" followed by "new company's first trade," not a real price move. The fix is to key everything on a persistent, non-reused identifier -- CIK (SEC), PERMNO (CRSP), FIGI, or a vendor's own internal security ID -- and treat ticker purely as a point-in-time-valid DISPLAY label that maps to that identifier for a bounded date range, never as the join key itself.`,
    answer: `Exchanges recycle ticker symbols after a delisting, so the same string can refer to two unrelated companies at different points in time. Joining purely on ticker silently splices their histories together. Fix: use a persistent identifier that's never reassigned (CIK, PERMNO, FIGI, or a vendor security ID) as the actual join key, and treat ticker as a point-in-time label -- valid only within an explicit [start, end) date range -- that you resolve to the persistent ID, not the other way around.`,
    python: `import pandas as pd

# ticker-to-permanent-id mapping, valid over a bounded date range --
# note "XYZ" appears twice, mapped to two DIFFERENT permids
ticker_map = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "permid": ["PERM_00042", "PERM_00099"],
    "start": pd.to_datetime(["2010-01-01", "2021-03-15"]),
    "end":   pd.to_datetime(["2019-06-30", "2099-12-31"]),
})

trades = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "date": pd.to_datetime(["2019-05-01", "2021-04-01"]),
    "price": [50.0, 12.0],
})

# join on ticker string first (creates one candidate row per matching
# validity window), then keep only the row whose window contains the date
candidates = trades.merge(ticker_map, on="ticker")
resolved = candidates[
    (candidates["start"] <= candidates["date"]) & (candidates["date"] < candidates["end"])
]
print(resolved[["ticker", "date", "price", "permid"]])
# two trades on "XYZ" resolve to two DIFFERENT permids, fully vectorized`,
    trap: `Trusting that "ticker" is a stable primary key because it looks like one in a single flat CSV export -- most single-snapshot datasets never surface the reuse because they only cover one point in time. The bug only appears once you stitch together a MULTI-YEAR history, which is exactly when it's most damaging: a decade of "continuous" returns that are actually two companies.`,
    followUp: `Your vendor's ticker_map table itself might have gaps or overlapping validity windows if it's manually maintained. How would you write a data-quality check to catch an overlapping window for the same ticker before it corrupts a join?`,
  },
  {
    id: "qr-cleaning-20260910-rights-issue-adjustment",
    module: "cleaning",
    title: "Rights issues: a corporate action your split/dividend handlers miss",
    difficulty: "hard",
    question: `A company announces a rights issue: existing holders may buy 1 new share for every 4 held at a 20% discount to the pre-announcement price. On the ex-rights date the stock price drops more than a normal dividend would explain. Your pipeline only has handlers for splits (ratio factor) and cash dividends (add back the cash). What is a rights issue economically, and how do you adjust for it?`,
    thinking: `Work out what a rights issue actually gives the holder: not cash, and not simply more shares of the same thing -- an OPTION to buy new shares below market price, which has real value that gets priced out of the stock on the ex-rights date exactly like a dividend prices out cash, except the amount priced out is the value of the discount times the dilution ratio, not a flat cash figure. Compute it the way exchanges do: a theoretical ex-rights price (TERP), the value-weighted average of the old shares at the old price and the new shares at the subscription price, and the ratio of TERP to the last cum-rights price is your adjustment factor, applied to history exactly like a split factor. Treat it as a split-family adjustment because it is fundamentally a share-count and per-share economics change, not a cash distribution -- but the ratio itself needs to be COMPUTED from the terms (subscription price, ratio, cum price) rather than read off a vendor's single number the way a plain 2-for-1 split ratio can be.`,
    answer: `A rights issue hands holders a valuable option -- new shares at a discount -- and the ex-date price drop reflects that value being priced out, not a cash payment. Adjust it like a split: compute the theoretical ex-rights price (TERP) as the value-weighted blend of old shares at the old price and new shares at the subscription price, then use TERP divided by the last cum-rights price as the adjustment factor applied to all earlier prices, exactly as a split ratio would be.`,
    python: `import pandas as pd

# terms: 1-for-4 rights issue at a 20% discount to the cum-rights price
cum_price = 50.0        # last price before the rights start trading ex
ratio = 0.25            # 1 new share per 4 held
subscription_price = cum_price * 0.80   # 20% discount

# TERP: value-weighted average across old and new shares, per ORIGINAL share
# 1 old share (worth cum_price) plus 0.25 new shares (bought at subscription_price)
terp = (1.0 * cum_price + ratio * subscription_price) / (1.0 + ratio)

adj_factor = terp / cum_price   # < 1.0, same role as a split ratio

# apply like any split factor: scale everything BEFORE the ex-date
px = pd.Series([49.0, 50.0, 38.4, 38.9],
               index=pd.to_datetime(["2026-09-08", "2026-09-09", "2026-09-10", "2026-09-11"]))
factor = pd.Series(1.0, index=px.index)
factor.loc[:"2026-09-09"] = adj_factor
adj = px * factor
print(round(terp, 4), round(adj_factor, 4))
print(adj.pct_change())   # ex-date return now reflects real economics, not the option value leaving`,
    trap: `Treating the ex-rights price drop as a normal cash dividend and adding back a flat per-share amount. That mis-sizes the adjustment whenever the discount or the ratio is unusual, and it silently assumes shareholders who do not subscribe suffer no dilution -- when in reality non-subscribers ARE diluted, and the TERP-based adjustment is what correctly reflects the value that left the price.`,
    followUp: `A shareholder who does NOT exercise their rights is economically worse off than the TERP-adjusted price series implies -- their shares are diluted with no compensating discount purchase. How would you build a second, separate "non-subscriber" return series to capture that?`,
  },
  {
    id: "qr-cleaning-20260911-4pm-print-vs-auction",
    module: "cleaning",
    title: "4pm last-trade print vs the closing-auction print: two different numbers called 'close'",
    difficulty: "warmup",
    question: `Two vendor files both have a column named close for the same ticker and date, but the values differ by a few cents most days and by much more around index rebalance dates. What's actually different between them, and which one should your backtest use?`,
    thinking: `"Close" is not one universally agreed number. US exchanges run a closing auction -- a batch process around 4:00pm that matches buy and sell orders at a single clearing price -- and that auction print is what index funds and most institutional "trade at the close" execution actually gets. Separately, plenty of vendors report the last-trade print instead: whatever the final continuous-session trade happened to be, which can occur seconds before the auction even runs, at a price the auction never confirmed. On a quiet day these are close because the auction converges near where continuous trading left off. On a reconstitution or rebalance day, enormous auction-only volume can move the auction print well away from the last continuous trade -- exactly why the gap spikes then. Ask which one your strategy is actually implementable against before treating either as "the" close.`,
    answer: `The closing auction print is the price from the exchange's batch auction that clears buy/sell imbalance at 4pm -- the number index funds and most "trade at the close" execution actually gets. The last-trade print is just whatever continuous-session trade happened to print last, which can predate the auction and diverge sharply on heavy-imbalance days like index reconstitutions. If your strategy trades or is benchmarked at the close, use the auction print; mixing the two inconsistently understates tracking error and overstates achievable performance around rebalance dates.`,
    python: `import pandas as pd

# two vendor closes for the same (date, ticker) -- normally a few cents apart
px = pd.DataFrame({
    "date":   pd.to_datetime(["2024-06-10", "2024-06-21"]),  # 6/21: quarterly rebalance
    "ticker": ["AAPL", "AAPL"],
    "close_last_trade": [185.63, 210.10],   # last continuous-session print
    "close_auction":     [185.65, 212.40],   # official closing-auction print
})

px["gap_bps"] = (px["close_auction"] / px["close_last_trade"] - 1) * 1e4
# the gap on 6/21 is an order of magnitude bigger -- the signature of a
# rebalance-day auction absorbing heavy one-sided imbalance

# a strategy that trades or is benchmarked "at the close" should use the
# auction print consistently, not whichever column happens to be populated
px["close_for_backtest"] = px["close_auction"]`,
    trap: `Mixing the two conventions across data sources -- e.g. using a vendor's auction close for return calculation but a different feed's last-trade close for the benchmark. The mismatch is invisible on ordinary days and only shows up as unexplained tracking error precisely on the highest-volume, most economically important days: rebalances and triple-witching.`,
    followUp: `Your fills report shows your own live execution matched the auction print exactly, but your backtest's "close" column is the last-trade print. What does that mismatch do to your paper-vs-live comparison specifically on reconstitution days?`,
  },
  {
    id: "qr-cleaning-20260912-gbx-gbp-units",
    module: "cleaning",
    title: "GBX vs GBP: a hidden 100x unit error",
    difficulty: "warmup",
    question: `You merge UK equity prices from two vendors and one name's price shows a sudden 100x jump on a specific date, with no corporate action anywhere in the news or the corp-action file. What is the likely cause, and how do you guard against it?`,
    thinking: `UK-listed equities are conventionally quoted in pence -- ticker convention GBX or GBp -- not pounds, while plenty of adjacent fields in the same ecosystem -- dividends, index levels, a second vendor's feed, an FX-converted P&L line -- are quoted in pounds, GBP. A stock trading at 500 pence is written as "500" under the pence convention and as "5.00" under the pound convention, and both are individually plausible-looking numbers -- neither one screams "wrong" in isolation, which is exactly what makes a vendor switch, a feed migration, or a single mislabeled field silently multiply or divide a series by exactly 100 with no error raised anywhere in the pipeline. Guard against it by treating currency-and-denomination as one explicit attribute to verify at ingestion for every UK field, never inferred from the number's magnitude alone, and by spot-checking a small sample against an independently known reference price rather than trusting a vendor's column label.`,
    answer: `Almost certainly a pence-versus-pounds mismatch -- UK equities trade in GBX (pence) by convention, but some feeds, dividend fields, or index levels use GBP (pounds), and a stock at 500 pence versus 5.00 pounds are the same real price expressed two ways, so a vendor or feed switch multiplies or divides the series by exactly 100 with no error raised. Guard against it by recording the currency-and-denomination explicitly per feed at ingestion, and spot-checking a sample against a trusted reference price, rather than trusting the field label or inferring the unit from the magnitude alone -- both conventions produce numbers that look individually reasonable.`,
    python: `import pandas as pd
import numpy as np

# same underlying stock, two vendor conventions for the SAME real price
vendor_a = pd.Series([505.0, 508.0, 511.0], name="GBX_pence")    # pence
vendor_b = pd.Series([5.05, 5.08, 5.11], name="GBP_pounds")      # pounds
# both look individually plausible -- neither is "obviously" wrong on its own

ratio = vendor_a / vendor_b
print(ratio.round(1).tolist())     # [100.0, 100.0, 100.0] -- the tell

# guard: after any merge, flag any name whose implied cross-vendor ratio
# sits suspiciously close to a round power of ten, not just far from 1.0
def flag_unit_mismatch(a: pd.Series, b: pd.Series, tol: float = 0.02) -> pd.Series:
    r = a / b
    nearest_pow10 = 10 ** np.round(np.log10(r.replace(0, np.nan)))
    return (r - nearest_pow10).abs() / nearest_pow10 < tol

suspect = flag_unit_mismatch(vendor_a, vendor_b)
print(suspect.tolist())            # [True, True, True]`,
    trap: `Assuming any dividend or fundamental field in a UK dataset shares the same denomination as the price field just because they come from the same vendor file. Dividends are frequently reported in GBP even when the price series in the same table is quoted in GBX, so a naive dividend yield -- dividend divided by price -- is off by a factor of 100 unless each field's denomination is checked independently rather than assumed to match its neighbor.`,
    followUp: `Your merge validation from an earlier card checks that matched prices agree within a small relative tolerance. Would that check alone have caught this 100x error, or does it need a specific additional test aimed at round powers of ten?`,
  },
  {
    id: "qr-cleaning-20260913-adjustment-convention-switch",
    module: "cleaning",
    title: "A vendor silently switches from split-adjusted to raw prices partway through history",
    difficulty: "hard",
    question: `You're building a 10-year daily price history for a stock from one vendor's flat file. Sanity-checking it, you find three price halvings that line up exactly with real historical splits in your reference table -- except a fourth halving, on a date with no matching entry in that table at all. What's the likely explanation, and how do you confirm it before deciding how to handle it?`,
    thinking: `Resist the instinct to treat this as "the reference table is missing a split" and patch it -- that's the least likely explanation and the most dangerous one to act on first, since it means editing your ground truth based on one vendor's file. A far more common cause is an operational seam inside the vendor's own history: their pricing convention changed at some vintage cutover date (e.g. older history delivered split-adjusted, newer history delivered as-traded raw, or vice versa), and gluing the two segments together produces a price ratio that LOOKS exactly like a real split even though nothing corporate happened. The tell is that the ratio is suspiciously round (2.0, 3.0, 1.5) with zero supporting evidence anywhere else -- no reference-table entry, and if you check, the date often lines up with a known file-format or history-vintage boundary the vendor documents in a changelog. Cross-check against an independently sourced vendor or corporate-actions feed before touching anything.`,
    answer: `The phantom halving usually isn't a real split at all -- it's the seam where the vendor's file switches between two different pricing conventions (split-adjusted vs raw/as-traded) at some history-vintage cutover, which mimics a split-sized price jump with no matching corporate action anywhere. Confirm it by checking that the ratio is suspiciously round with zero corroborating evidence in an independently maintained corporate-actions source, and by checking whether the date lines up with a documented vendor file-format boundary. Never "fix" this by adding a phantom split to your reference table just to match one vendor's file.`,
    python: `import pandas as pd
import numpy as np

prices = pd.DataFrame({
    "date": pd.to_datetime(["2016-06-01", "2018-01-02", "2020-03-02", "2022-01-03"]),
    "close": [200.0, 100.0, 50.0, 25.0],   # each date is the day AFTER a price halving
})
known_splits = pd.DataFrame({
    "date": pd.to_datetime(["2016-06-01", "2018-01-02", "2022-01-03"]),  # 2020 missing on purpose
    "ratio": [2.0, 2.0, 2.0],
})

prev_close = pd.Series([400.0, 200.0, 100.0, 50.0], index=prices.index)
prices["ratio"] = prev_close / prices["close"]

# a genuine split shows up as a clean, near-integer ratio (2.0, 3.0, 1.5 ...)
is_split_like = np.isclose(prices["ratio"], prices["ratio"].round(), atol=0.02)

# the giveaway: a split-like ratio with NO matching row in the
# independently maintained corporate-actions reference table
unexplained = prices.loc[is_split_like & ~prices["date"].isin(known_splits["date"])]
print(unexplained[["date", "ratio"]])   # -> 2020-03-02, ratio 2.0: the vendor seam`,
    trap: `Trusting your own corporate-actions reference table so little that you "fix" the price series to match the unexplained ratio, assuming the table simply missed a real split. If the true cause is the vendor's adjustment convention flipping mid-file, patching around it hides a systemic issue that will silently recur at every other name whose history crosses the same vendor cutover date.`,
    followUp: `The same cutover date shows up as a suspicious "split" in dozens of unrelated tickers at once. Does that change your diagnosis, and how quickly should it change what you do with the whole vendor's file rather than patching one name at a time?`,
  },
  {
    id: "qr-cleaning-20260914-reverse-split-detection",
    module: "cleaning",
    title: "Reverse stock splits: telling a 1-for-10 consolidation from a genuine 90% crash",
    difficulty: "core",
    question: `A small-cap name's raw (unadjusted) closing price jumps from $2.10 to $21.40 overnight with no earnings, news, or halt -- and the very next day it resumes trading normally. Your corporate-actions feed hasn't flagged anything for this ticker. Is this a data error, a real 10x rally, or something else, and how do you confirm it programmatically?`,
    thinking: `A reverse split (consolidation) multiplies the share price by the inverse of the split ratio and divides share count by the same ratio, so it looks EXACTLY like a huge one-day jump in raw price data if you only look at price -- there's no return-magnitude threshold that distinguishes it from real news, because by construction the total dollar value held is unchanged. The tell is a second series moving in exact lockstep: shares outstanding (or volume, as a rough proxy) should jump by very close to the same ratio in the opposite direction on the same day, and market cap (price times shares) should be essentially continuous across the event, while a real 10x rally leaves market cap itself jumping 10x. So the check isn't "is this return too big to be real" -- big real returns exist -- it's "does market cap show a discontinuity here, or only price does."`,
    answer: `Reverse splits multiply price by the inverse ratio and divide shares outstanding by the same ratio, so market cap is continuous across the event even though raw price jumps 10x -- that's the diagnostic. Pull shares outstanding (or, failing that, a volume level-shift) for the same date; if it moved by very close to the reciprocal ratio in the opposite direction, it's a missed corporate action to backfill into your adjustment factors, not a real price move. A genuine 10x rally would show a genuine 10x jump in market cap too.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": pd.date_range("2026-09-10", periods=4, freq="D"),
    "close": [2.05, 2.10, 21.40, 21.60],
    "shares_out": [50_000_000, 50_000_000, 5_000_000, 5_000_000],
})
df["mkt_cap"] = df["close"] * df["shares_out"]

# a same-day price jump with an inverse jump in shares outstanding,
# leaving market cap roughly continuous, is the reverse-split signature
df["price_ratio"] = df["close"] / df["close"].shift(1)
df["shares_ratio"] = df["shares_out"] / df["shares_out"].shift(1)
df["likely_reverse_split"] = (
    (df["price_ratio"] > 3) & (df["shares_ratio"] < 1 / 3)
)
print(df[["date", "close", "mkt_cap", "likely_reverse_split"]])`,
    trap: `Flagging this purely on return magnitude (e.g. "an absolute return above 50% is suspicious") and either dropping the row as a bad tick or, worse, winsorizing it away. Both destroy the true price level going forward -- every subsequent raw price is now off by the split ratio until it's properly adjusted, not just the one flagged day.`,
    followUp: `Your feed backfills the correct split ratio a week later. What does that mean for any features or signals you already computed off the unadjusted price during that week?`,
  },
  {
    id: "qr-cleaning-20260915-exchange-suffix-normalization",
    module: "cleaning",
    title: "Exchange suffix noise: AAPL vs AAPL.O vs AAPL.OQ for the same stock",
    difficulty: "warmup",
    question: `You're joining a price feed that tags US-listed stocks as "AAPL.O" (Nasdaq) with a fundamentals vendor that just uses "AAPL", and a third feed that uses "AAPL.OQ". A naive merge on ticker returns almost no matches even though all three cover the same universe. What is actually going wrong, and how do you fix it durably rather than patching this one join?`,
    thinking: `Treat the low match rate itself as a diagnostic clue rather than a coverage problem -- if the underlying universes really didn't overlap, you wouldn't expect three well-established feeds to all cover the same large-cap names. Each vendor appends its own exchange or feed-source suffix as a formatting convention (.O for one system, .OQ for a Reuters-style feed), and none of that suffix is part of the security's actual identity -- it's vendor metadata riding along in the same string field as the ticker. A one-off string strip fixes today's symptom but leaves every future join needing the same hack, so the durable fix is a normalization step applied once, immediately at ingestion, that strips known suffix patterns into a clean base symbol -- or better, maps everything onto a permanent identifier that doesn't depend on any single vendor's suffix convention at all.`,
    answer: `Each vendor appends its own exchange or feed-source suffix (.O, .OQ) as a formatting convention, not as part of the security's identity, so a literal string match on the raw fields fails even though the underlying names line up. Fix it by normalizing every incoming ticker to a clean base symbol immediately at ingestion -- strip known suffix patterns via a lookup table of vendor conventions -- rather than patching each join separately, and prefer a permanent identifier (CUSIP, FIGI) as the true join key wherever one is available.`,
    python: `import pandas as pd
import re

feed_a = pd.DataFrame({"sym": ["AAPL.O", "MSFT.O"], "close": [185.6, 370.9]})
feed_b = pd.DataFrame({"sym": ["AAPL", "MSFT"], "sector": ["Tech", "Tech"]})
feed_c = pd.DataFrame({"sym": ["AAPL.OQ", "MSFT.OQ"], "eps": [1.64, 2.93]})

# known vendor suffix conventions -- extend this table as new feeds arrive
SUFFIX_PATTERN = re.compile(r"\\.(O|OQ|N|L)$")

def normalize_symbol(sym: str) -> str:
    return SUFFIX_PATTERN.sub("", sym)

for feed in (feed_a, feed_b, feed_c):
    feed["sym_clean"] = feed["sym"].map(normalize_symbol)

# now the three feeds join cleanly on the normalized key
merged = (feed_a.merge(feed_b, on="sym_clean")
                .merge(feed_c, on="sym_clean", suffixes=("", "_c")))
assert len(merged) == 2   # AAPL and MSFT both matched across all three feeds`,
    trap: `Fixing the join by manually stripping ".O" for this one merge, in this one script. The next new feed brings a different suffix convention and the same silent near-zero match rate recurs, because the fix lived in the join code instead of a shared, tested normalization function every ingestion path calls.`,
    followUp: `Two of your feeds both use plain "AAPL" with no suffix, but one of them is actually reporting an unrelated cross-listed instrument under the same four letters by coincidence. What does suffix normalization NOT protect you against here?`,
  },
  {
    id: "qr-cleaning-20260916-identifier-drift",
    module: "cleaning",
    title: "Identifier drift: when a CUSIP or ISIN gets reassigned mid-history",
    difficulty: "core",
    question: `You join ten years of fundamentals to price history using CUSIP as the key. A single stock's time series shows a clean price history but its fundamentals abruptly go missing for a three-year stretch in the middle, then reappear. Ticker and company name are unchanged throughout. What's the likely cause, and how do you confirm it?`,
    thinking: `Ticker staying stable rules out the usual delisting/relisting story, so look one level deeper at the identifier you actually joined on. CUSIPs are not permanent tags on a company -- they can be reissued when a company reincorporates, changes its par value, undergoes a reorganization, or even when a security is reissued after an administrative event, none of which necessarily change the ticker or the public-facing name. If your fundamentals vendor keys off the OLD CUSIP for the pre-event history and the NEW CUSIP for post-event history, while your price vendor happens to have kept using one consistent identifier (or you joined prices by ticker instead), the fundamentals join silently fails for every row tagged with the CUSIP your price table doesn't have -- no error, just an empty result for that stretch, which looks exactly like "this vendor didn't cover this stock for three years." The fix is to join through a security-master crosswalk that maps every historical CUSIP variant to one permanent internal id, not to trust any single vendor identifier as permanent.`,
    answer: `Most likely the security's CUSIP was reissued mid-history -- a reincorporation, par-value change, or reorganization can change the CUSIP without touching the ticker or company name. If the fundamentals feed uses the old CUSIP pre-event and the new one post-event while your join key doesn't span both, that stretch silently fails to match. Confirm by looking up the security's CUSIP history in a security master; fix by joining through a permanent internal id crosswalk that maps every historical CUSIP to the same entity, rather than trusting CUSIP itself as a stable key.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "cusip": ["037833AA", "037833AA", "037833BB", "037833BB"],  # CUSIP changed mid-history
    "date":  pd.to_datetime(["2015-12-31", "2016-12-31", "2020-12-31", "2021-12-31"]),
    "revenue": [1.0e9, 1.1e9, 1.6e9, 1.7e9],
})

prices = pd.DataFrame({
    "permno": [10001] * 4,   # a stable internal id, unaffected by the CUSIP change
    "cusip":  ["037833AA", "037833AA", "037833BB", "037833BB"],
    "date":   pd.to_datetime(["2015-12-31", "2016-12-31", "2020-12-31", "2021-12-31"]),
    "close":  [100.0, 105.0, 130.0, 140.0],
})

# crosswalk: every historical CUSIP variant maps to ONE permanent id
crosswalk = pd.DataFrame({
    "cusip":  ["037833AA", "037833BB"],
    "permno": [10001, 10001],
})

# join fundamentals through the crosswalk's permanent id, not raw CUSIP alone
fund_with_permno = fundamentals.merge(crosswalk, on="cusip", how="left")
merged = prices.merge(fund_with_permno, on=["permno", "date"], suffixes=("", "_fund"))

# a naive cusip-only join across a period spanning the switch would silently
# match nothing for whichever CUSIP variant is missing from either side
assert merged["revenue"].notna().all()`,
    trap: `Treating a zero-match stretch on a join key as "this vendor just doesn't cover this stock during those years" and moving on. The absence of an error, or even of an obviously wrong value, is exactly what makes identifier drift so easy to miss -- it looks identical to a genuine coverage gap unless you specifically check the identifier's own history.`,
    followUp: `Your security master itself has two different permanent ids for the same company because two data vendors' master files were merged without reconciling identifiers. What test would catch that kind of duplication before it silently double-counts a position?`,
  },
  {
    id: "qr-cleaning-20260917-phantom-trading-day",
    module: "cleaning",
    title: "A phantom trading day: when your price file and the exchange calendar disagree",
    difficulty: "warmup",
    question: `A daily price file has a row for a date the exchange was actually closed, for an unscheduled event like a national day of mourning. That row's close price is identical to the prior day's close. How do you detect this kind of phantom row, and why is it worse than an ordinary missing date?`,
    thinking: `Frame this as a data validation check, not a return-shape check. Cross-reference every date in your price file against an authoritative trading calendar -- a maintained calendar library, not a hardcoded holiday list, since unscheduled closures aren't on any fixed schedule. A phantom row is dangerous precisely because it does NOT look missing: it's a fully-formed row with a plausible flat price, indistinguishable at a glance from a genuinely quiet trading day. If you don't catch it, it silently inserts a fake zero-return trading day into your series, understating realized volatility for that window and throwing off anything that counts trading days. If you try to catch it by filtering exact-zero returns instead, you'd also discard every real flat-price day and still miss a phantom row where the vendor's forward-fill happened to introduce a tiny nonzero rounding difference.`,
    answer: `Cross-reference your price file's dates against an authoritative trading calendar -- a maintained library, not a hardcoded list -- and flag any row on a date the exchange was actually closed. This is worse than an ordinary missing date because it doesn't look missing: it's a fully-formed row with a plausible flat price, so it silently inserts a fake zero-return trading day that understates realized volatility, instead of loudly showing up as a gap you'd notice and have to handle explicitly.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05"]),
    "close": [185.6, 186.0, 186.0, 187.2],   # 01-04 is a flat repeat -- suspicious
})

# authoritative calendar says the exchange was closed 01-04 for an
# unscheduled event -- this is NOT the same as "not yet in date_range"
actual_trading_days = pd.to_datetime(["2024-01-02", "2024-01-03", "2024-01-05"])

phantom_mask = ~prices["date"].isin(actual_trading_days)
print(prices[phantom_mask])   # the 01-04 row: exists in the file, exchange never opened

# fix: drop the phantom row rather than treating it as a real zero-return day
clean = prices[~phantom_mask].reset_index(drop=True)
returns = clean["close"].pct_change()
print(returns)   # no fake 0.0 return wedged between 01-03 and 01-05`,
    trap: `Filtering out rows with exactly 0.0 return to try to catch this. That discards every genuine flat-price trading day too, and still misses a phantom row where the vendor's forward-fill introduced a tiny nonzero rounding difference instead of an exact repeat.`,
    followUp: `Your price file passes the calendar check for phantom dates, but the volume column shows a nonzero value on that same phantom date. What does that tell you, and does it change what you'd assume happened?`,
  },
  {
    id: "qr-cleaning-20260918-mad-outlier",
    module: "cleaning",
    title: "MAD-based outlier detection for fat-tailed return data",
    difficulty: "core",
    question: `You want to flag outlier daily returns in a cleaning pipeline before they feed a covariance estimate. A teammate proposes flagging anything more than 3 standard deviations from the mean. Why might that underperform on real return data, and what would you use instead?`,
    thinking: `The z-score rule bakes in an assumption: that the mean and standard deviation themselves are trustworthy, robust summaries of the data. But both the sample mean and the sample standard deviation are heavily influenced by the very outliers you're trying to detect -- a handful of huge return days inflates the standard deviation, which then raises the threshold and makes those same outliers, and genuinely moderate ones, harder to catch. This is outlier detection bootstrapping its own problem: your yardstick is contaminated by what you're measuring with it. The median absolute deviation swaps in a pair of statistics that barely move when you add a few extreme points -- the median itself is robust, and the median of absolute deviations from that median inherits the same robustness. A modified z-score built from MAD, scaled by a constant (0.6745) chosen so it agrees with the standard z-score under a normal distribution, gives a threshold that doesn't inflate itself away from the outliers.`,
    answer: `A 3-sigma rule uses the sample mean and standard deviation, both of which the outliers themselves distort -- a few huge return days inflate the standard deviation and can make the rule too permissive right when it should be strict. Median absolute deviation (MAD) uses the median and the median of absolute deviations from it, both far more robust to a handful of extreme points. Compute a modified z-score as 0.6745 times (x minus median) over MAD, and flag anything beyond roughly 3.5 in absolute value -- that constant calibrates MAD to match a normal-distribution standard deviation, so the threshold stays interpretable.`,
    python: `import pandas as pd
import numpy as np

rets = pd.Series([0.01, -0.02, 0.015, 0.008, -0.011, 0.35, 0.009, -0.006])
# 0.35 is a clear fat-finger or data error next to daily returns near 1-2%

# naive 3-sigma: mean and std are both dragged toward the outlier
mean, std = rets.mean(), rets.std()
naive_flag = (rets - mean).abs() > 3 * std

# MAD-based modified z-score: robust center and spread
median = rets.median()
mad = (rets - median).abs().median()
modified_z = 0.6745 * (rets - median) / mad   # 0.6745 calibrates to normal-std scale
mad_flag = modified_z.abs() > 3.5

print(naive_flag.sum(), mad_flag.sum())   # MAD typically flags the outlier more reliably`,
    trap: `Applying the same 3-sigma or MAD threshold uniformly across very different assets or regimes -- a threshold calibrated on a calm large-cap return series flags nearly every day of a high-volatility small-cap or crisis period as an outlier, when those days are the genuine signal, not noise to be cleaned away.`,
    followUp: `MAD can itself be exactly zero if more than half your recent returns are identically flat (e.g. a thinly traded stock printing the same stale price repeatedly). What does that do to the modified z-score, and how would you guard against it?`,
  },
  {
    id: "qr-cleaning-20260919-adr-ratio",
    module: "cleaning",
    title: "ADR ratio adjustment for a foreign-listed stock",
    difficulty: "core",
    question: `You're building a global panel and pull in Toyota via its NYSE-listed ADR (American Depositary Receipt) ticker TM, planning to treat its price and volume like any US stock. A colleague warns the raw ADR price and volume aren't directly comparable to the Tokyo-listed ordinary shares. What's the issue, and how do you adjust for it?`,
    thinking: `Remember what an ADR actually is: a US-traded certificate representing a fixed ratio of the foreign ordinary shares held in custody -- for Toyota that ratio is 4 ordinary shares per ADR, and ratios differ wildly by company and can change over time via a ratio adjustment, economically like a split. If you compare TM's ADR price directly to another US stock's price, or compute market cap using the ADR share count without converting, you're implicitly assuming a 1:1 ratio that doesn't hold. The volume you see on the ADR is also only the US-traded volume, a fraction of the security's true global liquidity, so an ADV-based capacity or impact estimate built from ADR volume alone understates true liquidity if the home-market listing could also be accessed. The fix: pull the deposit ratio from the depositary bank or a security master, divide ADR price by the ratio to get an ordinary-share-equivalent price, and be explicit that ADR volume alone is a floor, not the total, on tradable liquidity.`,
    answer: `An ADR represents a fixed ratio of foreign ordinary shares -- for TM, 1 ADR equals 4 ordinary shares -- and that ratio can itself be adjusted over time like a split. To make the price comparable to ordinary-share terms, divide the ADR price by the deposit ratio; don't compare raw ADR prices across companies or assume market cap follows directly from ADR share count without applying the ratio. Also treat ADR-only volume as a lower bound on true liquidity, since it excludes trading in the underlying home-market shares.`,
    python: `import pandas as pd

adr = pd.DataFrame({
    "date": pd.to_datetime(["2026-09-15", "2026-09-16", "2026-09-17"]),
    "ticker": "TM",
    "adr_close": [198.40, 199.10, 197.80],
    "adr_volume": [1_200_000, 980_000, 1_050_000],
})

# deposit ratio: how many ordinary shares back ONE ADR -- from the
# depositary bank / security master, NOT assumed to be 1:1
DEPOSIT_RATIO = 4.0   # 1 TM ADR = 4 Toyota ordinary shares

# ordinary-share-equivalent price -- what you'd compare against the
# Tokyo-listed price, or use for a global market-cap rollup
adr["ordinary_equiv_price"] = adr["adr_close"] / DEPOSIT_RATIO

# ADR volume is US-listing volume ONLY -- a floor on true liquidity,
# not the full picture if the underlying trades much more heavily at home
adr["adr_volume_is_partial_liquidity"] = True

# a ratio change (like a split) shows up as a step change in this factor;
# treat DEPOSIT_RATIO as time-varying, joined by date, just like a
# split-adjustment factor elsewhere in the pipeline`,
    trap: `Computing a company's market cap as ADR price times ADR shares outstanding, when "ADR shares outstanding" in a vendor feed sometimes already means ordinary-share-equivalent and sometimes means literal ADR count -- silently off by the deposit ratio (4x for Toyota) depending on which convention the field actually uses, with no type error to catch it.`,
    followUp: `The deposit ratio for a different ADR changes from 1:2 to 1:1 next month (a ratio adjustment). What does that do to the ADR's own price series and returns if you don't adjust for it, and how is this the exact same problem as an unflagged stock split?`,
  },
  {
    id: "qr-cleaning-20260920-stale-price-detection",
    module: "cleaning",
    title: "Detecting stale/frozen prices in an illiquid feed",
    difficulty: "warmup",
    question: `A small-cap ticker's daily close repeats the identical value (to the cent) for 11 straight trading days, then jumps 4%. Reported volume is nonzero every day. Is this a real flat period, a data feed bug, or something else -- and what quick check separates the possibilities?`,
    thinking: `Start from the base rate: a genuinely liquid name printing the exact same close to the penny for 11 sessions in a row is astronomically unlikely by chance, so treat the repetition itself as the anomaly, not the jump that follows it. Nonzero volume doesn't rule out a stale feed -- volume and price can come from different pipeline stages, and a vendor can keep echoing yesterday's last-good print while volume updates normally from a separate trade-tape source. The fast check: look at the spread between price fields (open vs close, or high vs low) on those days -- if high equals low equals open equals close for all 11 days, that's a frozen quote, not eleven days of literally no trading. Cross-reference against a second vendor or the raw tick tape if you have one; if it disagrees, you've confirmed staleness, and the 4% jump is just the feed finally catching up, not a real one-day move.`,
    answer: `Nonzero volume with an identical close for 11 days is very unlikely to be genuine -- check whether high, low, open, and close all collapse to the same value on those days, the signature of a frozen quote being echoed while volume updates from a separate feed. Cross-check against a second vendor or raw ticks; if confirmed stale, the 4% jump is the feed catching up, not a real return, and those 11 days should be flagged or excluded, not treated as literal zero-volatility.`,
    python: `import pandas as pd

df = df.sort_values(["ticker", "date"])

# flag exact repeats: unchanged close AND zero intraday range is the
# signature of a frozen quote, not eleven days of genuinely no trading
df["unchanged"] = df.groupby("ticker")["close"].diff().eq(0)
df["flat_range"] = (df["high"] == df["low"]) & (df["low"] == df["close"])
df["stale_candidate"] = df["unchanged"] & df["flat_range"]

# run-length of consecutive stale days per ticker, so a single
# coincidental repeat (which happens sometimes) doesn't get flagged
# but a long frozen streak does
streak_id = (~df["stale_candidate"]).groupby(df["ticker"]).cumsum()
df["stale_run_len"] = df.groupby(["ticker", streak_id])["stale_candidate"].cumsum()

suspect = df[df["stale_run_len"] >= 5]  # 5+ consecutive flat days: investigate
print(suspect[["ticker", "date", "close", "volume", "stale_run_len"]])`,
    trap: `Treating "volume was nonzero" as proof the price is real. Volume and last-price often come from different parts of a vendor's pipeline, so a stalled quote feed paired with a live trade-tape volume feed is a completely normal failure mode, not a contradiction that should make you trust the price.`,
    followUp: `You confirm the 11-day streak is a genuine stale feed. Your return series now has 11 computed returns of exactly 0.0 followed by one +4% day. What does leaving this uncorrected do to a volatility estimate, and to a momentum feature built on trailing returns?`,
  },
  {
    id: "qr-cleaning-20260921-trade-bust-retroactive-cancel",
    module: "cleaning",
    title: "Trade busts: an exchange retroactively cancels a print you already ingested",
    difficulty: "core",
    question: `Three minutes after ingesting a print of $2.10 on a stock that had been trading around $45, you see a retroactive "trade bust" message from the exchange cancelling that exact print. Your tick database already has it, and any feature computed off that minute's bar (VWAP, high/low, realized vol) is now built on a trade that officially never happened. What do you do?`,
    thinking: `A trade bust means the exchange itself has decided this print is not part of the official record -- it's not an outlier for you to judge with a statistical rule, it's an authoritative retraction, so it should be treated categorically differently from a fat-finger price you detect heuristically. The trap is timing: the bust message arrives AFTER you've already computed and possibly published features off that bar, so a real pipeline needs a mechanism to retroactively revise anything downstream of a busted trade, not just filter it out of future queries. That means storing raw prints with an explicit busted/cancelled flag (never physically deleting history, since "what did the tape look like at the time" still matters for latency-sensitive replay) and re-running any dependent bar or feature computation once a bust is confirmed, with a clear policy for what to do with anything already shipped downstream before the revision landed.`,
    answer: `Treat a trade bust as an authoritative retraction, not a statistical outlier judgment call -- flag the print as cancelled rather than deleting it (you may still need to know what the tape showed in real time), then recompute any bar, VWAP, or feature that included it. Because busts arrive after the fact, the real requirement is a revision mechanism: anything already computed or published off that minute needs to be reissued once the bust is confirmed, not silently left stale.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "ts": pd.to_datetime(["2026-01-05 09:31:00", "2026-01-05 09:31:15", "2026-01-05 09:31:40"]),
    "price": [45.10, 2.10, 45.15],
    "size": [200, 500, 150],
    "busted": [False, False, False],
})

bust_ids = ticks.index[ticks["price"].eq(2.10)]
ticks.loc[bust_ids, "busted"] = True   # flag, don't delete -- keep the audit trail

# recompute the minute's VWAP using only non-busted prints
clean = ticks[~ticks["busted"]]
minute_vwap = (clean["price"] * clean["size"]).sum() / clean["size"].sum()
print(round(minute_vwap, 4))

# anything cached before the bust arrived (e.g. an earlier VWAP that
# included the $2.10 print) must be recomputed, not just future queries fixed
stale_vwap = (ticks["price"] * ticks["size"]).sum() / ticks["size"].sum()
print("stale vs corrected:", round(stale_vwap, 4), round(minute_vwap, 4))`,
    trap: `Filtering out the busted print from future queries but not revising anything already computed or shipped before the bust message arrived. A minute bar, an OHLC candle, or a realized-vol feature calculated in the gap between the bad print and the bust notification stays permanently wrong unless there's an explicit reprocessing step.`,
    followUp: `A bust arrives four days later, after that price has already fed into a daily close, a return, and three rolling features built off that return. How far back does the revision need to propagate, and is there a point where reprocessing isn't worth it?`,
  },
  {
    id: "qr-cleaning-20260923-missing-dividend-total-return-gap",
    module: "cleaning",
    title: "A total-return series with a price drop but no matching dividend record",
    difficulty: "core",
    question: `You reconstruct total-return series by adding back each day's dividend to the raw price return. For one stock, you notice a single day with a sharp negative raw-price return that doesn't correspond to any row in your dividends table, and the total-return series shows a permanent, uncorrected drop from that day onward. What's the likely cause, and how do you catch this systematically instead of one ticker at a time?`,
    thinking: `A price drop on the ex-date with no offsetting dividend entry means your adjustment pipeline has exactly the failure mode it exists to prevent: the dividends table is missing a row, so the total-return series inherits a real cash distribution as if it were a genuine capital loss, and every subsequent day compounds off that wrong base permanently. The fact that it's permanent rather than self-correcting is the tell -- a data glitch that reverts the next day looks like a spike, not a level shift. To catch this at scale rather than by eyeballing one chart, compare independently: any daily raw-price return below some threshold (say -3%) that ISN'T matched by a same-day dividends-table entry is a candidate for a missing record, and conversely any dividends-table entry with no matching price drop suggests a stale or wrong ex-date. Cross-checking two independently-sourced signals against each other, rather than trusting either alone, is the general pattern for corporate-action data QA.`,
    answer: `The dividends table is almost certainly missing that ex-date's row, so the adjustment pipeline books a real cash distribution as a permanent capital loss in the total-return series -- the giveaway is that the drop never reverts, unlike a transient bad tick. Catch this systematically by flagging every day where the raw-price return crosses a threshold (e.g. below -3%) with no matching same-day entry in the dividends table, and cross-checking in the other direction too: a dividend record with no corresponding price drop suggests a wrong or stale ex-date.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.date_range("2026-02-01", periods=5, freq="D"),
    "raw_return": [0.004, -0.031, 0.002, -0.001, 0.006],
})
dividends = pd.DataFrame({
    "date": pd.to_datetime(["2026-02-04"]),   # missing the 2026-02-02 entry
    "div_per_share": [0.30],
})

merged = prices.merge(dividends, on="date", how="left")

THRESHOLD = -0.03
suspect = merged[(merged["raw_return"] < THRESHOLD) & merged["div_per_share"].isna()]
print(suspect)   # flags 2026-02-02: a sharp drop with no matching dividend row

# the reverse check: a dividend logged with no matching price move at all
no_matching_drop = merged[merged["div_per_share"].notna() & (merged["raw_return"] > -0.005)]
print(no_matching_drop)`,
    trap: `Fixing the total-return series for the one ticker you happened to notice, without re-running the threshold-vs-dividends cross-check across the whole universe. Missing dividend rows are a vendor feed gap, not a one-off typo, so the same failure is almost always present in other names on other dates.`,
    followUp: `Some of these "unmatched drops" turn out to be real: a stock genuinely fell 4% on bad earnings the same week a small dividend also went ex, and your threshold check can't tell the two apart from the return alone. What additional signal would separate a real capital-loss day from a missing-dividend day?`,
  },
  {
    id: "qr-cleaning-20260924-duplicate-rows-vendor-backfill-overlap",
    module: "cleaning",
    title: "Duplicate rows from overlapping vendor backfill date ranges",
    difficulty: "warmup",
    question: `Every night your pipeline pulls the vendor's "last 10 trading days" price file to catch any late corrections to recent prints, then appends it to your historical price table. After a few weeks you notice duplicate (ticker, date) rows in the table, and worse, sometimes the duplicate has a different close price than the earlier one for the same day. What's going on and how do you handle it?`,
    thinking: `The overlapping pull window is doing exactly what you asked -- re-delivering the last 10 days every night means 9 of those 10 days were already in your table from a prior run, so a naive append duplicates every row that didn't change AND captures every row the vendor silently revised. The different-close-same-day case is the important one: it isn't a bug, it's the vendor's correction mechanism, and your pipeline's append-only design has no way to distinguish an accidental duplicate from a legitimate correction that should overwrite the old value. The fix isn't to shrink the pull window, since that just makes corrections arrive later or not at all -- it's to treat ingestion as an upsert keyed on (ticker, date), keeping the last-ingested row for each key, which requires stamping a load timestamp so "last" is well defined instead of relying on file order.`,
    answer: `The overlapping pull window is a feature, not a bug -- it's how late corrections reach you -- but a naive append can't tell an unrevised duplicate from a genuine restatement. Fix it at ingestion: stamp each row with a load timestamp, then drop_duplicates on (ticker, date) with keep='last' after sorting by load timestamp, so the most recently ingested value always wins and corrections actually take effect instead of coexisting with the stale row.`,
    python: `import pandas as pd

# two nightly pulls, the second one carries a correction to 01-16's close
pull_day1 = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"], "date": ["2024-01-15", "2024-01-16"],
    "close": [185.0, 186.0], "loaded_at": pd.Timestamp("2024-01-17 02:00"),
})
pull_day2 = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"], "date": ["2024-01-16", "2024-01-17"],
    "close": [186.4, 188.0], "loaded_at": pd.Timestamp("2024-01-18 02:00"),
})

history = pd.concat([pull_day1, pull_day2], ignore_index=True)

# sort by load time so "last" is well defined, then keep the newest
# ingested row per (ticker, date) -- the corrected 186.4 close wins
clean = (
    history.sort_values("loaded_at")
    .drop_duplicates(subset=["ticker", "date"], keep="last")
    .sort_values("date")
)
print(clean[["date", "close"]])`,
    trap: `Deduplicating with keep='first' (or no explicit sort at all, relying on concat's row order) because it happens to work in a quick test. It silently keeps the stale value on any day the vendor actually revised, which is the one case this whole overlapping-pull design exists to handle -- the bug only shows up as a quiet accuracy problem, never an error.`,
    followUp: `A downstream consumer now asks for both the point-in-time value you believed on a given date, and the latest revised value. Does keeping only the "last" row per (ticker, date) destroy information you need for the first use case?`,
  },
  {
    id: "qr-cleaning-20260925-stock-for-stock-merger",
    module: "cleaning",
    title: "Stock-for-stock merger: splicing two price histories together",
    difficulty: "hard",
    question: `Company A acquires Company B in an all-stock deal: each B share converts to 0.6 shares of A at the close of the deal. B stops trading; A continues under its own ticker. Your database still has a row for "B" whose price history simply ends on the deal-close date. How should B's history be handled for a backtest that held B going into the deal, and what's the usual wrong way this gets modeled?`,
    thinking: `Resist reaching for the delisting playbook by reflex, because this isn't that. An involuntary delisting (bankruptcy, non-compliance) really does end the holder's economic interest, so a punitive terminal return is the honest model. But a stock-for-stock merger is the opposite: the holder received real, continuing value -- shares of A -- so treating B as "exit at last price, done" discards a position that is still very much alive, just wearing a different ticker. The right model is structurally identical to the spin-off splice from earlier in this module, run in reverse: from the deal-close date forward, B's position converts into 0.6 units of A per B share, and B's "effective" continuing return is A's return, scaled by the exchange ratio for level (not for the return itself, which A's own percentage return already captures). A backtest that just zeroes B out at the close price, or worse applies a delisting-style punitive default, understates the true continuing performance of every acquired name -- concentrated exactly in cases where the acquisition later worked out well for A's shareholders.`,
    answer: `The wrong way is the reflex delisting treatment -- exit at last price, or a punitive default return -- which discards a real, continuing position, since the holder actually received A shares worth real money. The right way is a splice, mechanically the same as a spin-off's continuing leg run in reverse: from the deal-close date onward, retire the B position and replace it with 0.6 shares of A per B share held, so B's post-deal price series is A's price series scaled by the exchange ratio, and B's post-deal RETURN series is simply A's own return series.`,
    python: `import pandas as pd

# b_px: B's price history, ends at the deal-close date
# a_px: A's price history, continues before and after the deal
exchange_ratio = 0.6
deal_close = pd.Timestamp("2026-05-15")

b_px = pd.Series([40.0, 40.2, 40.5], index=pd.to_datetime(
    ["2026-05-13", "2026-05-14", "2026-05-15"]))
a_px = pd.Series([67.0, 67.5, 67.8, 68.5, 69.0], index=pd.to_datetime(
    ["2026-05-13", "2026-05-14", "2026-05-15", "2026-05-18", "2026-05-19"]))

# WRONG: treat B like a normal delisting -- position just vanishes
wrong_last_return = 0.0   # "exit at last price, nothing more happens"

# RIGHT: splice B's continuing leg onto A, scaled by the exchange ratio.
# B's post-deal EFFECTIVE price is what 0.6 shares of A are worth;
# B's post-deal RETURN is exactly A's own return (the ratio is constant,
# so it cancels out of a percentage-change calculation after the splice)
a_after = a_px.loc[a_px.index > deal_close]
b_effective_px = pd.concat([b_px, exchange_ratio * a_after])
b_spliced_return = b_effective_px.pct_change()

print(b_spliced_return.tail(3))
# post-deal returns equal A's own pct_change -- the continuing position
# is now correctly captured instead of silently ending at the deal close`,
    trap: `Applying the "-30% unknown involuntary delisting" punitive default (from earlier in this module) to a stock-for-stock merger. Mergers are precisely the benign bucket that default was designed to exclude -- consideration was received -- so slapping a punitive terminal return on a merger overstates losses exactly on the acquisitions that were value-accretive to B's shareholders.`,
    followUp: `The deal is actually cash-and-stock: 0.4 shares of A plus 10 dollars cash per B share. How does the splice formula change to account for the cash leg, and does the cash get reinvested into the book or treated as a withdrawal?`,
  },
  {
    id: "qr-cleaning-20260926-dark-pool-volume",
    module: "cleaning",
    title: "Dark-pool prints inflating consolidated volume without moving price",
    difficulty: "core",
    question: `You notice a stock's daily volume spikes 3x on a day with no news and no unusual intraday price range or spread widening. Looking closer, the consolidated tape shows a single large print reported well after it actually executed, tagged with an off-exchange sale condition. What's going on, and why does it matter for a liquidity feature built from raw consolidated volume?`,
    thinking: `The consolidated tape is not "one exchange's order book," it's a legally mandated aggregation of every venue that's allowed to report trades in that name -- lit exchanges, but also alternative trading systems (dark pools) and broker-dealer internalization, plus negotiated block trades crossed away from the public book entirely. A large block negotiated off-exchange between two institutions prints to the tape (often with a reporting delay, and tagged with a sale-condition code marking it as such) without ever touching the visible order book, so it moves the day's volume total without moving the price and without reflecting any liquidity you could actually have traded against in real time. A feature that treats every consolidated share as equally "available" liquidity -- an ADV-based position cap, a participation-rate execution model, a naive volume-weighted signal -- silently overstates true tradable liquidity on days when a chunk of that volume was a privately negotiated block that happened to print through the public tape.`,
    answer: `The spike is a block trade or dark-pool print reported to the consolidated tape under an off-exchange sale condition -- real reported volume, but negotiated privately and not reflective of order-book liquidity, so it inflates the day's volume total without moving price or spreads. Filter or flag trades by their sale-condition code before treating consolidated volume as a liquidity proxy: an ADV-based capacity or position-sizing feature built from unfiltered consolidated volume overstates how much you could actually have traded against on the lit book that day.`,
    trap: `Building a "percent of ADV" position cap directly off raw consolidated volume with no sale-condition filtering. The cap quietly loosens on any day with a large block print, letting the sizing model believe more liquidity was available than anything you could have executed against in real time -- the exact days a naive capacity model is most likely to be wrong.`,
    followUp: `The same stock later shows the opposite problem: a multi-day gap where lit-exchange volume looks abnormally thin relative to its trailing average, even though nothing else changed. What upstream data issue -- distinct from a block print -- would you check for first?`,
  },
  {
    id: "qr-cleaning-20260927-bankruptcy-price-to-zero",
    module: "cleaning",
    title: "A stock goes to literal zero after Chapter 11 -- what breaks and how do you handle it",
    difficulty: "hard",
    question: `A company you hold files for bankruptcy and its shares are cancelled; the vendor feed shows the price going to exactly 0.00 and then the ticker disappears. Walk through what this does to your log-return calculation and your delisting-return convention, and how you would handle it so the event doesn't silently corrupt a rolling feature built from log prices.`,
    thinking: `Trace the arithmetic first: a log return is log of today's price over yesterday's price, and log of zero is negative infinity -- one bankrupt name can inject an inf into a return column, and any downstream aggregate touching that cell (a rolling mean, a rolling std, a cross-sectional z-score on that date) silently becomes NaN or inf and can poison OTHER tickers' rows if the computation is done as a matrix operation rather than strictly per column. The fix is not mathematical, it is a labeling decision made up front: cap the terminal return at the delisting-return convention your desk uses -- often exactly -100%, sometimes a small recovery-value estimate if the equity retains any liquidation value -- and then treat that date as the position's LAST day in the panel, not a day to keep forward-filling or rolling through. Critically, a rolling window feature computed AFTER that date must not include the zero price in its lookback for other purposes (like a moving average used for a signal), because the zero is an accounting artifact of the wind-down, not a real trading price the rest of the window should treat as continuous with prior prices.`,
    answer: `log(0) is negative infinity, so a literal zero price turns that one return into inf and can propagate NaN/inf into any rolling or cross-sectional computation that touches the same row. Handle it by convention, not by leaving the raw zero in the return series: apply your desk's delisting-return rule (commonly -100%, or a recovery-value estimate if there's residual value) on the terminal date, then drop the ticker from the panel going forward rather than letting later rolling windows walk across the zero. The zero price itself should never enter a log-return calculation directly.`,
    python: `import pandas as pd
import numpy as np

# px: wide price panel, date index x ticker columns.
# A bankrupt ticker's price hits exactly 0.0 on its last date,
# then the vendor stops reporting it (column goes all-NaN after).

log_ret = np.log(px / px.shift(1))
# Right where the price hits 0.0: log(0/prev_price) = -inf.
# Anything computed off this column (rolling mean, rolling std,
# a cross-sectional z-score using this date's row) now carries
# an inf that silently degrades to NaN the moment it touches an
# aggregate -- a single bankrupt name can corrupt OTHER tickers'
# stats if the z-score is computed with a matrix op that isn't
# careful about which axis the inf lives on.

# Fix: replace the terminal transition with an explicit
# DELISTING RETURN convention instead of trusting the raw price.
delisting_return = -1.0    # -100%, the standard convention;
                            # use a small recovery estimate instead
                            # if the equity retained liquidation value

is_terminal = px.shift(-1).isna() & px.notna() & (px == 0.0)
log_ret = log_ret.mask(is_terminal, np.log1p(delisting_return))
# np.log1p(-1.0) is still -inf by construction (total wipeout is a
# real -100% log return) -- the point isn't to hide the -inf, it's
# to make it an INTENDED, single, terminal value instead of an
# accidental one produced by naive division, and to make sure nothing
# downstream keeps rolling a window across it as if trading continued.

# After the terminal date, drop the name from the live panel --
# a rolling(21).mean() computed on this column post-delisting is
# operating on stale/absent data, not a tradable price series.`,
    trap: `Silently forward-filling the zero price (or the last NaN) so the column "looks continuous" for a rolling window computation. That either drags a phantom -100% return into a later date it didn't actually happen on, or freezes the return at 0% forever, both of which misstate the position's actual realized loss and can make a strategy's drawdown curve understate the true damage from a name that actually went to zero.`,
    followUp: `Your universe construction runs a market-cap filter using the prior day's close. Once a name is trading at a few cents pre-bankruptcy, does it get correctly excluded going forward, or could a PIT bug let a soon-to-be-worthless microcap linger in a cap-weighted index replication? (It can linger -- if the filter only re-evaluates membership on a fixed rebalance cadence rather than continuously, a name can fall well below any reasonable cap threshold and still sit in the book until the next scheduled reconstitution.)`,
  },
  {
    id: "qr-cleaning-20260928-negative-futures-price",
    module: "cleaning",
    title: "A negative price breaks a log-return calculation (WTI, April 2020)",
    difficulty: "hard",
    question: `On April 20, 2020, the front-month WTI crude futures contract settled at -$37.63 -- storage was full, and holders paid to avoid taking physical delivery. Your pipeline computes daily log returns as np.log(price / price.shift(1)) for every instrument uniformly. What happens to this contract's return that day and the day after, and how do you handle negative prices in a returns pipeline generally?`,
    thinking: `Log of a negative number, or of a ratio that crosses zero, is undefined -- np.log silently returns NaN for a negative input, so that day's return comes back NaN. But the corruption doesn't stop there: because the CLOSE itself is negative, tomorrow's ratio (positive price divided by a negative price) is also negative, so log is undefined AGAIN the next day. One bad print silently poisons two days of returns, not one. Then ask what a percentage or log return even means for an instrument that can trade negative: "percent change" presumes a strictly positive reference price, and that assumption simply fails here. The real fix isn't a data-cleaning trick on this one print -- it's recognizing that instruments which can legitimately go negative (some futures, certain spreads and rates) need dollar-P&L-per-contract as their primary return convention, not a percentage or log return.`,
    answer: `log returns are undefined once price crosses zero, so April 20's return comes back NaN -- and because the next day's ratio divides a positive price by a negative one, that day is also NaN, silently poisoning two days from one bad print. The real fix is instrument-level: contracts that can legitimately go negative should use dollar P&L per contract as the primary return measure, not a percentage or log return that presumes a strictly positive price baseline.`,
    python: `import numpy as np
import pandas as pd

px = pd.Series(
    [23.36, 21.51, -37.63, 10.01],
    index=pd.date_range("2020-04-17", periods=4, freq="B"),
)

log_ret = np.log(px / px.shift(1))
print(log_ret)
# 2020-04-20: log(-37.63 / 21.51) -> NaN, log of a negative ratio is undefined
# 2020-04-21: log(10.01 / -37.63) -> ALSO NaN -- the negative price poisons
#             the following day's ratio too, not just the day it occurred

# fix for instruments that can go negative: dollar P&L per contract,
# not a percentage/log return that assumes a strictly positive price
dollar_pnl = px.diff()
print(dollar_pnl)
# 2020-04-20: -37.63 - 21.51 = -59.14 -- well-defined, no sign assumption

# a naive downstream check for "missing returns today" would show 2 NaNs
# and might assume a feed OUTAGE rather than a legitimate negative print
n_nan = int(log_ret.isna().sum())`,
    trap: `Treating the resulting NaNs as a data-quality/feed-outage bug and forward-filling the last good price to "fix" it. That erases a real, economically important event and can make a backtest silently skip the exact day a naive strategy would have been destroyed.`,
    followUp: `Your options-pricing code takes log(price) as an input to compute an implied vol surface for the same negative-price day. Where else in a typical research pipeline does an assumption of price > 0 hide, beyond returns?`,
  },
  {
    id: "qr-cleaning-20260929-when-issued-trading",
    module: "cleaning",
    title: "When-issued trading: a bond trading before its official issue date pollutes your price history",
    difficulty: "core",
    question: `You're building a price history for newly auctioned Treasury notes. A note auctioned on a Wednesday for settlement the following Thursday already has trade prints in your feed starting the day of the auction -- a full week before its official issue date. Your loader keys each series by issue date and drops anything dated earlier as "pre-issue noise." What's actually going on, and why is dropping those rows wrong?`,
    thinking: `This is when-issued (WI) trading -- the market trades a security on a forward, to-be-issued basis between the auction announcement (or the auction itself) and the actual settlement/issue date, because participants want to establish positions and price discovery doesn't wait for paperwork. Those WI prints are real, economically meaningful trades -- often the most informative ones, since they reflect where the auction is expected to clear -- not noise to be filtered. The bug in the loader is conflating "issue date" (a legal/settlement concept) with "first date this instrument could trade" (a market-activity concept); anything keying a price series purely off issue date will misclassify legitimate pre-issue trading as garbage and lose exactly the data that would let you validate the auction result against where the market expected it to price.`,
    answer: `When-issued (WI) trading is real forward trading on a security between its auction and its official issue/settlement date -- not noise. A loader that drops rows dated before the issue date is discarding legitimate pre-issue price discovery. Key the series by trade date, keep a separate WI flag (or a distinct security identifier) for the pre-issue leg, and splice it into the regular series at issue date rather than deleting it.`,
    python: `import pandas as pd

# CUSIP is reused across the WI period and the regular period, but a
# separate "when_issued" flag distinguishes the two trading regimes
prints = pd.DataFrame({
    "trade_date": pd.to_datetime(
        ["2026-02-04", "2026-02-05", "2026-02-11", "2026-02-12"]
    ),
    "cusip": ["91282CJ12"] * 4,
    "price": [99.85, 99.88, 99.91, 99.90],
})
auction_date = pd.Timestamp("2026-02-11")

# WRONG: dropping anything before issue date throws away real trades
# prints_bad = prints[prints["trade_date"] >= auction_date]

# RIGHT: keep every row, tag the regime explicitly
prints["when_issued"] = prints["trade_date"] < auction_date

# now the WI leg can be used for what it's actually good for --
# checking how far the market moved between announcement and auction
wi_prints = prints.loc[prints["when_issued"]]
wi_drift = wi_prints["price"].iloc[-1] - wi_prints["price"].iloc[0]`,
    trap: `Keying the loader purely off issue date and treating anything earlier as garbage -- this throws away the WI leg's price discovery, which is often exactly the data you'd want to sanity-check the auction result against.`,
  },
  {
    id: "qr-cleaning-20260930-split-ratio-mislabeled",
    module: "cleaning",
    title: "A mislabeled split ratio (3-for-2 vs 2-for-3) silently inverts your price adjustment",
    difficulty: "core",
    question: `Your corporate-actions feed reports a split as ratio "3-for-2" for a stock, and your adjustment code multiplies historical prices by (from_shares / to_shares) parsed directly from the ratio string. A vendor data-entry error flips the ratio to "2-for-3" for one event. What does the adjusted price series look like after that flip, and how would you catch it?`,
    thinking: `Get the mechanics of a split ratio right first: "N-for-M" means a holder of M shares ends up with N shares, so the post-split share count multiplies by N/M and the pre-split historical price needs to be multiplied by M/N so market value is preserved across the event. A genuine 3-for-2 split turns every 2 shares into 3, so historical prices get multiplied by 2/3. If the ratio is mistakenly recorded as 2-for-3 instead, your code computes the adjustment factor as 3/2 -- the reciprocal of what's correct -- and every price before the split gets adjusted the WRONG direction, roughly inverting a ~33% price cut into a ~50% price hike relative to what should have happened. The tell is a reconciliation check: adjusted price right before the split date should be continuous with (roughly equal to) unadjusted price right after it; a flipped ratio produces a visible, large discontinuity instead of a clean join, which is exactly the kind of check a naive pipeline that trusts the vendor's ratio string skips.`,
    answer: `A "3-for-2" split means 2 old shares become 3 new shares, so the correct historical price adjustment factor is 2/3, not 3/2. If the vendor flips the ratio to "2-for-3," the adjustment factor inverts, and every historical price before the split gets multiplied the wrong direction -- turning what should be a roughly 33% pre-split price reduction into something closer to a 50% increase relative to the correct series. Catch it with an automated continuity check: adjusted price on the last pre-split day should closely match unadjusted price on the first post-split day, and any split event failing that check gets flagged before it reaches the price history, not after.`,
    python: `import pandas as pd

# raw, unadjusted prices around a split event
raw = pd.Series(
    [90.0, 91.5, 30.2, 30.5],  # split takes effect at index 2
    index=pd.bdate_range("2026-06-01", periods=4),
)

def adjustment_factor(to_shares: int, from_shares: int) -> float:
    # "N-for-M": M old shares -> N new shares; historical prices
    # get multiplied by M/N so market value stays consistent
    return from_shares / to_shares

correct_factor = adjustment_factor(to_shares=3, from_shares=2)  # 0.667
flipped_factor = adjustment_factor(to_shares=2, from_shares=3)  # 1.5

def apply_adjustment(prices: pd.Series, cutoff, factor: float) -> pd.Series:
    adj = prices.copy()
    adj.loc[:cutoff] = adj.loc[:cutoff] * factor
    return adj

adjusted_correct = apply_adjustment(raw, raw.index[1], correct_factor)
adjusted_flipped = apply_adjustment(raw, raw.index[1], flipped_factor)

# continuity check: last pre-split adjusted price vs first post-split
# raw price should be close; the flipped ratio fails this loudly
gap_correct = adjusted_correct.iloc[1] - raw.iloc[2]   # near zero
gap_flipped = adjusted_flipped.iloc[1] - raw.iloc[2]   # large, flags the bug`,
    trap: `Trusting the vendor's ratio string direction without an automated continuity check. A flipped split ratio doesn't throw an error anywhere in the pipeline -- it produces a perfectly well-formed, silently wrong price history that only reveals itself as an unexplained level shift someone eventually notices in a chart.`,
  },
  {
    id: "qr-cleaning-20261001-ticker-symbol-recycling",
    module: "cleaning",
    title: "Ticker symbol recycling: the same ticker string refers to two unrelated companies across your history",
    difficulty: "warmup",
    question: `You load five years of daily prices keyed by ticker string. A sanity check shows "XYZ" has a huge, unexplained price discontinuity and a sudden change in sector classification partway through the history, with no corporate action on record. What's the likely cause, and what key should you actually be joining on?`,
    thinking: `Exchanges recycle ticker symbols: when a company delists (acquired, bankrupt, or just renamed), its old ticker string eventually becomes available again and a completely unrelated company can get assigned it later. If your price history and reference data are keyed purely by that ticker string with no date range attached, loading "XYZ" for the full five years silently concatenates two different companies' histories into what looks like one continuous series -- no corporate action explains the jump because there wasn't one, the identifier just changed owners. The fix is to never treat a ticker as a permanent identifier: use a vendor's permanent security identifier (something like a PermID, FIGI, or an internal surrogate key minted once per company) for all joins and history construction, and treat ticker strings as a time-varying ATTRIBUTE of that permanent identifier, valid only over the date range the exchange actually had it assigned to that security.`,
    answer: `Exchanges recycle delisted ticker symbols, so the same ticker string can legitimately belong to two unrelated companies at different points in history -- a price series built by joining purely on ticker will silently splice them together with no corporate-action record to explain the jump, because none exists. Use a permanent security identifier (FIGI, PermID, or an internal surrogate key) for every join and history construction, and treat the ticker string as a date-ranged attribute of that identifier, not an identifier itself.`,
    python: `import pandas as pd

# the reference table correctly tracks ticker as a date-ranged
# attribute of a PERMANENT identifier, not an identifier itself
ticker_history = pd.DataFrame({
    "permanent_id": ["SEC_A001", "SEC_B205"],
    "ticker": ["XYZ", "XYZ"],              # same string, different companies
    "valid_from": pd.to_datetime(["2020-01-01", "2024-03-15"]),
    "valid_to": pd.to_datetime(["2024-02-01", "2029-12-31"]),
})

prices = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "date": pd.to_datetime(["2023-06-01", "2025-06-01"]),
    "price": [45.20, 112.80],
})

def resolve_permanent_id(row, ref: pd.DataFrame) -> str | None:
    match = ref[
        (ref["ticker"] == row["ticker"])
        & (ref["valid_from"] <= row["date"])
        & (row["date"] <= ref["valid_to"])
    ]
    return match["permanent_id"].iloc[0] if len(match) else None

prices["permanent_id"] = prices.apply(
    lambda r: resolve_permanent_id(r, ticker_history), axis=1
)
# the two "XYZ" rows now correctly resolve to SEC_A001 and SEC_B205 --
# a naive groupby("ticker") would have silently treated them as one series`,
    trap: `Building a universe or price history keyed by ticker and assuming any within-ticker discontinuity must be a data error to clean up (e.g. forward-filling across it, or dropping the "outlier" jump). Sometimes the discontinuity is correct -- it's two different companies -- and smoothing over it corrupts the history worse than leaving it alone.`,
  },
  {
    id: "qr-cleaning-20261002-tender-offer-volume-price-skew",
    module: "cleaning",
    title: "A live tender offer compresses price and spikes volume -- real data, not an outlier",
    difficulty: "core",
    question: `A tender offer (a company announcing it'll buy back shares directly from holders at a fixed premium price) is live for one of your names over a two-week window. During that window trading volume roughly triples and the stock's price compresses tightly around the tender price instead of moving with the sector. Your standard outlier filter flags several of these days as suspect stale-price candidates, and your return-based signals go haywire. What's actually happening, and how do you handle it?`,
    thinking: `Recognize this as a structural regime change in the stock's own price-formation process, not noise: once a credible tender is live at a known fixed price, that price becomes a strong arbitrage anchor -- buy below the tender price, tender your shares, capture the spread -- and that mechanical arbitrage pulls market price toward it and compresses volatility, so the unusually LOW observed volatility is the real signature, not a data error. Your outlier filter is tuned for the opposite failure mode (spurious jumps), so a tight, anchored, low-variance price during an otherwise volume-heavy period reads as suspicious to a filter that only expects genuine stale quotes to look like that. The volume surge is real too: tendering holders and arbitrageurs, not organic information-driven flow. The fix is not to drop or smooth these days as bad data -- they're accurate -- but to tag the window as a known corporate-action event and exclude it from a return-predicting signal's training and live scoring, the same way you'd carve out merger-arb situations, since the price mechanics during it are mechanically driven, not information-driven.`,
    answer: `This is real data, not a data-quality bug: the tender price acts as an arbitrage anchor, compressing volatility and pulling price toward a known level while volume surges from holders tendering and arbitrageurs working the spread. The outlier filter is tuned to catch genuine stale/fat-finger data, and a tight, real, low-vol band looks superficially similar, so it over-triggers. Correct handling: don't drop or clean these rows -- tag the window as a known special-situation event and exclude it from your normal return-prediction signal's training and live universe, since the price mechanics there aren't driven by the information your signal is built to read.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date":   pd.date_range("2026-03-01", periods=10, freq="B"),
    "price":  [50.1, 50.3, 58.9, 59.0, 58.8, 59.1, 58.9, 59.0, 61.2, 61.5],
    "volume": [1_000_000] * 2 + [3_200_000] * 6 + [1_100_000] * 2,
})
# tender announced day 2 (price jumps near the $59 tender price and
# volume triples), tender closes day 8, price resumes normal drift after

tender_window = (prices["date"] >= "2026-03-03") & (prices["date"] <= "2026-03-10")

# DO NOT run these rows through the generic stale-price filter --
# tag them as a known event instead, and exclude from signal scoring
prices["is_tender_window"] = tender_window

rolling_vol = prices.loc[~tender_window, "price"].pct_change().std()
# compute "normal" vol only outside the event window, so the tender's
# mechanically-compressed vol doesn't quietly bias the baseline estimate

signal_universe = prices.loc[~prices["is_tender_window"]]
# feed only non-event rows into return-prediction model training/scoring`,
    trap: `Running the standard stale-price filter and either deleting the tender-window rows as bad data, or "fixing" them by interpolating a believed-smoother price. Both destroy real, information-rich data -- the right move is exclusion from the signal, with the original prices kept intact for anyone doing event-driven or merger-arb research.`,
    followUp: `The tender offer fails to get enough shares tendered and is withdrawn. What happens to the price the moment that's announced, and why does your tender-window exclusion need to extend a few days past the official close date too? (Price typically gaps back down toward pre-tender levels on the withdrawal news, so the exclusion window needs to cover that reversion gap as well, not just the compressed period -- otherwise the withdrawal day itself looks like an unexplained crash to the signal.)`,
  },
  {
    id: "qr-cleaning-20261003-stale-frozen-price-feed",
    module: "cleaning",
    title: "Detecting a stale (frozen) price feed hiding inside flat price action",
    difficulty: "warmup",
    question: `A junior researcher notices a thinly-traded small-cap's close price is 12.40 for six straight trading days and concludes "very low volatility name." How do you tell a genuinely flat, low-volatility price apart from a feed that has simply frozen and stopped updating?`,
    thinking: `A real price and a frozen one can look identical in the one column you're used to checking -- close -- so the diagnostic has to come from a column that should move even when price doesn't: volume, or a second independent price field. If volume is also near zero, flat price is at least consistent with "no activity," though still worth flagging as a data gap rather than a genuine zero-vol regime. But if volume shows real trading activity on those days while price sits dead flat to the exact cent across six sessions, that's the signature of a frozen feed -- the vendor's snapshot stopped updating while the underlying ticker kept trading. A generic version of this check: flag any run of exactly-zero diff() in price beyond some threshold (say, 3+ days) as a standing data-quality gate, not just something you check when a number looks suspicious.`,
    answer: `Check a second signal that should move independently of the frozen one -- volume, bid/ask, or another vendor's price for the same name. If volume is real and active while close stays bit-for-bit identical across days, that's a frozen feed, not low volatility; a genuinely illiquid stock usually still shows small cent-level ticks. The generic detector: flag any run of exactly-zero price diff() beyond some threshold (e.g. 3+ days) as a standing data-quality check, and cross-reference with volume before concluding anything about the regime.`,
    python: `import pandas as pd

px = pd.DataFrame({
    "date": pd.date_range("2026-09-20", periods=8, freq="B"),
    "close": [12.40, 12.40, 12.40, 12.40, 12.40, 12.40, 12.55, 12.60],
    "volume": [500, 1800, 2200, 900, 1600, 2000, 1400, 1100],   # real trading all along
})

# generic stale-feed detector: runs of EXACTLY zero price change
zero_diff = px["close"].diff().eq(0)
run_len = zero_diff.groupby((~zero_diff).cumsum()).cumsum()   # run length ending at each row
px["frozen_flag"] = run_len >= 3   # 3+ unchanged closes in a row is suspicious

frozen_days = px.loc[px["frozen_flag"]]
# cross-check: was there real trading activity while price sat frozen?
had_volume = frozen_days["volume"].gt(0).all()
print(f"flagged {len(frozen_days)} days, active volume during freeze: {had_volume}")
# active volume + frozen price = feed bug, not a quiet stock`,
    trap: `Treating a long run of literally-unchanged closes as evidence of low volatility and feeding it straight into a vol estimate. A frozen feed produces an artificial zero in any rolling-std calculation over that window, which then either masks a genuine risk spike right after the feed unfreezes, or makes the name look like a free diversifier it never actually was.`,
    followUp: `The feed unfreezes on day 7 and the price jumps 15 cents in one tick. How do you distinguish "the feed caught up to several real days of accumulated movement in one print" from "a genuine one-day price shock," and why does that distinction matter for a return series?`,
  },
  {
    id: "qr-cleaning-20261004-cancelled-corporate-action-retroactive-adjustment",
    module: "cleaning",
    title: "A pending corporate action gets cancelled after you've already applied its adjustment factor",
    difficulty: "core",
    question: `Your corporate-actions feed flags a 2-for-1 split for ticker XYZ with an effective date next Monday, and your pipeline pre-applies the 0.5x adjustment factor to historical prices ahead of time so the adjusted series is ready before the open. On Friday, the company abruptly cancels the split. What's the actual failure mode in your stored data, and what's the fix?`,
    thinking: `The moment you apply an adjustment factor to historical bars, you've committed to a corporate action that, until its effective date actually passes, is still an announcement, not a fact -- and announcements get withdrawn. If you overwrote the raw historical prices in place with the 0.5x-adjusted values, there's no way to tell "this is adjusted for a split that happened" from "this is adjusted for a split that was later cancelled," because the cancellation leaves no trace once the original values are gone. The fix is architectural: never mutate raw prices in place. Store the adjustment factor as its own time-indexed series, applied on read, so reversing a cancelled action is just deleting or zeroing one entry in the factor series -- the raw price history was never touched and needs no repair.`,
    answer: `Don't pre-apply the adjustment to raw prices in place -- store split/dividend adjustment factors as a separate time-indexed series and multiply them onto raw prices only at read time. A cancelled action then just means deleting that one factor-series entry; the raw price history was never mutated, so there's nothing to repair or reconstruct. If you already overwrote raw prices, you need an immutable raw copy to recover from, which is exactly what this pattern avoids needing.`,
    python: `import pandas as pd

# raw prices are NEVER mutated -- the adjustment lives in its own series, applied on read
raw_close = pd.Series([100.0, 101.0, 99.0, 102.0, 103.0],
                      index=pd.date_range("2026-10-01", periods=5, freq="B"))

# a pending split announced Thursday, effective "next Monday" (just past this window)
adj_factor = pd.Series(1.0, index=raw_close.index)  # no-op until proven real

def apply_pending_split(factor: pd.Series, effective_date: pd.Timestamp, ratio: float) -> pd.Series:
    out = factor.copy()
    out.loc[out.index >= effective_date] = ratio
    return out

pending_effective = pd.Timestamp("2026-10-12")
adj_factor_with_split = apply_pending_split(adj_factor, pending_effective, 0.5)

# Friday: the split is cancelled -- reversing is trivial because raw_close was never touched
adj_factor_reverted = adj_factor.copy()  # back to the no-op factor, nothing to undo in prices

adjusted_close = raw_close * adj_factor_reverted
print(adjusted_close.equals(raw_close))  # True -- cancellation cost one assignment, not a repair job`,
    trap: `Treating "effective date announced" as equivalent to "effective date certain" and writing the adjusted value directly over the raw price column. Any downstream consumer that already read the mutated value before the cancellation has no way to distinguish a genuine historical split from one that got reversed.`,
    followUp: `A different split actually goes through as announced, but the company later restates the ratio (3-for-2 instead of 2-for-3) due to a clerical filing error. Does the same separate-factor-series design handle that cleanly too?`,
  },
  {
    id: "qr-cleaning-20261005-tick-size-heterogeneity-across-venues",
    module: "cleaning",
    title: "Tick-size heterogeneity across venues creates phantom outliers when consolidating a multi-exchange feed",
    difficulty: "core",
    question: `You're consolidating trade prints for the same stock across three venues into one tape, then flagging outliers with a simple rolling z-score on price changes. One venue quotes in a coarser tick size (say 5 cents) than the other two (1 cent). The z-score filter keeps flagging prints from the coarse-tick venue as outliers even on quiet days. What's actually going on?`,
    thinking: `A tick size is the smallest allowed price increment on a given venue, and a coarser tick (5 cents vs 1 cent) means that venue's prints necessarily jump in bigger discrete steps even when the underlying "true" price is moving smoothly -- there's no way for that venue to print a price between its tick grid points, so its price-change distribution naturally has a wider, lumpier spread than a fine-tick venue's, with zero relation to genuine volatility. A single rolling z-score computed on the consolidated, mixed-venue tape implicitly assumes one shared noise scale, so it mismeasures the coarse-tick venue's "normal" jumps as large relative to the pooled standard deviation that's dominated by the fine-tick venues' smaller typical moves. The fix is to either compute the outlier threshold per venue (each against its own tick-size-appropriate baseline) or explicitly account for tick size in the z-score's denominator rather than pooling raw price changes across venues with different discretization.`,
    answer: `A coarser tick size forces that venue's prices to jump in bigger discrete steps regardless of actual volatility, since it simply can't print between its tick grid points. Pooling all venues into one rolling z-score mismeasures those routine, tick-size-driven jumps as outliers because the pooled standard deviation is dominated by the finer-tick venues' smaller typical moves. Compute the outlier threshold per venue, or explicitly normalize by each venue's tick size, instead of applying one shared z-score across venues with different discretization.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
n = 200

# venue A: fine 1-cent tick; venue B: coarse 5-cent tick -- same underlying "true" price process
true_price = 100 + np.cumsum(rng.normal(0, 0.03, n))
venue_a = np.round(true_price, 2)                      # snaps to the nearest cent
venue_b = np.round(true_price / 0.05) * 0.05            # snaps to the nearest 5 cents

df = pd.DataFrame({"venue_a": venue_a, "venue_b": venue_b})
changes = df.diff().dropna()

# WRONG: one pooled z-score across both venues' price changes
pooled_std = changes.stack().std()
flagged_pooled = (changes["venue_b"].abs() / pooled_std) > 3
print(f"venue B flagged as outlier under pooled std: {flagged_pooled.sum()} / {n - 1}")

# RIGHT: per-venue std reflects each venue's own tick-driven noise floor
flagged_per_venue = (changes["venue_b"].abs() / changes["venue_b"].std()) > 3
print(f"venue B flagged as outlier under its own std:  {flagged_per_venue.sum()} / {n - 1}")`,
    trap: `Assuming every print in a consolidated tape shares one noise distribution just because they're all "the same stock." Market microstructure (tick size, lot size, quoting conventions) differs by venue, and any statistic computed on pooled raw prices inherits whichever venue's microstructure happens to dominate the pool.`,
    followUp: `The coarse-tick venue also happens to be the least liquid of the three. Should its prints get LESS weight in a consolidated "best" price calculation for that reason alone, or is that a separate decision from the tick-size issue?`,
  },
  {
    id: "qr-cleaning-20261006-mad-robust-outlier-detection",
    module: "cleaning",
    title: "A single fat-finger trade blows up a std-based outlier filter -- median absolute deviation doesn't",
    difficulty: "core",
    question: `You flag outlier prints in a trade tape using abs(price - mean) / std > 5. One fat-finger trade at 10x the normal price slips through undetected even though it's an obvious error by eye. Why does a single extreme value make a std-based filter MORE likely to miss it, not less, and what should you use instead?`,
    thinking: `Both the mean and the std used in the z-score are themselves computed FROM the same data that contains the outlier, so an extreme value doesn't just get measured against the baseline -- it actively distorts the baseline it's being measured against. One 10x print pulls the mean up and inflates the std by a lot more than it inflates the mean (squared deviations in the std's definition make it hypersensitive to one large deviation), so the SAME outlier's own z-score can shrink below your threshold purely because it dragged its own yardstick along with it -- a textbook example of a non-robust statistic breaking down under contamination. The fix is to use estimators with a bounded "breakdown point": the median absolute deviation (MAD), scaled by a constant (1.4826 for consistency with a normal distribution's std under no contamination), barely moves when you add one extreme point, because the median itself only cares about ordering, not magnitude, so one point's exact value doesn't drag it anywhere.`,
    answer: `Both the mean and std in a z-score are computed from the contaminated data itself, so one extreme value inflates the std disproportionately (squared deviations make std hypersensitive to a single outlier) and can shrink that same outlier's own z-score below threshold. MAD-based scoring -- abs(price - median) / (1.4826 * MAD) -- uses the median and median absolute deviation instead, both of which barely move when one extreme point is added, giving a robust threshold that doesn't get undermined by the very point it's trying to catch.`,
    python: `import pandas as pd

prices = pd.Series([100.1, 99.8, 100.3, 99.9, 100.0, 100.2, 1000.0])  # one fat-finger print

# std-based z-score: the outlier itself inflates std, which can hide it
mean, std = prices.mean(), prices.std()
z_std = (prices - mean).abs() / std
print("std-based z-score of the fat-finger print:", round(z_std.iloc[-1], 2))

# MAD-based score: median and MAD barely move when adding one extreme point
median = prices.median()
mad = (prices - median).abs().median()
z_mad = (prices - median).abs() / (1.4826 * mad)
print("MAD-based z-score of the fat-finger print:  ", round(z_mad.iloc[-1], 2))
# the MAD score stays large -- it never let the outlier distort its own yardstick`,
    trap: `Trusting a std-based filter more just because a single run on "normal-looking" data passes a sanity check. The failure only shows up on the exact contaminated data it's meant to catch -- a filter that looks fine on clean historical data can still be the wrong tool the day a real fat-finger print arrives.`,
    followUp: `What threshold on the MAD-based score roughly corresponds to a 3-sigma cutoff under a normal distribution, and why does the 1.4826 scaling constant matter for that correspondence?`,
  },
  {
    id: "qr-cleaning-20261007-stock-dividend-adjustment",
    module: "cleaning",
    title: "Stock dividends: a dividend paid in shares, not cash",
    difficulty: "hard",
    question: `A company declares a 5% stock dividend -- holders get 1 extra share for every 20 held, paid in stock rather than cash. Your pipeline already handles cash dividends (total-return bump) and splits (ratio adjustment). Which of those two machineries does a stock dividend need, and what breaks if you file it under the wrong one?`,
    thinking: `Start from what actually happens to a holder: no cash changes hands, but share count rises and, because the company's total equity value didn't change, price drops proportionally to compensate -- exactly the mechanics of a split, just at an unusual ratio (1.05x here, versus a typical 2x or 3x split) and announced using dividend language. Treating it as a cash dividend is the costly mistake: a total-return adjustment assumes the holder received cash equal to the stated percentage times price and reinvests it, which invents an economic event that never happened, since no value left or entered the company -- you'd inflate the total-return series with a phantom cash flow. The correct handling is the split machinery: multiply historical prices by 1/1.05 and share counts by 1.05, exactly like any other ratio adjustment, with the "5% stock dividend" string just being the vendor's naming convention for a small split. The one real gotcha: some tax jurisdictions treat a stock dividend as a taxable event for the holder even though no split-style adjustment would show any P&L -- a tax distinction your price-series adjustment correctly ignores.`,
    answer: `A stock dividend is economically a split: no cash leaves the company, share count rises, and price falls proportionally to keep total value unchanged, so it needs the ratio-adjustment machinery, not the total-return cash-dividend bump. Filing it under cash dividends inflates your total-return series with a phantom cash flow that was never paid. Apply it exactly like a split: multiply historical prices by 1/(1+stock_div_pct) and share counts by (1+stock_div_pct); the "dividend" in the name is just corporate-action terminology, not a cue to run the dividend code path.`,
    python: `import pandas as pd

# vendor corporate-actions feed labels this a "stock dividend" but it's a
# ratio adjustment, same shape as a split -- 5% more shares, no cash
STOCK_DIV_PCT = 0.05          # "1 share per 20 held" == 5%
ex_date = pd.Timestamp("2026-10-07")

prices = pd.Series(
    [48.0, 48.5, 49.0, 50.0],
    index=pd.to_datetime(["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08"]),
)
# before ex_date: this behaves exactly like any split-adjustment factor
adj_factor = 1 / (1 + STOCK_DIV_PCT)
adjusted = prices.copy()
adjusted.loc[prices.index < ex_date] *= adj_factor

# WRONG way (what breaks if you file this as a cash dividend instead):
# a total-return bump would ADD a phantom cash flow of stock_div_pct * price
# on ex_date, as if the holder received cash -- but no cash ever existed
wrong_total_return_bump = prices.loc[ex_date] * STOCK_DIV_PCT   # do NOT add this

# RIGHT: share count scales up by the same ratio the price scales down by,
# so position market value is unchanged on ex_date -- a split, not a payout
shares_held = 1000
new_shares = shares_held * (1 + STOCK_DIV_PCT)
print(adjusted)
print(new_shares)`,
    trap: `Routing every corporate action with the word "dividend" in its vendor feed through the cash total-return path by pattern-matching on the string rather than the mechanism. A 5% stock dividend processed that way adds a fictitious 5% cash return on top of a price history that should instead just be split-adjusted -- a return bump that never happened, compounding silently into every total-return number downstream.`,
    followUp: `A company pays a dividend partly in cash and partly in stock (a common "scrip dividend" where holders choose), and your feed reports it as one blended percentage. How would you even tell, from the feed alone, how much of the ratio is the split component versus the cash component?`,
  },
  {
    id: "qr-cleaning-20261008-return-of-capital-vs-dividend",
    module: "cleaning",
    title: "Return of capital: a cash distribution that is not a dividend",
    difficulty: "hard",
    question: `A REIT distributes $0.50/share, labeled on its 1099 as partly "ordinary income" and partly "return of capital." Your pipeline treats every cash distribution as an ordinary dividend for total-return adjustment. Does the return-of-capital portion need different handling in the price/total-return math?`,
    thinking: `Total-return adjustment math doesn't care about the TAX characterization of a payout -- whether the IRS calls it ordinary income or return of capital, cash still left the company and the holder still received it, so the mechanical total-return bump (scale pre-ex-date prices down, add the distribution back as a cash flow) is identical either way, same as any plain cash dividend. What actually differs is cost BASIS, not total return: a return-of-capital distribution reduces the holder's cost basis rather than being taxed as income immediately, which matters for an after-tax return calculation or a tax-lot accounting system, but is irrelevant to a pretax total-return index. The trap is building special-case logic to exclude "return of capital" from the total-return series because it "isn't really income" -- that both breaks the total-return math (cash still left the company) and tries to solve a tax-accounting problem that pretax total-return was never modeling in the first place.`,
    answer: `Mechanically nothing changes -- cash left the company and the holder received it, so the total-return adjustment (ex-date price bump, cash flow added back) is identical to any ordinary dividend regardless of the IRS's "ordinary income" vs "return of capital" tax label. What differs is cost-basis treatment for tax accounting, not total return: return of capital reduces the holder's basis instead of being taxed as current income. Don't exclude it from your total-return series on the theory that it "isn't real income" -- that conflates a tax-accounting concept with a pretax calculation that never modeled taxes to begin with.`,
    python: `import pandas as pd

ex_date = pd.Timestamp("2026-10-08")
price_cum = pd.Series(
    [20.00, 20.10, 20.20, 19.70],   # drops ~0.50 on ex-date, like any cash distribution
    index=pd.to_datetime(["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08"]),
)
distribution = 0.50
# the 1099 tax split is irrelevant to the total-return math below
ordinary_income_portion = 0.20
return_of_capital_portion = 0.30

# total-return adjustment: same formula regardless of tax characterization --
# scale pre-ex-date prices down so the series reflects the full cash paid out
pre_ex_price = price_cum.loc[ex_date - pd.Timedelta(days=1)]
adj_factor = 1 - distribution / pre_ex_price
total_return_adj = price_cum.copy()
total_return_adj.loc[price_cum.index < ex_date] *= adj_factor
print(total_return_adj)

# WRONG instinct: bumping only the "ordinary income" slice understates total
# return by letting a tax-accounting split leak into a pretax return series
wrong_partial_bump = 1 - ordinary_income_portion / pre_ex_price
print("wrong partial adj factor:", wrong_partial_bump, "vs correct:", adj_factor)`,
    trap: `Writing a conditional that only applies the total-return bump to the "ordinary income" portion of a distribution because that's the part that's "really" a dividend. This silently understates total return for every REIT or MLP position, since those vehicles routinely distribute a large return-of-capital fraction as a matter of course, not an edge case.`,
    followUp: `A return-of-capital distribution that exceeds the holder's remaining cost basis is taxed as a capital gain on the excess. Does that fact change anything about how you'd compute a PRETAX total-return series, or does it only matter once you're building an after-tax return calculation on top of it?`,
  },
  {
    id: "qr-cleaning-20261009-bonus-issue-ratio-convention",
    module: "cleaning",
    title: "A bonus issue (scrip issue) uses the opposite ratio convention from a stock split, and applying split logic inverts the adjustment",
    difficulty: "hard",
    question: `You're ingesting corporate actions for an Indian-listed stock and see a "bonus issue 1:1" event. Your adjustment pipeline only knows how to parse split ratios in "new:old" form (a "2:1 split" means 2 new shares for every 1 old share). You feed "1:1" straight into the split handler and the adjustment factor comes out as 1.0 -- no adjustment at all -- even though the company doubled its share count. What's wrong, and what should the adjustment factor actually be?`,
    thinking: `A bonus issue is economically identical to a stock split -- shareholders get free additional shares, the share count rises, and the price mechanically falls so market cap is unchanged -- but the market convention for QUOTING the ratio is backwards from how splits are usually quoted. A bonus issue of "1:1" (common in India, the UK, and other non-US markets) means one NEW bonus share is given for every one share ALREADY HELD, so a holder of 1 share ends up with 2 -- it is really a 2-for-1 split in US split notation, not a 1-for-1 no-op. Feeding "1:1" into a handler that expects "new:old" split notation treats it as "1 new share for 1 old share," i.e. no change, which is exactly backwards from the true doubling. The fix isn't a formula change, it's recognizing that a bonus ratio is quoted as "new shares granted : shares already held," so the adjustment factor is old_shares / (old_shares + new_shares_granted) -- 0.5 for a "1:1" bonus -- and that this conversion rule must be applied as its own corporate-action type, not reused from the split handler's parsing.`,
    answer: `A bonus issue's ratio is quoted as "new shares granted : shares already held," the opposite convention from a typical split's "new:old" notation -- a "1:1" bonus means 1 new share per 1 held, doubling the position, not a no-op. Feeding it straight into a split handler expecting new:old notation computes an adjustment factor of 1.0 (no change) when it should be 0.5 (shares doubled, price mechanically halved). Fix it by converting the bonus ratio explicitly -- factor = shares_held / (shares_held + new_shares_granted) -- applied as its own corporate-action type rather than reusing the split handler's parsing.`,
    python: `def split_adjustment_factor(new: float, old: float) -> float:
    # standard "new:old" split notation, e.g. 2:1 -> factor 0.5
    return old / new

def bonus_adjustment_factor(bonus_new: float, bonus_held: float) -> float:
    # bonus ratio is quoted as "new granted : already held" --
    # the OPPOSITE convention from split notation
    return bonus_held / (bonus_held + bonus_new)

# WRONG: feeding a "1:1" bonus straight into the split handler
wrong_factor = split_adjustment_factor(new=1, old=1)
print("wrong (treated as split 1:1):", wrong_factor)   # 1.0 -- no adjustment

# RIGHT: a "1:1" bonus genuinely doubles the share count
right_factor = bonus_adjustment_factor(bonus_new=1, bonus_held=1)
print("right (treated as bonus 1:1):", right_factor)    # 0.5 -- correct halving

prices = [200.0, 198.0, 100.5, 101.0]   # price halves on the ex-date (index 2)
# apply the correct factor to every price strictly BEFORE the ex-date
adjusted = [p * right_factor if i < 2 else p for i, p in enumerate(prices)]
print(adjusted)`,
    trap: `Assuming every corporate action labeled with an "N:M" ratio string can be routed through one generic split parser because they "look the same." Splits and bonus issues are quoted with inverted new/old conventions specifically because they come from different legal mechanisms (a par-value change vs issuing new shares from reserves), and a pipeline that pattern-matches on the ratio string alone rather than the action TYPE will silently misapply every bonus issue it encounters.`,
    followUp: `A rights issue also uses a "new:old" style ratio but additionally involves a subscription PRICE below the current market price. Does the bonus-issue-style adjustment formula above apply to a rights issue too, or does the subscription price change what the correct adjustment factor needs to account for?`,
  },
  {
    id: "qr-cleaning-20261010-pre-decimalization-fractions",
    module: "cleaning",
    title: "Pre-decimalization prices: when a close of 45.0625 really means 45 1/16",
    difficulty: "hard",
    question: `You're backfilling US equities price history into the late 1990s. Before April 2001, US stocks traded in fractions of a dollar (eighths, then sixteenths), not decimal cents. A vendor's historical file shows closes like 45.0625 and 32.1875 for that era. What's actually going on, and what breaks if you treat this data exactly like modern decimal prices?`,
    thinking: `Recognize the giveaway: 0.0625 is exactly 1/16, and 0.1875 is exactly 3/16 -- those aren't rounding artifacts, they're the actual minimum tick size of the era, decimalized after the fact for storage. Before April 2001 US equities priced in increments of 1/16 (and before 1997, often 1/8), so every historical close before that date is quantized to a coarser grid than a modern cents-based price. Ask what that coarseness does downstream: tick-size-dependent microstructure stats -- bid-ask bounce magnitude, effective spread, quote clustering -- computed naively across the decimalization boundary will show a sharp, spurious regime break that is really just a change in tick granularity, not a change in liquidity or market quality. Return calculations themselves are approximately fine since a ratio of two correctly-converted decimal prices is still exact; the danger is confined to anything that depends on the tick grid itself.`,
    answer: `Those decimals are fraction-of-a-dollar prices -- eighths pre-1997, sixteenths through April 2001 -- stored as their decimal equivalent, so 45.0625 is 45 and 1/16. Return calculations on them are fine since the decimal values are exact. What breaks is anything tick-size-sensitive: spread and quote-clustering studies show an artificial discontinuity right at the decimalization date that reflects the coarser pre-2001 tick grid, not a real change in the stock. Flag the regime explicitly with a min-tick-size column rather than let a tick-dependent feature silently misread history.`,
    python: `import pandas as pd

# sample closes spanning the April 2001 decimalization cutover
hist = pd.DataFrame({
    "date": pd.to_datetime(["2001-03-15", "2001-04-02", "2001-04-10"]),
    "close": [45.0625, 32.1875, 32.05],   # pre- and post-decimalization closes
})

sixteenth = 1 / 16

# flag rows that sit exactly on a sixteenth-dollar grid -- the fingerprint
# of a fractional-era price that's merely been rewritten in decimal form
hist["on_fraction_grid"] = (
    (hist["close"] / sixteenth).round(6) % 1 == 0
)
print(hist)
# 45.0625 and 32.1875 both land exactly on the 1/16 grid -- fractional era
# 32.05 does not -- genuine decimal-cent price, post-2001

# a tick-dependent microstructure stat computed across BOTH regimes without
# this flag will show a spurious step-change right at decimalization`,
    trap: `Running a bid-ask-bounce or spread-estimation model across the full history and attributing the tick-size step-change in April 2001 to a real change in market quality or liquidity, rather than to decimalization itself.`,
    followUp: `Can you reconstruct which tick regime -- eighths, sixteenths, or decimal cents -- a given historical date used purely by scanning the empirical distribution of observed price decimals, without hardcoding the known regulatory dates?`,
  },
  {
    id: "qr-cleaning-20261011-zombie-price-after-delisting",
    module: "cleaning",
    title: "A delisted stock's feed keeps repeating its last traded price forward -- a 'zombie' price quietly muting its own drawdown",
    difficulty: "hard",
    question: `You're building a universe of all stocks that were ever in the Russell 3000 over the past 15 years, including names that went bankrupt or were acquired. For a bankrupt name, the price feed shows the stock trading at $0.85 every single day for six months after what was actually its last real trade, with zero volume on every one of those days. What's wrong with using this data as-is, and what should happen to the series instead?`,
    thinking: `Separate what "no new price was reported" means from what the vendor's feed is showing you: a genuinely flat $0.85 for six months with zero volume every day is not six months of a stock quietly trading sideways, it's almost certainly a forward-fill applied somewhere upstream after trading actually stopped. Two problems stack on top of each other if you leave it as-is. First, realized volatility over that window is computed as if the stock earned zero return every day, a fabricated absence of risk that understates how violent the actual delisting event's price path really was. Second, if this name sits in a backtested portfolio, a risk model sees an artificially low-vol, zero-correlation asset earning nothing but also costing nothing in risk budget -- a free lunch that never existed. The fix is to treat the true last-traded date as the series' real end and mark everything after as NaN, recognizing any terminal loss explicitly on that date rather than letting the position fade out silently.`,
    answer: `The flat $0.85-with-zero-volume stretch is a forward-fill artifact covering up the real event -- the stock's actual last trade -- not six real months of flat trading. Left as-is, it understates realized volatility (zero daily return priced in for months) and lets a risk model treat a defunct, delisted position as a free, zero-vol, zero-correlation holding. Fix: truncate the series at the true last-traded date, mark everything after as NaN (or remove the name from the universe there), and book any live position's terminal loss or recovery value explicitly on that date instead of letting it fade out through a silent forward-fill.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-04-01", "2026-10-09", freq="D")
# last REAL trade was April 10; everything after is a forward-filled zombie price
close = pd.Series(np.nan, index=dates)
real_span = close.loc[:"2026-04-10"]
close.loc[:"2026-04-10"] = [12.40 - 0.02 * i for i in range(len(real_span))]
volume = pd.Series(0, index=dates)
volume.loc[:"2026-04-10"] = 50_000   # nonzero volume while it actually traded

last_real_trade = volume[volume > 0].index.max()
print("true last trade:", last_real_trade.date())

# the giveaway: zero volume AND an unchanged price for an extended run
filled = close.ffill()
zombie_mask = (volume == 0) & (filled == filled.shift(1))
suspect_run = zombie_mask.loc[last_real_trade:].sum()
print("days of suspected zombie pricing after last real trade:", suspect_run)

# fix: hard-truncate the usable series at the true last trade
clean_close = close.copy()
clean_close.loc[clean_close.index > last_real_trade] = np.nan`,
    trap: `Treating zero volume as harmless because "the price didn't move, so there's no return to miscompute anyway." A flat, zero-return, zero-volume stretch still corrupts any volatility or correlation estimate computed over a window that includes it -- the understatement is in the risk statistics, not in any single day's P&L, which is exactly why it survives unnoticed in a spot-check of daily returns.`,
    followUp: `If the bankruptcy wiped out equity holders entirely, should the series' last value before truncation be treated as a 0% final-day return, a -100% final-day return, or omitted from return calculations altogether -- and how does that choice change a backtest's reported max drawdown?`,
  },
  {
    id: "qr-cleaning-20261012-multiday-trading-suspension-gap",
    module: "cleaning",
    title: "A country-wide multi-day trading suspension leaves a calendar gap your reindex logic doesn't expect",
    difficulty: "hard",
    question: `A single-country ETF you hold went dark for six consecutive trading days after a coup attempt froze the local exchange -- no prints, no quotes, nothing -- then it reopened down 40% in one print. Your pipeline's gap-fill logic forward-fills any missing daily bar for up to 5 days before flagging a stale price. What breaks, and what should actually happen to those six days?`,
    thinking: `A multi-day EXCHANGE-WIDE closure is categorically different from one illiquid stock going quiet -- the whole market is shut, not just this instrument, so there is no "true" price to forward-fill toward. Forward-filling manufactures six days of a flat, zero-volatility return that is simply false, and it silently suppresses six days' worth of the drawdown that actually happened. Your 5-day stale-price threshold was tuned for ordinary illiquidity (the market is open, this one instrument just isn't trading), not for a closure the whole exchange experienced -- applying the same rule here lets exactly the kind of event it should flag slip through, because it's calibrated to the wrong failure mode. The right move is to recognize the closure from an exchange calendar or status feed, not infer it from your own gap length, mark those days as NOT TRADED rather than flat, and let the reopening print carry its full one-day return -- the drawdown belongs entirely on that one day, which is exactly when it was realized.`,
    answer: `This is a market-wide closure, not ordinary illiquidity, so forward-filling it is wrong on both counts: it fabricates six days of fictitious flat returns and suppresses the real 40% drawdown by smearing it across days that never traded. Detect the closure from an exchange status/calendar source rather than inferring it from gap length, exclude those days from the return series entirely instead of filling them, and let the single reopening print carry the whole realized loss on the one day it actually happened.`,
    python: `import pandas as pd
import numpy as np

prices = pd.Series(
    [100, 100, np.nan, np.nan, np.nan, np.nan, np.nan, np.nan, 60],
    index=pd.bdate_range("2026-09-28", periods=9),
)

# WRONG: a generic 5-day stale-price forward-fill treats this like ordinary
# illiquidity and smears the 40% drop evenly across the gap
naive_fill = prices.ffill(limit=5)

# RIGHT: mark the exchange-closure window explicitly (from a status feed,
# not inferred from gap length) and drop those rows rather than fill them
closure = prices.index.to_series().between("2026-09-30", "2026-10-07")
clean = prices[~closure]
returns = clean.pct_change()
print(returns.tail(2))   # the full -40% lands on the single reopening day`,
    trap: `Trusting a generic "N-day forward-fill then flag stale" rule to also catch exchange-wide closures. It was calibrated for one illiquid name in an otherwise-open market, so a six-day, market-wide shutdown either slides under a loose threshold (fabricating a flat week) or gets flagged as merely "stale" rather than recognized as a true closure needing its own handling.`,
    followUp: `The ETF tracks a basket of local stocks, not the index directly, and the underlying stocks resumed trading two days before the ETF itself did (an authorized-participant creation/redemption freeze). How does that change which price series you trust during the gap?`,
  },
  {
    id: "qr-cleaning-20261013-continuous-futures-negative-backadjust",
    module: "cleaning",
    title: "Back-adjusting a continuous futures series can push historical prices negative",
    difficulty: "hard",
    question: `You build a continuous crude oil futures series by back-adjusting: at each roll date, you add the (new contract price minus old contract price) spread to every price before that date, so the series has no artificial jump at the roll. After 15 years and dozens of rolls, some early-history prices in your continuous series are negative, even though no contract ever traded negative until 2020. Is this a bug?`,
    thinking: `It is not a bug in the sense of broken code, but it is a real distortion you need to understand before trusting the series. Additive back-adjustment is a CUMULATIVE sum of roll spreads applied to every price before the earliest roll, so after enough rolls -- especially ones where the back month traded at a large premium or discount to the front month, like oil's contango/backwardation swings -- the accumulated adjustment can exceed the original price itself, dragging very old history below zero. The level of the back-adjusted series is a fiction by construction; only PRICE DIFFERENCES (returns, spreads) within the adjusted series are preserved correctly, which is the entire point of back-adjustment. The fix isn't to clip at zero -- that would reintroduce exactly the discontinuity you adjusted away -- it's to use ratio-based adjustment when you need price-level-sensitive quantities (log returns, percentage moves), and to remember additive back-adjustment is only meant for level-insensitive uses like technical chart continuity.`,
    answer: `Not a code bug -- additive back-adjustment accumulates every roll's spread onto all earlier prices, and after many rolls that cumulative adjustment can exceed the original price, especially for a commodity with large contango/backwardation swings. The adjusted series' absolute LEVEL is a fiction; only differences within it are meaningful, which is the point of back-adjustment. Don't clip at zero -- that reintroduces a jump. Use ratio (multiplicative) adjustment instead whenever you need log returns or any price-level-sensitive calculation.`,
    python: `import pandas as pd

# toy 3-contract roll chain: each roll adds (new - old) to everything before it
front = pd.Series([2.5, 2.6, 2.7], name="pre_roll1")   # oldest history, small nominal price
roll1_spread = 1.8   # back month traded at a premium at roll 1
roll2_spread = 1.1   # another premium at roll 2

# additive back-adjustment: cumulative spreads pile onto the earliest history
adjusted_level = front - roll1_spread - roll2_spread
print(adjusted_level.tolist())  # can go negative even though no contract ever did

# the fix for level-sensitive use: ratio adjustment instead, which preserves % moves
ratio1 = 1 + roll1_spread / front.iloc[-1]
ratio_adjusted = front * ratio1
print(ratio_adjusted.tolist())  # stays positive, returns are preserved correctly`,
    trap: `Clipping negative back-adjusted prices at zero, or at some small epsilon, to "fix" the output. That silently reintroduces a discontinuity in returns right at the clip point, which is precisely the artifact back-adjustment exists to remove.`,
    followUp: `Your desk wants to compute a 10-year log-return Sharpe ratio off this continuous series. Which adjustment convention must you use, and why would the additive version give you a wrong answer even in the years where prices stayed positive?`,
  },
  {
    id: "qr-cleaning-20261014-odd-lot-volume-double-count",
    module: "cleaning",
    title: "Odd-lot trades double-counted in a vendor's volume field, inflating ADV-based filters",
    difficulty: "core",
    question: `You use a 20-day average daily volume (ADV) filter to decide which names are liquid enough to trade. After a vendor switch, several thinly-traded small caps suddenly pass the filter that shouldn't. You find the new feed's consolidated volume includes odd-lot trades (under 100 shares) that the old feed excluded, AND the new feed double-reports some odd-lots once on the originating venue's tape and once on the consolidated SIP tape. How do you even detect this, and what do you fix?`,
    thinking: `ADV is a sum, so it is exactly the kind of statistic that silently absorbs a double-count: a name's TRUE liquidity didn't change, but its reported volume went up, and nothing about the number itself looks wrong in isolation -- it just looks like the stock got more liquid. The tell is relative, not absolute: compare the new feed's volume against the old feed's for an overlap period, by name, and look for small caps with a jump that doesn't show up in dollar value traded or in trade count proportionally -- a pure volume inflation with no corresponding price-impact or trade-count change smells like a reporting artifact, not real new liquidity. Once you suspect double-counting, check whether the feed exposes a trade-ID or exchange-sequence field you can deduplicate on, since consolidated tapes often carry the same print from multiple reporting venues.`,
    answer: `ADV is a sum, so a double-counted or newly-included category of trades inflates it without any single value looking obviously wrong -- it just looks like more liquidity. Catch it by comparing the new feed against the old feed on an overlap window, by name, and flagging small caps whose volume jumped without a matching jump in dollar value or trade count. Fix it by deduplicating on a trade-ID or venue-sequence field if the feed exposes one, and by deciding explicitly whether odd-lots belong in your liquidity measure at all, rather than inheriting the vendor's default.`,
    python: `import pandas as pd

old_feed = pd.DataFrame({"ticker": ["AAA", "BBB"], "adv_old": [50_000, 8_000]})
new_feed = pd.DataFrame({"ticker": ["AAA", "BBB"], "adv_new": [51_000, 22_000]})
dollar_value = pd.DataFrame({"ticker": ["AAA", "BBB"], "dollar_old": [2_000_000, 240_000],
                              "dollar_new": [2_040_000, 248_000]})  # barely moved for BBB

compare = old_feed.merge(new_feed, on="ticker").merge(dollar_value, on="ticker")
compare["vol_pct_change"] = compare["adv_new"] / compare["adv_old"] - 1
compare["dollar_pct_change"] = compare["dollar_new"] / compare["dollar_old"] - 1

# a name whose volume jumped much more than its dollar value traded is suspicious --
# real new liquidity should move both together, roughly proportionally
compare["suspect_inflation"] = (
    compare["vol_pct_change"] > 2 * compare["dollar_pct_change"].abs() + 0.05
)
print(compare[["ticker", "vol_pct_change", "dollar_pct_change", "suspect_inflation"]])
# BBB: volume +175% but dollar value +3% -- flagged; AAA's two numbers move together, not flagged`,
    trap: `Trusting the new vendor's volume field just because it's "more complete" or includes categories the old feed lacked. More granular isn't automatically more correct -- a feed that's technically more detailed but double-counts across reporting venues gives you a worse liquidity estimate than the old feed's cruder but internally consistent number.`,
    followUp: `Your ADV filter threshold was calibrated years ago against the old feed's definition of volume. If you fix the double-count but keep the same numeric threshold, what implicitly changes about which names pass the filter, and how would you recalibrate it?`,
  },
  {
    id: "qr-cleaning-20261015-decimal-comma-locale-mismatch",
    module: "cleaning",
    title: "Decimal-comma vs decimal-point locale mismatch silently misparsing prices",
    difficulty: "hard",
    question: `A European data vendor sends you a CSV where numbers are formatted "1.234,56" -- period as the thousands separator, comma as the decimal point -- instead of the US convention. Your loader reads these columns without raising an error, but every price comes out wrong. What's actually happening, and what's the fix?`,
    thinking: `pandas' read_csv defaults to decimal="." and no thousands separator, so a string like "1.234,56" doesn't parse as a plain float at all -- it stays an object-dtype string column, which is your first warning sign if you check dtypes. The real danger shows up one step later: calling pd.to_numeric(errors="coerce") on that column doesn't raise, it just can't parse the comma and quietly returns NaN for every row, which looks exactly like "missing data from the vendor" rather than "a parsing bug you introduced." The fix is to tell read_csv the vendor's actual convention up front (decimal=",", thousands="."), or, if you already loaded the strings, strip the thousands separators FIRST and only then swap the decimal comma for a period -- doing it in the other order deletes the real decimal point along with the thousands dots.`,
    answer: `Tell the loader the vendor's actual number format with pd.read_csv(..., decimal=",", thousands="."), rather than relying on the US default. If the strings are already loaded, strip the thousands-separator dots first and only then replace the decimal comma with a period -- reversed, that order destroys the real decimal point. Never trust pd.to_numeric(errors="coerce")'s NaNs as "missing data" without first checking whether they're actually a locale-parsing failure.`,
    python: `import pandas as pd
import io

raw = "price\\n1.234,56\\n987,10\\n45.000,00\\n"

# wrong: default decimal='.' leaves the comma untouched -- stays a string, not a float
wrong = pd.read_csv(io.StringIO(raw))
print(wrong["price"].dtype)                       # object, not float64 -- first warning sign
print(pd.to_numeric(wrong["price"], errors="coerce"))
# NaN, NaN, NaN -- to_numeric gives up silently instead of raising, which is the real danger

# right: tell read_csv the vendor's actual convention up front
fixed = pd.read_csv(io.StringIO(raw), decimal=",", thousands=".")
print(fixed["price"])                             # 1234.56, 987.10, 45000.00 -- correct magnitudes

# already loaded as strings? the two replacements must run in THIS order: strip
# thousands separators first, THEN promote the decimal comma -- reversed, you'd
# strip the real decimal point along with the thousands dots
recovered = (
    wrong["price"]
    .str.replace(".", "", regex=False)
    .str.replace(",", ".", regex=False)
    .astype(float)
)
print(recovered)`,
    trap: `Calling pd.to_numeric(errors="coerce") on the raw comma-decimal strings and treating the resulting NaNs as missing data from the vendor. The vendor sent valid numbers; the loader just didn't know their locale, and coercing the errors away erases that distinction completely.`,
    followUp: `The same vendor file also has a genuinely missing price, stored as an empty string. After you fix the locale parsing, how do you tell that apart from a value your fix still can't parse -- a true data error -- instead of both collapsing into the same NaN?`,
  },
  {
    id: "qr-cleaning-20261016-stale-feed-vs-legitimate-flat-price",
    module: "cleaning",
    title: "A stuck price feed repeating its last tick looks identical to a genuinely illiquid name that just didn't trade",
    difficulty: "hard",
    question: `A thinly-traded small-cap's daily close shows the exact same print for 11 consecutive trading days. It could be a feed bug repeating its last tick, or it could be a genuinely illiquid name that simply had no trades. Both produce an identical flat line in the raw price series. How do you tell them apart programmatically, without a human eyeballing every flagged name?`,
    thinking: `Price alone cannot distinguish the two cases -- that's the entire problem, so the fix has to come from a second, independent signal rather than from staring harder at the price column. A genuinely untraded name should show (near) zero volume on those days and no fresh intraday tick activity at all, since nothing actually happened. A stuck feed, by contrast, often still reports nonzero or oddly repeated volume, because the bug is usually in the price field specifically while other fields keep moving, or it shows up as trading on a CONSOLIDATED tape (other venues, or a vendor with an independent feed) when your one feed does not. The right process: use a statistical screen (flag runs of identical consecutive closes above some threshold) as a cheap first pass, then require that flag to be CONFIRMED against volume and, ideally, a second independent data source before making any keep/drop decision -- the screen finds candidates, it does not resolve causation.`,
    answer: `You can't tell from price alone -- both cases look identical. Cross-check against volume and an independent source: a genuinely untraded name should show near-zero volume and no intraday tick activity on those days, while a stuck feed often still shows nonzero or inconsistent volume, or the name trading normally on a separate venue or vendor feed. Use a run-length screen on consecutive identical closes as a cheap first pass to find candidates, then require confirmation against volume and a second source before deciding to keep or drop anything -- never decide from the repeated-price pattern by itself.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": pd.date_range("2026-01-02", periods=14, freq="B"),
    "close": [10.05]*3 + [9.80]*11,
    "volume": [120_000, 95_000, 80_000] + [0, 0, 300, 0, 0, 0, 0, 450, 0, 0, 0],
})

# screen: how long has the close been unchanged from the PRIOR day?
unchanged = df["close"].eq(df["close"].shift())
run_id = (~unchanged).cumsum()                 # new id each time price actually moves
df["flat_run_len"] = df.groupby(run_id).cumcount() + 1

flagged = df[df["flat_run_len"] >= 5]           # candidates only -- not a verdict yet
print(flagged[["date", "close", "volume", "flat_run_len"]])

# the actual call: does volume corroborate "nothing traded" or hint "feed got stuck"?
near_zero_volume = flagged["volume"].le(500).mean()
print("share of flagged days with ~zero volume:", round(near_zero_volume, 2))
# high -> looks like a genuinely quiet name; low/mixed -> escalate to a second source`,
    trap: `Treating "price repeated for N days" as sufficient proof of a stuck feed and dropping those rows wholesale -- that systematically removes real, legitimately illiquid small-cap observations from the dataset, introducing a liquidity-based selection bias in exactly the names a strategy might most want to study.`,
    followUp: `The independent reconciliation source (the consolidated tape) also goes dark for those same 11 days, but for an unrelated outage on its end. How do you avoid a false "confirmed stuck feed" conclusion from two correlated but independently-caused data gaps?`,
  },
  {
    id: "qr-cleaning-20261017-gbx-pence-vs-gbp-pounds",
    module: "cleaning",
    title: "LSE prices quoted in pence (GBX), not pounds -- a vendor mismatch that's silently off by exactly 100x",
    difficulty: "hard",
    question: `You're blending a position-sizing model's cash P&L across a US book (prices in USD) and a UK book (prices from your vendor for LSE-listed names). The UK side's P&L contribution looks exactly 100x too large or too small depending on the day. What's going on?`,
    thinking: `The London Stock Exchange quotes most of its shares in pence (GBX), not pounds (GBP), even though the company reports and pays dividends in pounds -- a share "priced at 450" on the LSE tape means 450 pence, i.e. 4.50 GBP, not 450 GBP. Vendors are inconsistent about which convention they expose: some return the raw pence figure labeled simply "GBP" or with no currency code at all, others silently divide by 100 to report pounds, and the same vendor can even be consistent about this within equities but switch convention for ETFs or ADRs on the same exchange. A factor of exactly 100 showing up in a cross-currency P&L reconciliation is the signature of exactly this bug -- it's too clean a ratio to be a real market move, and an FX effect wouldn't land on a round power of 10. The fix isn't really a code fix, it's a data-contract fix: get an explicit currency/denomination field from the vendor for every LSE-listed instrument and normalize to pounds (or consistently keep everything in pence) before any cross-currency computation touches it, rather than inferring the convention from the magnitude of the number.`,
    answer: `The LSE quotes most shares in pence (GBX), not pounds, so a quoted price of 450 means 4.50 GBP -- a 100x factor that vendors handle inconsistently, sometimes mislabeling pence as "GBP". An exact 100x discrepancy in a cross-currency reconciliation is the signature of this specific bug, because it's too clean a ratio to be a real price or FX move. Fix it by getting an explicit denomination field per instrument from the vendor and normalizing before any currency-level computation, never by inferring the convention from the number's magnitude.`,
    python: `import pandas as pd

uk_positions = pd.DataFrame({
    "ticker": ["VOD.L", "BARC.L"],
    "price": [85.5, 215.3],          # vendor's raw quoted number
    "denomination": ["GBX", "GBX"], # pence, per the vendor's own metadata field
    "shares": [10_000, 5_000],
})

# normalize to a single currency unit (pounds) BEFORE any P&L math touches this --
# never infer the convention from the size of the number itself
is_pence = uk_positions["denomination"].eq("GBX")
uk_positions["price_gbp"] = uk_positions["price"].where(~is_pence, uk_positions["price"] / 100)

uk_positions["market_value_gbp"] = uk_positions["price_gbp"] * uk_positions["shares"]
print(uk_positions[["ticker", "price_gbp", "market_value_gbp"]])
#    ticker  price_gbp  market_value_gbp
# 0   VOD.L      0.855             8550.0
# 1  BARC.L      2.153            10765.0`,
    trap: `Trusting the vendor's currency code label as GBP and never checking the denomination field means the bug is invisible until someone reconciles against a second source -- and because it's a clean multiplicative factor, it can hide inside a "rounding difference" bucket in a sloppy reconciliation report instead of raising a flag.`,
    followUp: `Your vendor also covers a South African JSE-listed name, where the same pence-vs-pounds-style ambiguity exists between ZAR cents and ZAR rand. How would you build a denomination check that doesn't need to be hand-maintained per exchange?`,
  },
  {
    id: "qr-cleaning-20261018-sip-trade-condition-codes",
    module: "cleaning",
    title: "SIP trade condition codes: excluding non-regular prints before computing a 'last sale' close",
    difficulty: "core",
    question: `You compute "close" as the last trade price of the day from a raw tick feed, but your number keeps disagreeing with the exchange's official closing price by a few cents on names with thin end-of-day activity. The feed includes a trade condition code on every row. What's probably happening, and how do you fix the close calculation?`,
    thinking: `Equity tick feeds (the SIP consolidated tape) tag every trade with a condition code describing what kind of print it is -- a regular trade, an odd-lot (under 100 shares), an out-of-sequence late report, an intermarket sweep order, a derivatively-priced trade, and several others. "The last trade of the day" in raw time order is NOT the same thing as "the official closing price", because some of those condition codes explicitly mean the print shouldn't count toward the day's last-sale price at all -- an odd-lot trade or an out-of-sequence report can arrive stamped with a timestamp near the close without being eligible to BE the close. Exchanges publish exactly which condition codes are eligible for last-sale calculations, and it varies slightly by tape. Taking literally the last row by timestamp, ignoring the condition code column entirely, is the single most common way a hand-rolled close calculation quietly disagrees with the official number -- and it disagrees more often on illiquid names precisely because a non-regular print is relatively more likely to be the last chronological row when volume is thin.`,
    answer: `The condition code column marks some prints (odd-lot, out-of-sequence, derivatively-priced, and others) as ineligible for last-sale/closing-price calculations even though they're chronologically last. Filter to only condition-eligible trades before taking the last price by timestamp, using the exchange's published eligibility rules for that tape -- don't take the literal last row without checking its condition code first.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "timestamp": pd.to_datetime([
        "2026-03-02 15:59:58", "2026-03-02 15:59:59", "2026-03-02 16:00:00.001",
    ]),
    "price": [101.20, 101.22, 101.05],
    "condition": ["regular", "regular", "odd_lot"],
})

# codes NOT eligible to set the official last-sale / closing price for this tape
ineligible_for_close = {"odd_lot", "out_of_sequence", "derivatively_priced"}

eligible = ticks[~ticks["condition"].isin(ineligible_for_close)]
official_close = eligible.sort_values("timestamp").iloc[-1]["price"]

naive_close = ticks.sort_values("timestamp").iloc[-1]["price"]
print(official_close, naive_close)
# 101.22 vs 101.05 -- the naive version picks up a late odd-lot print that
# isn't actually eligible to be the day's official closing price`,
    trap: `Assuming every row in a tick feed is an equally valid "trade" because the feed doesn't separate them into different tables -- the condition code IS the separation, and ignoring that column is the bug, not a missing data source.`,
    followUp: `The exchange's closing auction produces its own separate print, also tagged with a distinct condition code. Is the closing-auction print the same thing as the last eligible regular-session trade, and which one should a daily-bar dataset actually store as "close"?`,
  },
  {
    id: "qr-cleaning-20261019-survivorship-bias-current-membership",
    module: "cleaning",
    title: "Using today's S&P 500 constituent list to build a 10-year historical backtest universe",
    difficulty: "hard",
    question: `You pull "today's S&P 500 constituents" from your data vendor and use that same list of 500 tickers to build your entire backtest universe going back 10 years. Your backtest's returns look unusually good. What's wrong with this setup, and what's the actual fix?`,
    thinking: `Using today's index membership to define the universe for a historical backtest is survivorship bias in its purest form: every company removed from the index over the past 10 years -- almost always because it did badly, getting acquired at a loss, going bankrupt, or simply shrinking too small and getting dropped -- is completely absent from your universe for the periods when it WAS a constituent, and any real strategy would have had to hold it then. You're silently backtesting on a universe curated by hindsight to contain only the companies that turned out fine, which mechanically inflates every return statistic, especially for strategies that would naturally hold struggling names (value, mean-reversion) or that get hurt most by missing the occasional blowup. The actual fix needs point-in-time index membership -- the constituent list as it stood on each historical date, including names later removed -- not a single static list applied retroactively across the whole backtest window.`,
    answer: `This is survivorship bias: today's constituent list only contains companies that survived to today, so every stock removed from the index over the lookback period -- almost always because it performed badly -- is silently excluded from the historical universe. The fix is point-in-time index membership: a dataset of constituent additions and deletions with effective dates, so the universe used on each historical date matches what actually existed then, delisted and all.`,
    trap: `Assuming survivorship bias only matters for picking individual stocks -- it also silently biases universe-level statistics like average volatility, average market cap, and sector composition over the lookback period, since the companies that got removed often skew those averages in a predictable direction (smaller, more volatile, more distressed) right before they exit.`,
    followUp: `Your vendor's point-in-time constituent file shows a company's deletion effective date as the ANNOUNCEMENT date, not the date the rebalance actually took effect. Which one should a backtest use, and does using the wrong one reintroduce a smaller, different lookahead bias into the same dataset you just fixed for survivorship?`,
  },
  {
    id: "qr-cleaning-20261020-double-adjusting-stock-split",
    module: "cleaning",
    title: "Back-adjusting a price history for a stock split without accidentally double-adjusting an already-adjusted vendor feed",
    difficulty: "hard",
    question: `You maintain your own split-adjusted price history, multiplying every pre-split price by the split ratio whenever a new split event arrives. You onboard a new vendor feed for a subset of tickers, and your adjusted prices for those names come out roughly half of what they should be after a 2-for-1 split. What's the likely cause, and what check would have caught it before it went live?`,
    thinking: `Vendors differ in whether the price column they hand you is already split-adjusted (all history recalculated to reflect the split ratio) or raw/unadjusted (the actual traded price on that day, with adjustment left for you to apply). Applying your own adjustment logic on top of a feed that's ALREADY adjusted double-counts the split: a 2-for-1 split's historical prices get halved twice, landing at roughly a quarter of the real value rather than half. This bug is nasty specifically because it's a clean, multiplicative factor rather than a random-looking error, so it can hide in a casual sanity check, and it only shows up clearly around the exact split date, not uniformly across history. The fix is a pre-ingestion check: before applying any split adjustment, verify on at least one known historical split event whether the vendor's own series already reflects it.`,
    answer: `The new vendor feed was likely already split-adjusted, and applying your own split-multiplication logic on top of it double-adjusts -- a 2-for-1 split's pre-split prices get halved twice, landing near a quarter of the correct value instead of half. The fix is checking, before ever touching the data, whether a known historical split already shows up correctly in the vendor's raw series as delivered; never assume a vendor's adjustment convention by default, since "split-adjusted" vs "raw" look identical in format and column naming.`,
    python: `import pandas as pd

# a known 2-for-1 split on 2026-02-15 -- use it as a canary before trusting the feed
raw_prices = pd.Series(
    [200.0, 198.0, 99.0, 100.0],  # vendor's price -- is day-2 already halved, or not?
    index=pd.to_datetime(["2026-02-12", "2026-02-13", "2026-02-15", "2026-02-16"]),
)

split_ratio = 2.0
split_date = pd.Timestamp("2026-02-15")

# canary check: compare the day right BEFORE the split to the day right AFTER,
# scaled by the split ratio -- if they're already close, the feed is pre-adjusted
pre_split_price = raw_prices[raw_prices.index < split_date].iloc[-1]
post_split_price = raw_prices[raw_prices.index >= split_date].iloc[0]
already_adjusted = abs(pre_split_price / split_ratio - post_split_price) < abs(
    pre_split_price - post_split_price
)
print("vendor feed already split-adjusted:", already_adjusted)

# only apply your own adjustment if the canary says the feed is RAW
if not already_adjusted:
    adjusted = raw_prices.copy()
    adjusted[adjusted.index < split_date] /= split_ratio
else:
    adjusted = raw_prices  # already correct -- applying ratio again would double-adjust
print(adjusted)`,
    trap: `Eyeballing a few adjusted prices and confirming they're "roughly in the right range" as sufficient validation. Double-adjustment produces a clean multiplicative error (close to the split ratio itself), which can look like a plausible price for a volatile name unless you specifically check a known split event against its expected before/after relationship.`,
    followUp: `The same ticker has TWO splits in its history, a 2-for-1 and later a 3-for-1, and the vendor's "already adjusted" convention turns out to only reflect the first one, not the second. How would your canary check need to change to catch a feed that's partially, rather than fully, pre-adjusted?`,
  },
  {
    id: "qr-cleaning-20261021-round-lot-volume-100x",
    module: "cleaning",
    title: "Volume reported in round lots (100-share units) vs raw shares: a silent 100x scale mismatch",
    difficulty: "warmup",
    question: `You're building an ADV (average daily volume) feature for position sizing, blending two vendor feeds. One ticker's ADV from Vendor A is consistently about 100 times smaller than Vendor B's for the exact same stock on the exact same days, while price and returns line up fine between the two. What's the likely explanation, and how would you confirm it before trusting either number?`,
    thinking: `Some older or exchange-native feeds report volume in "round lots" of 100 shares rather than raw share counts, a holdover from when 100 shares was the standard US equity trading unit -- a reported "volume" of 1,230 from such a feed actually means 123,000 shares. This is the volume-side analogue of the GBX-vs-GBP pence/pounds trap, but more dangerous in practice, because nobody carries a strong intuition for "normal ADV" the way they do for "normal stock price," so a clean 100x scale error doesn't look obviously wrong on inspection. The confirmation move is a ratio check rather than an absolute-level check: compute the Vendor-A-to-Vendor-B ratio across many tickers and many days. A genuine data-quality issue would be noisy and name-specific; a unit mismatch shows up as a near-constant multiplicative factor across the whole feed.`,
    answer: `Vendor A is very likely reporting volume in round lots (1 unit = 100 shares), a legacy US equity convention. Confirm it by checking whether the A-to-B ratio is a near-constant ~100 across many tickers and days -- a real volume discrepancy would be noisy and name-specific, while a unit mismatch shows up as a clean, consistent multiplicative factor. Multiply Vendor A's volume by 100 before blending; treat it as a units bug, not noise to average away.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAA", "AAA", "BBB", "BBB"],
    "date": ["2026-01-02", "2026-01-03", "2026-01-02", "2026-01-03"],
    "vol_a": [1230, 1180, 540, 560],
    "vol_b": [123000, 118500, 53900, 55800],
})

panel["ratio"] = panel["vol_b"] / panel["vol_a"]
print(panel.groupby("ticker")["ratio"].median())
# both tickers cluster right around 100 -- a consistent units factor,
# not a name-specific data quality issue

panel["vol_a_fixed"] = panel["vol_a"] * 100
print((panel["vol_a_fixed"] - panel["vol_b"]).abs().max())
# now the two feeds nearly agree`,
    trap: `Treating the discrepancy as a data-quality issue and "fixing" it by averaging the two feeds or trusting whichever vendor is "normally more reliable" -- averaging a correct number with one that's off by 100x doesn't produce something close to correct, it corrupts the good one.`,
    followUp: `The same round-lot convention turns up in SHARES OUTSTANDING in an older vendor's static reference file you're about to join against today's market-cap calculation. What would market cap come out to if you don't catch it there too, and how far off would that be?`,
  },
  {
    id: "qr-cleaning-20261022-vendor-silent-full-history-readjustment",
    module: "cleaning",
    title: "A vendor quietly re-adjusts the ENTIRE historical price series after a new corporate action -- diffing today's pull against yesterday's to catch it",
    difficulty: "hard",
    question: `You refresh your price database nightly, pulling split/dividend-adjusted closes for the whole history each time. One morning you notice a backtest that hasn't changed its code gives slightly different Sharpe ratios on a run from a year ago than it did last week. Nothing in your pipeline changed. What's actually going on, and how do you catch it going forward?`,
    thinking: `Split- and dividend-adjusted prices aren't a fixed historical fact -- every adjusted close before a new corporate action is itself a function of that action's adjustment factor, so the instant a company announces a new split or dividend, a correct adjusted-price vendor has to retroactively rewrite every adjusted close further back in history to keep the whole series self-consistent. That's completely correct behavior from the vendor's point of view, but it means your "historical" price for March of last year is not a fixed number across time -- it silently shifts every time a new corporate action lands, and a backtest re-run on old dates can produce a slightly different result purely from that revision, with zero code changes on your end. You can't stop the vendor from doing this (you don't want them to -- not adjusting would be the actual bug), but you can and should detect it: keep a dated snapshot of each night's pull and diff today's adjusted-close column against yesterday's, flagged anywhere outside of just the newest date. A revision touching old dates is expected after a real corporate action; the same revision happening with no corresponding announcement that week is the actual red flag -- a vendor data bug, not an adjustment.`,
    answer: `Adjusted closes aren't static -- every new split or dividend retroactively rewrites the entire adjusted history before it, by design, so a backtest on old dates can quietly change even with no code changes. You can't prevent that, but you can detect it by diffing each night's full pull against the prior night's snapshot: a revision reaching back into old dates right after a real corporate-action announcement is expected, while the same revision with no matching announcement is a vendor bug worth escalating, not a legitimate adjustment.`,
    python: `import pandas as pd

# yesterday's snapshot of adjusted closes
yesterday = pd.DataFrame({
    "date": pd.to_datetime(["2025-06-01", "2025-06-02", "2026-10-21"]),
    "adj_close": [48.0, 48.5, 102.0],
})

# today's fresh pull -- a new split got announced, rewriting OLD history too
today = pd.DataFrame({
    "date": pd.to_datetime(["2025-06-01", "2025-06-02", "2026-10-21"]),
    "adj_close": [24.0, 24.25, 51.0],   # exactly halved: a 2-for-1 split applied retroactively
})

merged = yesterday.merge(today, on="date", suffixes=("_old", "_new"))
merged["pct_change"] = (merged["adj_close_new"] / merged["adj_close_old"]) - 1

# flag any date OTHER than the newest one that moved -- that's the retroactive rewrite
stale_date_cutoff = merged["date"].max()
revised_old_dates = merged[
    (merged["date"] < stale_date_cutoff) & (merged["pct_change"].abs() > 1e-6)
]
print(revised_old_dates)
# every flagged row needs a "was there a real corporate action this week?" check --
# a clean 0.5x or 2x move usually confirms a split; anything else deserves a vendor ticket`,
    trap: `Treating a changed historical adjusted close as a data-quality bug to "fix" by pinning to the old value -- pinning old data is itself the bug, since it leaves your series internally inconsistent across the split boundary. The retroactive change is usually the vendor doing its job correctly; the diff check is for confirming that, not for reverting it.`,
    followUp: `If you store RAW (unadjusted) prices plus a separately-maintained table of adjustment factors instead of pre-adjusted closes, does that make this problem go away entirely, or does it just move where the retroactive rewrite happens?`,
  },
  {
    id: "qr-cleaning-20261023-shares-outstanding-not-split-adjusted",
    module: "cleaning",
    title: "A stock split correctly adjusts your price and volume history, but the separately-sourced shares-outstanding field doesn't -- silently corrupting historical market cap",
    difficulty: "hard",
    question: `A ticker did a 4-for-1 split last month. Your price vendor retroactively adjusted the entire price history (divided by 4) and volume history (multiplied by 4), as expected. But market_cap = price * shares_outstanding, and shares_outstanding comes from a separate fundamentals feed that still reports the PRE-split share count for every date before the split. What does this do to market-cap-weighted features computed over history that straddles the split date, and how do you catch it?`,
    thinking: `Two feeds, two different adjustment conventions, and nothing forces them to agree. Price history got divided by 4 for every pre-split date, consistent with the split. If shares_outstanding for those same pre-split dates was never multiplied by 4 to match, then price (now 4x smaller) times shares_outstanding (unchanged) understates true historical market cap by a factor of 4 for every date before the split -- a stock that was really a $40B company now LOOKS like a $10B company on every day before the split, which can flip its cap-weighted bucket, its index-membership eligibility, or its weight in a cap-weighted portfolio for that whole stretch of history. The tell is a market-cap series with a clean 4x step discontinuity exactly at the split date, uncorrelated with any real news -- that step is systematic, not random noise, so it shows up as a jump in pct_change() far larger than anything else in the series. The fix: whenever price and shares outstanding come from different vendors, apply the SAME split ratio to both, or better, source shares outstanding from a dedicated point-in-time corporate-actions feed rather than trusting a fundamentals feed to have replayed the adjustment correctly.`,
    answer: `When price and shares-outstanding come from different feeds, nothing guarantees they apply the same split adjustment to history. If only the price feed retroactively adjusts and the fundamentals feed leaves pre-split shares_outstanding untouched, market cap for every pre-split date is understated by exactly the split ratio -- visible as a clean step discontinuity in the market-cap series right at the split date. Catch it by scanning pct_change() on market cap for jumps that line up with known corporate-action dates, and fix it by applying the same split ratio to both series or sourcing shares outstanding from a dedicated point-in-time corporate-actions table instead of a general fundamentals feed.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-08-01", periods=6, freq="B")
split_date = dates[3]   # 4-for-1 split takes effect here

# price feed: correctly retroactively adjusted (divided by 4 before the split)
price = pd.Series([40.0, 40.5, 39.8, 10.1, 10.3, 10.5], index=dates)

# fundamentals feed: shares_outstanding NOT retroactively adjusted for pre-split dates
shares_bad = pd.Series([1e9, 1e9, 1e9, 4e9, 4e9, 4e9], index=dates)   # jumps 4x exactly at the split
# correctly adjusted version, for comparison
shares_good = pd.Series([4e9] * 6, index=dates)

mcap_bad = price * shares_bad
mcap_good = price * shares_good

print(mcap_bad.pct_change().round(3))    # a lone ~300% jump right at split_date -- the tell
print((mcap_bad / mcap_good).round(3))   # 0.25 before the split, 1.0 after -- the 4x understatement`,
    trap: `Trusting that "the vendor already handles splits" as a blanket statement rather than checking whether EVERY field that depends on share count -- not just price and volume -- was adjusted on the same convention and as of the same date.`,
    followUp: `A buyback also changes shares_outstanding, but without touching price or volume at all. If you see the same kind of discontinuity in shares_outstanding with no matching step in price, how do you tell a split from a buyback using only the data, without a corporate-actions reference table?`,
  },
  {
    id: "qr-cleaning-20261024-auction-imbalance-messages-as-trades",
    module: "cleaning",
    title: "Auction imbalance messages mistaken for executed trades print phantom volume at the open and close",
    difficulty: "core",
    question: `Your opening-auction volume for a liquid name looks 5x larger on some mornings than others with no news to explain it, and the spike always lands in the same few seconds right at 9:30. What's actually going on, and how do you fix the feed?`,
    thinking: `Before an opening or closing auction actually executes, exchanges broadcast imbalance messages -- running estimates of the matched and unmatched size on each side of the auction book, updated several times a second as orders arrive, cancel, and re-price. These messages share the same symbol and timestamp window, and often the same message-type family, as genuine executed trades in a raw feed, so a parser that just filters "anything near 9:30:00" and sums a size field will double- or triple-count the SAME imbalance estimate as it updates multiple times before the auction even crosses, producing volume with no relationship to what actually traded. The fix is a message-type filter, not a time filter: only count the message explicitly flagged as the auction's final executed cross (or regular trades with the correct SIP condition code), and treat every imbalance update as informational, never additive to volume.`,
    answer: `Pre-auction imbalance messages are repeated size ESTIMATES broadcast while the auction book is still forming, not individual trades, but they land in the same symbol and timestamp window and get summed by a parser filtering on time alone, producing inflated phantom volume. Fix it by filtering on message type or trade condition code -- keep only the single final auction-cross execution, discard every imbalance update as informational-only.`,
    python: `import pandas as pd

# a raw feed interleaving auction imbalance updates with the one real executed cross
msgs = pd.DataFrame({
    "ts": pd.to_datetime(["09:29:58", "09:29:59", "09:29:59.5", "09:30:00"]),
    "msg_type": ["imbalance", "imbalance", "imbalance", "auction_cross"],
    "size": [12000, 18500, 21000, 21000],   # imbalance SIZE keeps updating toward the final cross
})

# WRONG: summing every message near the open double/triple-counts the same evolving estimate
naive_open_volume = msgs.loc[msgs["ts"].between("09:29:00", "09:30:30"), "size"].sum()
print(naive_open_volume)   # 72,500 -- nowhere close to what actually traded

# RIGHT: keep only the message type that represents the actual executed cross
real_open_volume = msgs.loc[msgs["msg_type"] == "auction_cross", "size"].sum()
print(real_open_volume)    # 21,000 -- the true number of shares that changed hands at the open`,
    trap: `Filtering auction volume by a timestamp window ("anything at or near 9:30:00") instead of by message type -- imbalance messages and the real cross share the same timestamp neighborhood, so a time-only filter can't tell a repeated estimate from the one execution that actually happened.`,
    followUp: `If the exchange's closing auction publishes a similar stream of imbalance updates in the minutes before 4:00pm, would you expect the same fix to work unchanged, or does the closing auction's typically larger, more actively-managed imbalance (market-on-close order flow) change how aggressively you need to dedupe?`,
  },
  {
    id: "qr-cleaning-20261025-wash-trade-volume-inflation",
    module: "cleaning",
    title: "Self-crossing (wash) trades inflating consolidated volume without moving the price",
    difficulty: "hard",
    question: `You're building a liquidity feature from consolidated tape volume, and one mid-cap name shows a sudden 5x volume spike on a day where the price barely moved and no news was released. A colleague suggests it's just a quiet accumulation day. What else should you check before accepting that explanation, and how would you check it programmatically?`,
    thinking: `Real accumulation would be expected to leave some directional footprint in price or order flow, since someone is actually transacting a large one-sided order against the book -- but a volume spike with essentially flat price and no news is ALSO exactly consistent with wash trades: self-crossing (the same economic owner, or colluding algos, trading with themselves to inflate reported volume, sometimes for benchmark or index-inclusion purposes, or to disguise real execution). Daily bars can't distinguish the two, so you need trade-level data: check whether the extra volume clusters into round-trip pairs at nearly identical prices seconds apart (the classic wash fingerprint), whether it concentrates in very few counterparties if that's available, and whether the day's trade-size distribution looks unusual relative to the stock's normal pattern. None of this proves intent on its own, but it's the difference between trusting a volume feature that day and flagging it as unreliable.`,
    answer: `Check at the trade level, not the daily bar: real accumulation should leave some directional footprint in price or order flow, while a volume spike with flat price and no news is also consistent with wash trades. Look for round-trip trade pairs at nearly identical prices seconds apart, volume concentrated in very few counterparties if available, and an unusual trade-size distribution relative to the stock's normal pattern -- then flag, rather than trust, that day's volume-derived features until it's resolved.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime([
        "2026-10-24 09:31:00", "2026-10-24 09:31:02",
        "2026-10-24 09:31:05", "2026-10-24 10:15:00",
    ]),
    "price": [50.01, 50.02, 50.01, 50.03],
    "size": [10_000, 10_000, 8_000, 500],
    "side": ["buy", "sell", "buy", "sell"],   # aggressor side, if the feed provides it
}).sort_values("ts").reset_index(drop=True)

# heuristic: flag ADJACENT trade pairs that round-trip -- opposite side, near-identical
# price, close in size, within a short window -- the classic wash-trade fingerprint
price_gap = trades["price"].diff().abs()
time_gap = trades["ts"].diff()
opposite_side = trades["side"] != trades["side"].shift()
size_ratio = (trades["size"] - trades["size"].shift()).abs() / trades["size"].shift()

is_suspect = (
    (price_gap <= 0.02)
    & (time_gap <= pd.Timedelta(seconds=10))
    & opposite_side
    & (size_ratio < 0.3)
)
# a flagged row AND its predecessor are both part of the suspicious round-trip
flagged = is_suspect | is_suspect.shift(-1, fill_value=False)

flagged_volume = trades.loc[flagged, "size"].sum()
total_volume = trades["size"].sum()
print(flagged_volume, "of", total_volume, "flagged as possible wash-trade volume")`,
    trap: `Treating "price didn't move" as reassuring evidence that a volume spike is benign -- a flat price is exactly what you'd expect from matched round-trip trades at the same price, since nothing about wash trading requires moving the market, only generating reported volume.`,
    followUp: `If the exchange feed only reports trade price/size/time with no side or counterparty info at all, is there any volume-only statistical signature that would still raise suspicion?`,
  },
  {
    id: "qr-cleaning-20261026-limit-move-halt",
    module: "cleaning",
    title: "A limit-up/limit-down circuit breaker halt is a real move, not an outlier to clip",
    difficulty: "core",
    question: `A stock you track drops 18% in two minutes, triggers a trading halt, then reopens 15 minutes later. Your outlier filter, built to catch fat-finger prints, flags the drop and clips it. Is that the right call?`,
    thinking: `Before touching the filter, ask what kind of event produces a sudden, large, halt-triggering move: a fat-finger print is a single bad tick surrounded by normal prices on both sides, and the market keeps trading right through it because nothing fundamental happened. A genuine limit-up/limit-down circuit breaker halt is the opposite signature -- the exchange's own mechanism confirms real participants actually traded down to that level before trading was paused, and the halt itself is evidence the move is taken seriously, not evidence it is fake. A statistical outlier filter that only looks at the SIZE of a price move cannot tell these two apart, because they can look identical in magnitude; what distinguishes them is auxiliary information -- a halt flag, sustained volume into the move, the fact that price does not revert on reopen. Clip the fat-finger; keep the halt.`,
    answer: `No -- a halt is the market's own mechanism confirming the move is real, not a flag that it's an error. Clipping it as an outlier throws away a genuine, often important data point and would make the strategy look artificially smooth right when it mattered most. Use the exchange's halt flag and trade condition codes, not price magnitude alone, to tell a real halted move apart from a fat-finger print -- the two can look identical in size but have opposite ground truth.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "price": [100.0, 99.5, 82.0, 82.0, 82.3, 82.1],
    "volume": [500, 600, 50000, 0, 1200, 900],
    "halted": [False, False, False, True, False, False],
})
ticks["ret"] = ticks["price"].pct_change()

# WRONG: a pure magnitude-based filter can't distinguish a halted limit move
# from a fat-finger print -- both show up as a large single-tick return
naive_outlier = ticks["ret"].abs() > 0.10
print(naive_outlier.tolist())

# RIGHT: corroborate with volume and the exchange's own halt flag before clipping anything.
# A real limit move has a volume surge INTO the drop and a confirmed halt right after;
# a fat-finger print is typically a single tick with no supporting volume at all.
real_move = naive_outlier & (ticks["volume"].shift(1) > ticks["volume"].median() * 5)
print(real_move.tolist())`,
    trap: `Treating "the move was big" as sufficient evidence to clip it -- the size of the move carries almost no information about whether it is real; the halt flag and surrounding volume do.`,
  },
  {
    id: "qr-cleaning-20261027-ticker-symbol-reuse",
    module: "cleaning",
    title: "A delisted company's ticker symbol gets reassigned to a new, unrelated company years later -- corrupting any price lookup keyed on ticker alone",
    difficulty: "core",
    question: `You're building a 15-year historical price panel keyed by ticker symbol. A teammate points out that "NOV" referred to one company in 2011 and an entirely different, unrelated one by 2015, after the exchange reassigned the ticker following a delisting. What breaks in your pipeline, and what's the actual fix?`,
    thinking: `A ticker is a mutable, reusable label the exchange controls, not a durable identity for the underlying company -- reject that assumption first. If your pipeline joins fundamentals, price history, or corporate-action data by ticker string alone, a reused ticker silently splices two unrelated companies' histories into what looks like one continuous series, usually surfacing as a sudden regime change or a price jump that looks like a bad split but isn't. The real fix is keying everything on a permanent security identifier the exchange or a vendor guarantees is never recycled -- a CUSIP, SEDOL, or FIGI -- and treating the ticker as a time-varying display attribute joined in afterward, scoped by the exact date range it was actually in use, not as the join key itself.`,
    answer: `Ticker symbols get recycled by exchanges after a delisting, so a ticker-keyed join silently stitches two unrelated companies' histories together as if they were one continuous series -- showing up as a price discontinuity that looks like a bad split or dividend adjustment. The fix is to key the panel on a permanent, non-reused identifier (CUSIP, SEDOL, or a vendor's permanent security ID) and treat the ticker as a dated attribute of that identifier, valid only over the date range it was actually in use.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date":   pd.to_datetime(["2011-06-01", "2015-06-01"]),
    "ticker": ["NOV", "NOV"],          # same string, two different companies
    "close":  [78.50, 61.20],
})

# security master: ticker is a DATED attribute of a permanent id, never an id itself
sec_master = pd.DataFrame({
    "permanent_id": ["CUSIP_A", "CUSIP_B"],
    "ticker":       ["NOV", "NOV"],
    "valid_from":   pd.to_datetime(["2001-01-01", "2012-05-01"]),
    "valid_to":     pd.to_datetime(["2012-04-30", "2099-12-31"]),
})

# merge_asof finds, per ticker, the most recent valid_from on or before
# each price's date -- the dated-identity resolution, done as one join
resolved = pd.merge_asof(
    prices.sort_values("date"),
    sec_master.sort_values("valid_from"),
    left_on="date", right_on="valid_from",
    by="ticker", direction="backward",
)
assert (resolved["date"] <= resolved["valid_to"]).all()  # sanity: window actually covers the date

print(resolved[["date", "ticker", "permanent_id"]])
# the two "NOV" rows correctly resolve to CUSIP_A and CUSIP_B`,
    trap: `Trusting that "ticker" is a stable primary key for history spanning more than a few years just because it hasn't visibly changed in your current universe -- reuse is rare but not rare enough to ignore on a decade-plus panel, and it fails silently rather than throwing an error.`,
    followUp: `If your vendor's permanent ID field itself has a few rows with nulls going back further than the vendor's own ID system existed, how would you decide whether it's safe to drop those rows versus backfilling via CUSIP from a different source?`,
  },
  {
    id: "qr-cleaning-20261028-epoch-timestamp-unit-mismatch",
    module: "cleaning",
    title:
      "Parsing a vendor's epoch timestamps with the wrong unit (milliseconds read as seconds, or vice versa) silently produces dates in 1970 or in the year 50000+",
    difficulty: "core",
    question: `A new tick-data vendor sends timestamps as a raw integer column, e.g. 1769558400000. You parse it with pd.to_datetime(col, unit="s") and every row comes back dated sometime in the year 58045. What went wrong, and how would you have caught it before it reached a backtest?`,
    thinking: `Unix epoch timestamps are just a count of time units since 1970-01-01, and the SAME raw integer means something wildly different depending on whether that count is in seconds, milliseconds, microseconds, or nanoseconds -- off by a bare factor of 1000 or 1e6 each step. 1769558400000 interpreted as seconds is indeed far in the future, because it's actually a millisecond count (which correctly lands in 2026). The failure mode is silent and non-obvious precisely because pd.to_datetime doesn't error on an out-of-range-looking integer -- it happily constructs a Timestamp for any value within pandas's representable range, and a year-58045 or year-1970 date doesn't visually jump out of a wall of numbers the way a NaN would. The cheap, reliable check: a handful of known-recent raw values should parse to something within the last few years under the candidate unit, and the raw integer's digit count is diagnostic on its own -- roughly 10 digits means seconds, roughly 13 means milliseconds, roughly 16 means microseconds, for a timestamp near the present.`,
    answer: `The raw integers were milliseconds, not seconds, so parsing with unit="s" scaled every timestamp up by a factor of 1000, landing far in the future. The fix is unit="ms". The reliable guard is to sanity-check a few known-recent rows after parsing (do they land in roughly the right calendar year?) and to use the raw integer's digit count as a quick diagnostic -- about 10 digits for seconds, about 13 for milliseconds, about 16 for microseconds, near the present day.`,
    python: `import pandas as pd

raw = 1769558400000  # a single row's raw epoch value from the new vendor

# WRONG unit -- parses without error, just silently wrong by a factor of 1000
wrong = pd.to_datetime(raw, unit="s")
print(wrong)
# Timestamp('58045-...') -- absurd, but pandas doesn't flag it

# RIGHT unit, found by checking the digit count: 13 digits ~ milliseconds for a recent date
right = pd.to_datetime(raw, unit="ms")
print(right)
# Timestamp('2026-01-28 00:00:00') -- sane

# a cheap automated guard: after parsing, confirm the result lands in a plausible window
def sanity_check_epoch_parse(raw_values: pd.Series, unit: str) -> bool:
    parsed = pd.to_datetime(raw_values, unit=unit)
    return parsed.between("2015-01-01", "2030-01-01").all()

sample = pd.Series([raw, raw + 86_400_000])  # two consecutive-day raw values
print(sanity_check_epoch_parse(sample, "ms"))   # True -- confirms ms is the right unit
print(sanity_check_epoch_parse(sample, "s"))    # False -- would have caught the original bug`,
    trap: `Trusting that pd.to_datetime "would have thrown an error" if the unit were wrong -- it won't, because any sufficiently large or small integer is still a technically valid Timestamp somewhere in pandas's representable range, so a wrong unit produces a wrong-but-valid-looking date rather than a crash.`,
    followUp: `If the vendor silently switches from seconds to milliseconds partway through a multi-year historical dump (a known real-world vendor bug), what's a vectorized way to detect the switchover point without eyeballing the whole series?`,
  },
  {
    id: "qr-cleaning-20261029-duplicate-ticks-timestamp-vs-sequence-number",
    module: "cleaning",
    title:
      "Deduplicating ticks from a redundant primary/backup feed by (timestamp, price, size) both merges distinct trades and misses true duplicates -- exchange sequence number is the only reliable key",
    difficulty: "hard",
    question: `Your tick database ingests the same exchange's trades from two redundant feeds (primary and backup) for failover, so every real trade should appear twice, back to back. You dedup by dropping rows with the same (timestamp, price, size). After dedup, your trade count is noticeably off from the exchange's official daily volume, in both directions on different days. What's wrong with the dedup key, and what should replace it?`,
    thinking: `(timestamp, price, size) is neither sufficient nor necessary proof that two rows are the same trade. It's not SUFFICIENT because on a busy, round-priced name during a liquid second, many genuinely DIFFERENT trades can print the exact same timestamp, price, and size by sheer coincidence -- dedup on that key then throws away real volume. It's not NECESSARY because the two feeds often timestamp with their own local RECEIPT clock rather than the exchange's own stamp, so the same real trade can show up a microsecond apart on each feed -- dedup on that key then fails to collapse a true duplicate, overcounting instead. The field actually designed to solve this is the exchange-assigned sequence number (or trade ID) carried in the message itself, unique per real trade by construction -- that's precisely why exchanges include it, so downstream consumers of a redundant feed can dedup correctly regardless of each feed's own receipt timing.`,
    answer: `(timestamp, price, size) is neither sufficient nor necessary as a duplicate key: busy, round-number trading produces genuinely different trades that collide on all three, inflating the drop count and losing real volume, while the two feeds' own receipt timestamps can differ by a tick even for the same underlying trade, so true duplicates sometimes don't match and survive dedup. The correct key is the exchange-assigned sequence number (or trade ID) carried in the message itself -- it's unique per real trade by construction and is exactly the field exchanges intend consumers to dedup redundant feeds on.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "feed": ["primary", "backup", "primary", "backup"],
    "seq": [10021, 10021, 10022, 10022],          # exchange sequence number: unique per real trade
    "recv_ts": pd.to_datetime([
        "2026-03-10 14:30:01.000120",
        "2026-03-10 14:30:01.000121",               # one microsecond later on the backup feed
        "2026-03-10 14:30:01.000120",
        "2026-03-10 14:30:01.000120",
    ]),
    "price": [101.50, 101.50, 101.50, 101.50],     # same round price on both real trades
    "size": [100, 100, 100, 100],
})

# WRONG: dedup on (timestamp, price, size) -- the backup feed's receipt
# timestamp differs by a microsecond on the first pair, so it survives as a
# "new" row even though seq=10021 proves it's the same real trade
wrong_dedup = ticks.drop_duplicates(subset=["recv_ts", "price", "size"])
print(len(wrong_dedup))
# 3 -- should be 2 real trades, not 3

# RIGHT: dedup on the exchange sequence number, the field actually designed
# to identify a unique real trade regardless of which feed carried it
right_dedup = ticks.drop_duplicates(subset=["seq"])
print(len(right_dedup))
# 2 -- correctly collapses each real trade to one row`,
    trap: `Assuming identical (timestamp, price, size) across two feeds is strong evidence of a duplicate -- on a liquid, round-priced name during a busy second, genuinely different trades collide on all three constantly, so this key silently drops real volume on top of also missing some true duplicates.`,
    followUp: `If the backup feed occasionally arrives with a sequence number gap (a message genuinely lost in transit, not a duplicate), how would you distinguish "missing because it was correctly deduped as a true duplicate" from "missing because the backup feed actually dropped that message"?`,
  },
  {
    id: "qr-cleaning-20261030-share-class-suffix-notation-mismatch",
    module: "cleaning",
    title:
      "Berkshire Hathaway's B shares join fine against one vendor as 'BRK.B' and silently fail against another using 'BRK-B' or 'BRK/B'",
    difficulty: "warmup",
    question: `You're joining your signal frame (tickers from vendor A, which writes share classes as "BRK.B") against a prices frame (vendor B, which writes "BRK-B") on a plain ticker merge. What happens to multi-class tickers, and would you even notice?`,
    thinking: `This isn't the same bug as ticker recycling (a symbol getting reused for a totally different company years later) -- here the company and share class are identical on both sides, it's purely a notation convention clash: dot, dash, or slash as the share-class separator, and some vendors drop the separator and suffix entirely ("BRKB"). A plain merge on ticker treats "BRK.B" and "BRK-B" as two unrelated strings, so the row just fails to match -- no error, no warning, it's indistinguishable from "this ticker legitimately isn't in the other dataset." Because multi-class tickers are a small minority of any universe (a handful of names: BRK.A/B, GOOG/GOOGL mechanically different but same family, BF.A/B), the resulting row count drop is small enough to not look alarming in a quick sanity check, which is exactly why it survives into production -- you lose a few specific names consistently, every single day, rather than failing loudly once.`,
    answer: `The merge silently drops every multi-class ticker where the two vendors use a different separator convention, because "BRK.B" and "BRK-B" are different strings to a plain join -- there's no error, just missing rows that look identical to "this name isn't covered." The fix is to normalize both sides to one canonical separator (or strip it entirely) before joining, and to specifically audit multi-class names post-merge rather than trusting an aggregate row-count check that a handful of missing names won't move much.`,
    python: `import pandas as pd

signal = pd.DataFrame({"ticker": ["AAPL", "BRK.B", "MSFT"], "score": [0.5, 0.3, 0.1]})
prices = pd.DataFrame({"ticker": ["AAPL", "BRK-B", "MSFT"], "close": [190.0, 410.0, 410.0]})

merged = signal.merge(prices, on="ticker", how="inner")
print(len(merged))  # 2, not 3 -- BRK.B / BRK-B never matched, no error raised

# normalize the separator on both sides before joining
def normalize_ticker(t: str) -> str:
    return t.replace(".", "").replace("-", "").replace("/", "").upper()

signal["ticker_norm"] = signal["ticker"].map(normalize_ticker)
prices["ticker_norm"] = prices["ticker"].map(normalize_ticker)
merged_fixed = signal.merge(prices, on="ticker_norm", how="inner")
print(len(merged_fixed))  # 3`,
    trap: `Trusting a merged row count that's "close enough" (2 out of 3, or 495 out of 500 names) as evidence nothing broke -- a small, consistent loss concentrated in multi-class names looks statistically unremarkable but is a real, fixable join bug, not noise.`,
    followUp: `GOOG and GOOGL aren't a separator mismatch -- they're genuinely different ticker strings for different voting-rights share classes of the same company. Would your normalize_ticker fix accidentally merge those two together, and why would that be wrong?`,
  },
  {
    id: "qr-cleaning-20261031-vendor-flips-bps-to-percent-silent-unit-change",
    module: "cleaning",
    title: "A vendor silently switches a column from basis points to percent, inflating values by 100x",
    difficulty: "hard",
    question: `Your fixed-income vendor's daily_spread_change field has always been in basis points (1 bp = 0.01%). After a vendor platform migration, you notice your spread-change-based signal's z-scores have exploded in magnitude starting from a specific date, but nothing else in the file format changed -- same column name, same dtype, no documentation update. What's the most likely explanation, and how do you confirm it?`,
    thinking: `A silent unit change is one of the nastiest data-quality bugs because it passes every schema check you'd normally run -- same column name, same dtype (float), same plausible sign and rough order of magnitude for SOME values, so a naive "is this column still numeric and in a sane range" test doesn't catch it. The tell here is that basis points and percent differ by exactly a factor of 100, and a vendor migration is exactly the kind of event where an internal unit convention can flip without anyone updating the schema doc, because the new pipeline's engineers may have defaulted to "percent" as their own internal convention without realizing downstream consumers expected bps. The confirmation isn't eyeballing a few rows -- spot values in a plausible range for EITHER unit can look fine individually -- it's checking whether the ratio of post-migration values to pre-migration values clusters tightly around 100 (or 0.01) across many rows, which a unit flip produces and a genuine regime change in spread volatility would not.`,
    answer: `The most likely cause is a silent unit change from basis points to percent (or vice versa) during the vendor's platform migration -- a 100x factor hiding inside an unchanged column name and dtype. Confirm it by comparing the ratio of values just after the migration date to values just before, for the same tickers under similar conditions: a clean ~100x (or ~0.01x) ratio across many rows points to a unit flip, whereas a real volatility regime change wouldn't produce such a uniform, exact ratio.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.date_range("2026-01-01", periods=10, freq="D")
pre_migration = rng.normal(0, 5, 5)                               # bps, vendor's old convention
post_migration = np.abs(pre_migration[-1:]) * 100 + rng.normal(0, 2, 5)  # same economics, now "percent" units

spread_change = pd.Series(np.concatenate([pre_migration, post_migration]), index=dates)

# a std ratio around the suspected break date flags a clean, large jump
pre_std = spread_change.loc[:"2026-01-05"].std()
post_std = spread_change.loc["2026-01-06":].std()
print(round(post_std / pre_std, 1))   # a clean large jump, not a gradual vol regime shift

# cross-check against an independent same-day source to pin the factor exactly
independent_source_bps = pre_migration[-1]
vendor_post_value = post_migration[0]
print(round(vendor_post_value / independent_source_bps, 1))   # near -100 or 100 confirms the unit, not the market`,
    trap: `"Fixing" it by clipping or winsorizing the now-huge values as outliers -- that masks the symptom while leaving every post-migration value wrong by a factor of 100, instead of dividing the whole post-migration segment by 100 at the source.`,
    followUp: `If you can't get vendor confirmation quickly, how would you design an automated daily check that catches the NEXT silent unit flip within a day, instead of weeks later?`,
  },
  {
    id: "qr-cleaning-20261101-isin-check-digit",
    module: "cleaning",
    title: "ISIN check-digit validation: catching a transcription error before it corrupts a join",
    difficulty: "core",
    question: `A vendor feed occasionally has a single mistyped character in its ISIN column, maybe from an upstream OCR step on scanned documents. A corrupted ISIN doesn't crash your pipeline; it just fails to match your reference security master on that row, and you've been treating those rows as "name not covered yet." How would you catch these before ingestion, using the ISIN's own structure?`,
    thinking: `An ISIN isn't an arbitrary string -- it's a 12-character code (a 2-letter country code, a 9-character alphanumeric national security identifier, and a trailing check digit), and that check digit is computed from the other 11 characters via a Luhn-like mod-10 algorithm specifically so a single-character transcription error is detectable without any external reference data at all. That's the key insight: validation here doesn't require a lookup, it's self-contained arithmetic baked into the identifier format on purpose, the same reason credit card numbers carry a check digit. Before you even attempt a join, recompute the check digit from the first 11 characters and compare it to the 12th; a mismatch flags a corrupted code with zero false negatives for single-digit errors, letting you route it to a manual-review queue instead of silently bucketing it as "not covered." This is a data-quality gate, not a replacement for actually resolving good ISINs against your security master.`,
    answer: `An ISIN's final character is a check digit computed from the preceding 11 via a mod-10 (Luhn-style) algorithm, so you can validate it with pure arithmetic and no reference data: expand letters to two-digit numbers (A=10 ... Z=35), run the Luhn doubling-and-digit-sum procedure, and compare to the trailing digit. Run this on ingestion, before any join; a mismatch means a corrupted code, which should go to manual review rather than being silently treated as "security not in our master."`,
    python: `def isin_check_digit_valid(isin: str) -> bool:
    isin = isin.strip().upper()
    if len(isin) != 12:
        return False

    # expand letters to two-digit numbers (A=10 ... Z=35), digits stay as-is
    expanded = "".join(str(ord(c) - 55) if c.isalpha() else c for c in isin)

    # Luhn mod-10: walking right to left, double every second digit
    total = 0
    for i, ch in enumerate(reversed(expanded)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
        total += d // 10 + d % 10   # sum the digits of a two-digit doubled value

    return total % 10 == 0

print(isin_check_digit_valid("US0378331005"))   # True  -- real AAPL ISIN
print(isin_check_digit_valid("US0378331006"))   # False -- last digit transcribed wrong`,
    trap: `Treating a failed join against the security master as proof the name just "isn't covered yet" -- that conflates two very different failure modes (a genuinely missing security vs a corrupted identifier for one you actually have), and only the check digit lets you tell them apart without manually investigating every miss.`,
    followUp: `CUSIPs use a similar but not identical mod-10 scheme. If you had both ISINs and CUSIPs for US securities and they disagreed on which one was corrupted, how would you decide which field to trust?`,
  },
  {
    id: "qr-cleaning-20261102-double-adjusted-splits",
    module: "cleaning",
    title:
      "Applying your own split-ratio adjustment on top of a vendor's already-adjusted close silently double-adjusts historical prices",
    difficulty: "hard",
    question: `Your vendor's "close" field is already split- and dividend-adjusted, but your pipeline also maintains its own corporate-actions table and multiplies historical prices by cumulative split ratios before computing returns, a step that made sense when you used a different, unadjusted data source. After switching vendors, a 2-for-1 split date shows a ~75% one-day "return" instead of ~0%. What happened, and how do you confirm which of two adjustment steps is the redundant one?`,
    thinking: `An adjusted close already bakes the split into every price before the split date, scaling historical prices down by the split ratio so the series stays continuous through the event -- exactly what your own corporate-actions adjustment step is also trying to do, so running both means the pre-split prices get divided by the split ratio twice, once by the vendor and once by your own code. For a 2-for-1 split, that's dividing by 2 twice instead of once, so the "adjusted" pre-split price ends up at roughly a quarter of its correct level, and the return computed across the split date looks like a huge, fake jump instead of the smooth crossing a correctly-adjusted series should show. The way to confirm which step is redundant is to check a known split date against both an adjustment-free pass and your pipeline's output: if the field you're treating as raw is actually already smooth across a known split, that's your signal it was adjusted before your code ever touched it.`,
    answer: `The vendor's close is already split-adjusted, and your pipeline's own corporate-actions step adjusts it again, so a 2-for-1 split gets divided out twice instead of once -- the pre-split price ends up near a quarter of its correct level, showing up as a large fake return exactly on the split date. Confirm it by checking whether the field feeding your adjustment step is already smooth across a known split date (adjusted) or shows the raw discontinuity (unadjusted) -- then adjust exactly once, whichever side is doing it.`,
    python: `import pandas as pd

# a 2-for-1 split on day index 2: true economic value is continuous across it
raw_price = pd.Series([100.0, 101.0, 51.0, 51.5, 52.0])   # halves at the split, unadjusted

# the VENDOR already adjusted this for you -- pre-split prices scaled down by 2
vendor_adjusted = pd.Series([50.0, 50.5, 51.0, 51.5, 52.0])   # smooth, no jump
split_ratio_on_day2 = 2.0

# WRONG: treating vendor_adjusted as if it were still raw, and adjusting it again
double_adjusted = vendor_adjusted.copy()
double_adjusted.iloc[:2] = double_adjusted.iloc[:2] / split_ratio_on_day2
print(double_adjusted.tolist())   # [25.0, 25.25, 51.0, 51.5, 52.0] -- a fake halving baked in again

fake_return = double_adjusted.pct_change().iloc[2]
print(round(fake_return, 3))   # roughly 1.02 -- a huge fictitious "return" on the split date

# RIGHT: adjust the actual raw series exactly once, or trust the vendor's
# adjusted field as-is and skip your own corporate-actions step entirely
correct_return = vendor_adjusted.pct_change().iloc[2]
print(round(correct_return, 3))   # near 0 -- correctly uneventful across the split`,
    trap: `Assuming "adjusted close" means the same adjustment pipeline across every vendor and is therefore always safe to layer your own logic on top of -- vendors differ in whether their default close field is adjusted at all, and a pipeline migrated from an unadjusted source can keep a now-redundant adjustment step nobody remembers to remove.`,
    followUp: `If a stock had both a split and a special dividend on the same effective date, and the vendor's adjustment handles the split correctly but not the special dividend, how would you detect that your remaining single-adjustment step is only partially correct rather than either fully right or fully redundant?`,
  },
  {
    id: "qr-cleaning-20261103-bond-price-32nds",
    module: "cleaning",
    title:
      "A Treasury bond price quoted in points-and-32nds (101-16) parsed as a plain decimal (101.16) silently misprices it by a fraction of a point",
    difficulty: "hard",
    question: `Your fixed-income feed reports a Treasury price as the string "101-16", meaning 101 and 16/32nds of a point (101.5). Your ingestion script does price = float(raw.replace("-", ".")), producing 101.16. How far off is that, is the error economically significant, and how do you parse it correctly?`,
    thinking: `Treasury (and most government bond) prices quote the fractional part in 32nds of a point, not as decimal digits, purely by market convention -- "16" after the hyphen means 16/32 = 0.5, not 0.16. Treating the hyphen as a decimal point and reading "16" as sixteen hundredths understates the true price by roughly 0.34 points (101.5 minus 101.16), which on a bond with, say, 1,000,000 face value is worth about 3,400 dollars of pure parsing error, not a rounding nuance -- for a desk pricing or P&Ling a book, that's a real, material misstatement hiding inside what looks like a successful float conversion with no error raised. The correct parse splits on the hyphen, treats the left side as whole points and the right side as an integer numerator over 32 (watching for a trailing plus sign meaning an extra half-32nd, i.e. 64ths, in some conventions), and adds them as a fraction, not as decimal digits.`,
    answer: `"101-16" means 101 points plus 16/32 = 101.5, not 101.16 -- treating the fraction as decimal digits understates the price by about 0.34 points, which is thousands of dollars of real mispricing on a typical face value, not a rounding error. Parse it by splitting on the hyphen, dividing the right-hand integer by 32 (handling a trailing plus sign as an extra half-tick, i.e. /64), and adding that fraction to the whole-points left side -- never treat the hyphenated suffix as a decimal.`,
    python: `def parse_32nds_price(raw: str) -> float:
    # "101-16" -> 101 + 16/32;  "101-16+" -> 101 + 16/32 + 1/64 (a half-tick convention)
    whole_str, frac_str = raw.split("-")
    whole = float(whole_str)
    half_tick = frac_str.endswith("+")
    frac_str = frac_str.rstrip("+")
    thirtyseconds = int(frac_str)
    fraction = thirtyseconds / 32.0 + (0.5 / 32.0 if half_tick else 0.0)
    return whole + fraction

# WRONG: treating the hyphen as a decimal point
wrong = float("101-16".replace("-", "."))
print(wrong)   # 101.16 -- not the real price, off by nearly 0.34 points

# RIGHT: parse the 32nds convention explicitly
right = parse_32nds_price("101-16")
print(right)   # 101.5

right_half_tick = parse_32nds_price("101-16+")
print(right_half_tick)   # 101.515625

face_value = 1_000_000
dollar_error = (right - wrong) / 100 * face_value
print(round(dollar_error, 2))   # roughly 3,400 dollars of pure parsing error`,
    trap: `Trusting that a conversion "worked" because float() ran without raising -- a decimal-point misread produces a plausible-looking number in the right ballpark, so nothing about the output itself signals the error; only knowing the market's quoting convention catches it.`,
    followUp: `Some agency and corporate bonds quote in decimal points instead of 32nds, and some Treasury feeds already pre-convert to decimal before you ever see them. How would you defend your parser against silently misapplying the 32nds convention to a feed that's actually already decimal?`,
  },
  {
    id: "qr-cleaning-20261104-float-precision-duplicate-rows",
    module: "cleaning",
    title: "Duplicate rows that differ only in the 10th decimal place",
    difficulty: "core",
    question: `You pulled the same day's price file from a vendor twice (an automated nightly job re-ran accidentally) and concatenated both pulls into one DataFrame. df.duplicated().sum() reports zero duplicates, even though you're confident the two pulls are the same underlying data. What's happening, and how do you actually find these near-duplicate rows?`,
    thinking: `duplicated() does an exact, bit-for-bit comparison on every column, and a vendor's API can return the "same" float value with a different last-few-bits representation across two calls -- maybe a different serialization path, a currency conversion applied in a different order, or just non-deterministic floating-point summation in whatever upstream system produced the file. These rows are IDENTICAL for any practical purpose but not identical in memory, so exact-match deduplication tools silently let every one of them through. The fix is to dedupe on a tolerance, not exact equality: round the float columns to a sensible precision (one that matches your actual data precision, e.g. 6 decimal places for a price) before calling duplicated(), or dedupe on a rounded KEY and keep the original row, rather than trying to make duplicated() itself tolerance-aware -- it isn't.`,
    answer: `duplicated() checks exact float equality, so two pulls of the same price that differ in the 15th significant digit due to floating-point noise register as distinct rows. Round the relevant columns to your data's real precision before deduplicating (or dedupe on a rounded copy and keep the original), rather than relying on duplicated() to recognize near-identical floats -- it was never designed to.`,
    python: `import pandas as pd

pull1 = pd.DataFrame({"ticker": ["AAPL"], "date": ["2026-11-03"], "close": [184.230000000001]})
pull2 = pd.DataFrame({"ticker": ["AAPL"], "date": ["2026-11-03"], "close": [184.23]})
combined = pd.concat([pull1, pull2], ignore_index=True)

print(combined.duplicated().sum())   # 0 -- exact float comparison misses this entirely

# RIGHT: round to the data's real precision before checking for duplicates
rounded = combined.assign(close=combined["close"].round(6))
is_dup = rounded.duplicated(subset=["ticker", "date", "close"])
print(is_dup.tolist())               # [False, True] -- now correctly caught
deduped = combined[~is_dup]`,
    trap: `Assuming df.duplicated().sum() == 0 proves a concat of two pulls introduced no redundancy -- it only proves no two rows are bit-for-bit identical, which silently fails the moment any float field has even one bit of representational drift between pulls.`,
    followUp: `If the vendor's two pulls differed not just in float precision but genuinely updated one field (say, volume got revised upward slightly in the second pull), would rounding-based deduplication correctly treat that as two distinct, meaningful rows, or would it wrongly collapse them too?`,
  },
  {
    id: "qr-cleaning-20261105-ticker-symbol-reuse-after-delisting",
    module: "cleaning",
    title: "A delisted company's ticker gets reassigned to an unrelated new company years later, and a ticker-keyed join silently splices two companies' histories together",
    difficulty: "hard",
    question: `You join a fundamentals table to a prices table on ticker alone, across many years of history. Later you notice one "company's" time series shows a sharp, permanent change in share count, sector, and country of incorporation on a specific date, with no corporate action recorded anywhere. What's the likely cause, and how do you guard against it?`,
    thinking: `Ticker symbols aren't permanent identifiers -- when a company delists (acquired, bankrupt, or just moved exchanges), the exchange is generally free to reassign that now-unused ticker to a completely unrelated company later, and nothing about the ticker string itself signals that a reassignment happened. A naive ticker-keyed join across a long history silently stitches Company A's early years directly onto Company B's later years as if they were one continuous entity, and because each company's individual rows are perfectly valid on their own, nothing throws an error -- the bug only shows up as one "company's" series having an impossible, unexplained jump in things that should never change (sector, country, share-count scale) on one date, which is exactly the kind of discontinuity a careless analyst might misattribute to a vendor data error rather than a key collision across two entities. The fix is to never trust ticker as a long-horizon stable key: use a permanent identifier exchanges and vendors guarantee is never reused (PERMNO, FIGI, or a vendor's internal security ID), joined through a date-aware ticker-to-ID crosswalk, so the same ticker string correctly maps to different permanent IDs depending on which date you're asking about.`,
    answer: `Exchanges reuse ticker symbols after a company delists, so a ticker-keyed join across a long history can silently splice an unrelated later company's rows onto an earlier, different company's rows with no error at all -- the giveaway is an unexplained, permanent jump in something structural (sector, country, share count) with no recorded corporate action. Fix by keying on a permanent identifier that's never reused (PERMNO, FIGI, or a vendor's internal security ID) via a date-aware ticker-to-ID crosswalk, rather than trusting the ticker string across years of history.`,
    python: `import pandas as pd

# ticker "ZZZX" belonged to Company A until it delisted in 2019, then got
# reassigned to unrelated Company B starting in 2023 -- same string, two entities
prices = pd.DataFrame({
    "ticker": ["ZZZX", "ZZZX", "ZZZX", "ZZZX"],
    "date": pd.to_datetime(["2018-06-01", "2018-12-01", "2023-03-01", "2023-09-01"]),
    "close": [42.10, 45.00, 11.20, 11.80],
})
fundamentals = pd.DataFrame({
    "ticker": ["ZZZX", "ZZZX"],
    "date": pd.to_datetime(["2018-06-01", "2023-03-01"]),
    "sector": ["Industrials", "Biotech"],   # the discontinuity that should raise suspicion
    "permanent_id": ["PERMNO_11111", "PERMNO_99999"],   # correctly distinct entities
})

# WRONG: joining on ticker alone silently treats both as one continuous company
naive = prices.merge(fundamentals, on=["ticker", "date"])
print(naive[["date", "sector"]])   # sector flips with no corporate action to explain it

# RIGHT: a permanent-ID crosswalk catches that ZZZX maps to two different entities
crosswalk = fundamentals[["ticker", "date", "permanent_id"]]
distinct_entities = crosswalk["permanent_id"].nunique()
print("distinct entities behind ticker ZZZX:", distinct_entities)   # 2 -- the real flag`,
    trap: `Spotting the discontinuity and "fixing" it by treating it as a one-off data error (a bad sector tag, a stale country field) and patching that single field, rather than recognizing the ticker now refers to a structurally different company from that date forward, leaving every other field silently mismatched too.`,
    followUp: `If your universe construction logic filters "all history for ticker ZZZX" to build one continuous backtest security, what specific symptom would alert you that you've accidentally built a Frankenstein security out of two real companies, before it corrupts a return calculation?`,
  },
  {
    id: "qr-cleaning-20261106-split-adjusted-price-raw-volume-mismatch",
    module: "cleaning",
    title: "Computing dollar volume from a split-adjusted price and an un-adjusted volume column",
    difficulty: "warmup",
    question: `You compute daily dollar volume as price times volume to rank stocks by liquidity, using your vendor's price and volume columns. For one name, the HISTORICAL dollar volume before a 2-for-1 split looks exactly half of what the raw trade tickets show, even though nothing about how that stock traded back then actually changed. What went wrong, and how do you fix the calculation?`,
    thinking: `Before blaming the market, ask whether your two input columns are adjusted consistently with each other, not just whether each one individually looks adjusted. A split doubles share count and halves price, leaving the actual dollar value traded unchanged on the split date itself. If your vendor's price column is back-adjusted for the split but your volume column is not retroactively adjusted, multiplying the two together produces a dollar figure that is wrong by exactly the split ratio from that point on, not a one-day blip but a lasting level shift in your liquidity ranking. The fix is a consistency check, not a one-off patch: price and volume must be adjusted on the same basis, and the easiest sanity check is that correctly computed dollar volume should never show a clean halving or doubling that exactly matches a known corporate action ratio on the action's effective date.`,
    answer: `Price and volume were adjusted inconsistently: the price series was back-adjusted for the split so it looks continuous historically, while volume stayed on raw, un-adjusted share counts, so the product is off by exactly the split ratio, not a true liquidity change. Fix by confirming price and volume use the same adjustment basis before multiplying, and treat any dollar-volume jump that exactly matches a known corporate-action ratio as a red flag to check adjustment consistency, not a real market event.`,
    python: `import pandas as pd

# a 2-for-1 split effective on day 3: historical price gets rescaled down,
# shares outstanding effectively double from that date forward
raw_price = pd.Series([100.0, 101.0, 50.5, 50.8], name="price")
raw_volume = pd.Series([1_000_000, 1_050_000, 2_000_000, 2_100_000], name="volume")

split_factor = 2.0
adj_price = raw_price.copy()
adj_price.iloc[:2] = raw_price.iloc[:2] / split_factor   # pre-split days rescaled for continuity

# vendor's volume column is NOT retroactively adjusted at all
unadjusted_volume = raw_volume

# WRONG: mixing adjusted price with raw volume misstates dollar volume
# by the split factor on every day the two bases disagree
wrong_dollar_vol = adj_price * unadjusted_volume

# RIGHT: put both series on the SAME basis -- here, raw-as-traded for each day
right_dollar_vol = raw_price * raw_volume
print(wrong_dollar_vol.tolist())
print(right_dollar_vol.tolist())`,
    trap: `Only checking whether your PRICE column is adjusted and assuming volume must be on the same basis, without separately verifying the vendor's volume adjustment convention -- vendors routinely adjust price and volume on different schedules, or adjust one and not the other at all, and the two columns can look individually reasonable while being inconsistent with each other.`,
    followUp: `If instead of a clean split you had a stock buyback that changed shares outstanding but NOT the split-adjustment factor the vendor uses for price, would dollar volume still be affected the same way, or is that a genuinely different kind of inconsistency?`,
  },
  {
    id: "qr-cleaning-20261107-matrix-priced-bond",
    module: "cleaning",
    title: "A thinly-traded corporate bond's daily 'price' is a matrix-priced estimate, not a traded print -- treating it like an equity close inflates apparent liquidity and understates risk",
    difficulty: "core",
    question: `You're building a cross-asset factor panel that includes corporate bonds alongside equities, using each instrument's vendor-supplied daily close. The bond closes look smooth and well-behaved day to day -- smoother, in fact, than the equities. Should that smoothness reassure you, and what do you check before trusting a bond's daily return the way you'd trust a stock's?`,
    thinking: `An equity close is (almost always) an actual traded print at a specific time, but most corporate bonds trade too infrequently for that -- a large fraction of bond vendor "closes" are matrix prices, model estimates built from a pricing curve, comparable-bond spreads, and the last observed trade, refreshed daily whether or not the bond actually traded that day. That's exactly why the series looks unnaturally smooth: a model-generated price changes gradually by construction, so low observed volatility is a symptom of stale or synthetic pricing, not evidence of a genuinely low-risk instrument, and it will badly understate true risk and badly overstate apparent Sharpe if you treat it like a real traded return series. Before trusting it, you need the vendor's pricing-source flag (trader-priced vs matrix-priced vs evaluated) and ideally the actual trade count for that day -- the same autocorrelation-and-unsmoothing logic used for stale hedge fund NAVs applies directly here.`,
    answer: `A corporate bond's daily close is frequently a matrix-priced model estimate rather than an actual trade, and model-generated prices are smooth by construction -- so low observed day-to-day volatility in a bond series is a sign of stale or synthetic pricing, not genuinely low risk, and will overstate Sharpe and understate true volatility if used uncritically. Check the vendor's pricing-source flag (traded vs evaluated/matrix) and the day's actual trade count before trusting a bond return the way you'd trust an equity close, and consider unsmoothing the series if most days are matrix-priced.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 250

# a genuinely traded equity: real daily noise
equity_ret = rng.normal(0.0003, 0.012, n)

# a matrix-priced bond: true latent return is similarly risky, but the
# vendor "smooths" it by blending today's true value with yesterday's
# reported price whenever the bond didn't actually trade (most days)
true_bond_ret = rng.normal(0.0002, 0.010, n)
traded_today = rng.random(n) < 0.15          # only ~15% of days have a real print
reported_price = np.zeros(n)
reported_price[0] = 100.0
for t in range(1, n):
    true_price = reported_price[t - 1] * (1 + true_bond_ret[t])
    if traded_today[t]:
        reported_price[t] = true_price       # real print: fully updates
    else:
        reported_price[t] = 0.9 * reported_price[t - 1] + 0.1 * true_price  # matrix smoothing

reported_bond_ret = pd.Series(reported_price).pct_change().dropna()

print("equity annualized vol:", round(equity_ret.std() * np.sqrt(252), 3))
print("reported bond annualized vol:", round(reported_bond_ret.std() * np.sqrt(252), 3))
print("reported bond return autocorrelation (lag 1):", round(reported_bond_ret.autocorr(), 3))
# the reported bond series shows much lower vol and strong positive
# autocorrelation -- both are symptoms of smoothing, not safety`,
    trap: `Concluding the bond sleeve "diversifies" the book because its measured correlation to equities looks low -- stale, smoothed prices mechanically suppress measured correlation and volatility together, so an allocation decision built on that measured correlation will be sized wrong the moment the bond actually trades and catches up to its true price.`,
    followUp: `If you unsmoothed the bond series using a simple AR(1) correction (assuming today's reported return is theta times yesterday's reported return plus (1-theta) times today's true return), how would you estimate theta from the data you actually have, without ever observing the true latent return directly?`,
  },
  {
    id: "qr-cleaning-20261108-ffill-halt-vs-missing-price",
    module: "cleaning",
    title: "Forward-filling a NaN close price treats a trading halt and a vendor's missing print as the same kind of gap, when only one of them actually means 'the price did not move'",
    difficulty: "hard",
    question: `A stock's close price is NaN for three consecutive days in your vendor feed. You ffill() it and move on. Under what circumstance is that actually the right thing to do, and under what circumstance does it quietly corrupt your data in a way that's hard to detect later?`,
    thinking: `A NaN close has several possible causes that all look identical in the column but mean very different things: a genuine trading halt (circuit breaker, pending material news, regulatory halt) where no print happened because the market was literally closed to this name, making the previous close a defensible estimate of value; a vendor feed gap on a day the stock traded completely normally, where ffill fabricates a flat day that overwrites a real, unknown price move and will distort any return or volatility computed across that gap; or the stock having delisted entirely, where ffill makes a dead name look like it's still quietly trading forever. Since the NaN pattern alone can't tell you which case you're in, you need an independent halt log or listing-status feed to decide, rather than letting a generic fillna operation make that call implicitly.`,
    answer: `ffill is defensible only when the gap corresponds to a genuine trading halt, where "no print" really does mean "price didn't move." It's wrong when the NaN is a vendor data gap on a day the stock traded normally (it fabricates a flat day over an unknown real move) or when the stock has delisted (it makes a dead name look like it's still trading). Cross-check against an independent halt/listing-status log before filling, rather than trusting the NaN pattern itself to tell you which case you're in.`,
    python: `import pandas as pd

idx = pd.date_range("2026-03-02", periods=7, freq="B")
close = pd.Series([100.0, None, None, 103.0, None, None, None], index=idx)

halted_days = pd.to_datetime(["2026-03-03", "2026-03-04"])  # a real 2-day trading halt
delisted_after = pd.Timestamp("2026-03-09")  # no genuine trading after this date

# only fill NaNs that fall on a KNOWN halt day and before delisting --
# every other NaN stays NaN, flagged for investigation instead of silently filled
fillable = close.index.isin(halted_days) & (close.index <= delisted_after)
mask = close.isna() & fillable
filled = close.copy()
filled[mask] = close.ffill()[mask]

print(pd.DataFrame({"raw": close, "naive_ffill": close.ffill(), "halt_aware": filled}))
# naive_ffill fills every gap including the days after delisting;
# halt_aware leaves the unexplained trailing 3-day gap as NaN to investigate`,
    trap: `Treating a long run of consecutive NaNs as self-evidently "the same kind of gap" just because they're contiguous -- a halt and a vendor outage can both last several days and look identical in the raw column, so the only way to tell them apart is an external reference, never the NaN pattern itself.`,
    followUp: `If the halt-aware fill left the trailing 3-day gap as NaN and your downstream code computes daily log returns with the default NaN-dropping behavior, would that silently throw away three days from a volatility calculation, or produce something worse than silence?`,
  },
  {
    id: "qr-cleaning-20261109-ab-feed-duplicate-trades",
    module: "cleaning",
    title: "A/B feed arbitration: deduplicating redundant trade prints across two multicast lines without a naive value-based dedupe",
    difficulty: "core",
    question: `Your exchange publishes every trade twice -- once on a primary multicast line (feed A), once on a redundant backup line (feed B) -- so you can recover a trade if one line drops a packet. Your raw tick capture subscribes to both for safety and now has roughly double the trade count it should. What field do you dedupe on, and why is a naive dedupe on (timestamp, price, size) unsafe?`,
    thinking: `The exchange's own sequence number is the right key because it uniquely identifies a single logical trade event regardless of which physical line it arrived on -- feed A and feed B carry the SAME sequence number for the same trade, so grouping on it collapses exactly the A/B duplicate pair and nothing else. Deduping on (timestamp, price, size) instead treats sameness of VALUES as a proxy for sameness of EVENT, which breaks down constantly in liquid names: two genuinely different trades can easily print at the identical price and size within the same timestamp bucket (a resting order getting hit twice in a row at the same level), and a naive value-based dedupe silently throws one of those real, distinct trades away as if it were the duplicate, corrupting volume and trade-count statistics in a way that looks clean but is quietly wrong.`,
    answer: `Dedupe on the exchange's own sequence number (or message ID), not on (timestamp, price, size) -- the sequence number is identical across the A and B copies of the same logical trade, while timestamp/price/size can collide between two genuinely different trades at the same price level, especially in liquid names. A value-based dedupe silently drops real, distinct trades that happen to match on those fields; a sequence-number dedupe only ever drops the actual redundant copy.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "feed": ["A", "B", "A", "B", "A"],
    "seq": [101, 101, 102, 102, 103],      # same trade -> same seq, across feeds
    "timestamp": ["09:30:00.100"] * 5,
    "price": [100.00, 100.00, 100.00, 100.00, 100.00],  # two DIFFERENT real trades
    "size": [100, 100, 100, 100, 100],                  # tie at the same level
})

# WRONG: identical timestamp/price/size for seq 102 and 103 look like duplicates
naive = ticks.drop_duplicates(subset=["timestamp", "price", "size"])
print("naive dedupe keeps", len(naive), "rows -- drops a REAL third trade")

# RIGHT: sequence number is the actual identity of the logical trade event
correct = ticks.drop_duplicates(subset=["seq"])
print("seq-based dedupe keeps", len(correct), "rows -- the true trade count")`,
    trap: `Assuming a tighter timestamp (microsecond precision) makes the value-based dedupe safe -- two real trades can print in the SAME microsecond at the same price and size during a burst of activity against a resting order, so no amount of timestamp precision fixes a key that doesn't include the exchange's own notion of trade identity.`,
    followUp: `If feed A and feed B occasionally disagree on the reported timestamp for the same sequence number by a few microseconds (clock drift between the two lines), which feed's timestamp should you keep as the trade's "true" time, and does it matter for anything downstream of simple trade counting?`,
  },
  {
    id: "qr-cleaning-20261110-whitespace-ticker-join-miss",
    module: "cleaning",
    title: "Trailing whitespace in a vendor's ticker column silently breaks every join that looks like it should match",
    difficulty: "warmup",
    question: `You're merging a prices table and a fundamentals table on ticker. Both clearly contain "AAPL" when you print them, but the merge comes back with almost no matches. What's a common, easy-to-miss cause, and how do you check for it?`,
    thinking: `A string column loaded from a flat file or a legacy export can carry trailing (or leading) whitespace that a plain print or a quick eyeball check doesn't reveal, because most display paths trim or don't visually render a trailing space -- so "AAPL" and "AAPL " print identically but are NOT equal as strings, and a merge is an exact-equality operation under the hood, so every one of those rows silently fails to match with no error or warning at all. This is exactly the kind of bug that's invisible by inspection and only shows up as a symptom one step removed -- a suspiciously low match rate -- so the right instinct isn't to stare harder at printed values, it's to directly measure string length or run .str.strip() defensively and see if the match rate changes.`,
    answer: `A likely cause is trailing or leading whitespace on one side's ticker strings -- "AAPL" and "AAPL " print identically but aren't equal, so an exact-match merge silently drops them with no error. Check by comparing .str.len() across the two columns for the same-looking ticker, or just defensively .str.strip() both key columns before merging and see if the match rate jumps.`,
    python: `import pandas as pd

prices = pd.DataFrame({"ticker": ["AAPL", "MSFT ", "GOOG"], "price": [190.0, 410.0, 165.0]})
fundamentals = pd.DataFrame({"ticker": ["AAPL", "MSFT", "GOOG"], "pe": [31.2, 35.0, 24.1]})

# WRONG: looks fine printed, but "MSFT " != "MSFT" as strings
naive = prices.merge(fundamentals, on="ticker", how="inner")
print("naive merge matched rows:", len(naive))  # only 2 of 3 -- MSFT silently dropped

# diagnose: string length reveals the invisible trailing space
print(prices["ticker"].str.len().tolist())  # [4, 5, 4] -- MSFT is one character too long

# RIGHT: strip both sides defensively before keying a join on them
fixed = prices.assign(ticker=prices["ticker"].str.strip()).merge(fundamentals, on="ticker", how="inner")
print("fixed merge matched rows:", len(fixed))  # 3`,
    trap: `Trying to fix this by eyeballing the printed values harder, or adding more rows to inspect -- the bug is invisible at the level of a normal print; it only shows up as an aggregate symptom (a suspiciously low match count), so the fix is a defensive habit (always strip string join keys) rather than a one-off visual re-check.`,
    followUp: `If the whitespace issue is specific to one vendor feed and recurring, would you rather fix it once at ingestion time or defensively strip every string key right before every merge -- and what's the risk of only doing the latter?`,
  },
  {
    id: "qr-cleaning-20261111-trust-action-type-not-ratio",
    module: "cleaning",
    title: "A corporate-action feed mislabels a reverse split as a spinoff, and trusting the TYPE field instead of the price/volume ratio corrupts the whole series",
    difficulty: "hard",
    question: `Your corporate-actions feed has a row for ticker XYZ on a given date with action_type="SPINOFF" and a ratio field of 0.1. You apply your spinoff-handling logic (which adjusts shares outstanding but leaves price alone) instead of your split-handling logic (which would divide historical prices by the ratio). The resulting price series has a 10x discontinuity on that date. What's actually happening, and why shouldn't the fix be "handle spinoffs better"?`,
    thinking: `A ratio of 0.1 with a 10x price jump is the signature of a 1-for-10 REVERSE split, not a spinoff -- spinoffs carve a subsidiary out into a new, separately-traded security and leave the parent's own price continuous (modulo a typically small value adjustment), they don't produce a 10x jump in the parent's own price series. The feed's action_type field is itself just vendor-supplied metadata, and vendor feeds mislabel action types more often than people expect, especially around corporate actions bundled together (a reverse split announced alongside a name change, say). The robust engineering habit is to never dispatch cleaning logic purely off a label -- cross-check the labeled action against what the PRICE DATA itself implies (a split/reverse-split leaves a sharp, ratio-sized jump in raw price with continuous market cap; a spinoff leaves price roughly continuous with a drop in market cap attributable to the spun-off entity's value) and flag mismatches for manual review instead of blindly trusting either source alone.`,
    answer: `A 0.1 ratio producing a 10x price discontinuity is the signature of a reverse split, not a spinoff -- the feed's action_type label is wrong, and applying spinoff logic (adjust shares, leave price alone) to a reverse split leaves the historical price series unadjusted and badly discontinuous. The fix isn't "handle spinoffs better," it's to validate the labeled action type against what the price and volume data actually imply (split-sized jump with continuous market cap vs. roughly continuous price with a market-cap step down) and flag disagreements instead of trusting either source blindly.`,
    python: `import pandas as pd
import numpy as np

prices = pd.Series([10.0, 10.2, 101.5, 102.0], index=pd.date_range("2026-01-01", periods=4),
                    name="raw_price")
shares_out = pd.Series([1e9, 1e9, 1e8, 1e8], index=prices.index)  # drops 10x same day

ratio_on_action_date = prices.iloc[2] / prices.iloc[1]   # price jump actually observed
shares_ratio = shares_out.iloc[1] / shares_out.iloc[2]    # inverse move in share count
market_cap = prices * shares_out

print("price ratio on action date:   ", round(ratio_on_action_date, 2))   # ~9.95 -- split-sized jump
print("shares ratio on action date:  ", round(shares_ratio, 2))           # ~10   -- consistent with a 1-for-10 reverse split
print("market cap continuous across the date:", np.allclose(market_cap.iloc[1], market_cap.iloc[2], rtol=0.05))
# True -- market cap barely moves, which is NOT what a real spinoff (a value carve-out) would look like
# conclusion: the price/share data itself says "reverse split," contradicting the feed's "SPINOFF" label`,
    trap: `Assuming the feed's labels are reliable because the ratio FIELD happens to be numerically correct (0.1 is in fact the right split ratio) -- a correct number attached to the wrong action TYPE is more dangerous than an obviously garbled number, because it passes a naive "is the ratio sane" check while still triggering the wrong adjustment code path.`,
    followUp: `If you build an automated cross-check like this into your corporate-actions pipeline, what threshold would you use to decide "flag for manual review" vs. "trust the label" -- and would you rather be conservative (flag often, more manual work) or permissive (flag rarely, risk a silent corruption) for a feed that drives live trading signals?`,
  },
  {
    id: "qr-cleaning-20261112-dividend-withholding-tax-double-count",
    module: "cleaning",
    title: "Gross vs net dividend: a vendor field that silently doubles your total return",
    difficulty: "warmup",
    question: `A vendor's corporate-actions file has two columns for the same ex-dividend event: dividend_gross and dividend_net, net of withholding tax. Your total-return adjustment sums both columns as the day's payout. What is wrong with that, and how should you actually pick the dividend amount to use?`,
    thinking: `Before touching the data, ask what the two numbers actually represent: gross is the full declared dividend per share, net is what a shareholder actually receives after the issuing country withholds tax at the source -- they are two measurements of the SAME single cash event, not two separate payments, so adding them double-counts it. The right mental model is to pick exactly one convention and hold your whole universe to it. A total-return series built for a taxable domestic investor typically uses net, what you would actually receive; a series meant to represent the company's own stated distribution policy, or to compare across countries with different withholding regimes, uses gross. The real interview point is catching "two columns, one event" before writing a single line of code, since no amount of careful pandas fixes a wrong mental model of what the columns mean.`,
    answer: `Gross and net are two measurements of the same one dividend event -- net is gross minus withholding tax -- so they should never be summed, only one should be used, picked consistently across the whole universe. Use net if you are modeling what a taxable domestic holder actually receives, gross if you need the issuer's stated distribution policy or are comparing across countries with different withholding rates. Then plug that single chosen amount into your usual total-return adjustment factor.`,
    python: `import pandas as pd

div = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"],
    "ex_date": pd.to_datetime(["2026-05-15", "2026-08-14"]),
    "dividend_gross": [0.26, 0.26],
    "dividend_net": [0.221, 0.221],  # 15% withholding already removed
})

# WRONG: summing both treats one cash event as two separate payments
# and silently doubles the total-return drag or boost.
# div["payout_wrong"] = div["dividend_gross"] + div["dividend_net"]

# RIGHT: pick one convention for the whole pipeline and document it.
# Using net here models what a taxable holder actually received.
div["dividend_used"] = div["dividend_net"]

prices = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"],
    "ex_date": pd.to_datetime(["2026-05-15", "2026-08-14"]),
    "close_cum": [189.50, 194.10],  # cum-dividend close on the ex-date
})

merged = prices.merge(div[["ticker", "ex_date", "dividend_used"]], on=["ticker", "ex_date"])
# standard total-return adjustment factor for one ex-date event
merged["adj_factor"] = (merged["close_cum"] - merged["dividend_used"]) / merged["close_cum"]
print(merged)`,
    trap: `The warmup-level trap is summing the two columns because both have dividend in the name and look like two legitimate payments. The sneakier version of the same mistake shows up in a global fund that mixes US stocks, near-zero withholding for a US holder, with names from a market like Switzerland or Germany, where withholding runs 35% or 26%, and applies ONE column choice uniformly across the whole universe -- gross overstates total return wherever the pipeline elsewhere assumes net, and net understates it for non-US names if you are building a pre-tax benchmark.`,
  },
  {
    id: "qr-cleaning-20261113-notional-vs-share-volume",
    module: "cleaning",
    title: "A venue reports daily volume in notional currency while another reports raw share count, silently breaking a cross-market ADV comparison",
    difficulty: "hard",
    question: `You're building a universe filter that requires average daily volume (ADV) above some threshold, pulling volume from two different vendor feeds -- one for US equities, one for a European market. The filter looks fine for US names but keeps including European penny-stock-like names that should obviously fail a liquidity screen. What's the likely cause?`,
    thinking: `Before trusting any "volume" column across markets, check its UNITS, because volume is not a standardized concept across data vendors or exchanges -- some report share or contract count (the US convention), while others, including a number of European venues and some consolidated tape providers, report traded NOTIONAL value (price times shares, in local currency) directly. If your filter compares both columns as if they were share counts, a European stock trading at a high enough price, with genuinely modest share-count liquidity, can show a "volume" number inflated by its own price, large enough to clear your threshold even though actual tradable depth is thin. The fix is normalizing both feeds to the SAME unit -- usually dollar or notional ADV, computed explicitly as price times shares for the share-count feed -- rather than trusting a same-named column to mean the same thing across vendors.`,
    answer: `"Volume" isn't a standardized unit across data vendors -- US feeds typically report share count, while some European or consolidated feeds report traded notional value directly. Treating both as share counts (or both as notional) without checking each vendor's documented convention lets a high-priced, genuinely illiquid name's notional-based volume look artificially large. Normalize both feeds to the same explicit unit, usually dollar ADV computed as price times shares, before comparing across markets.`,
    python: `import pandas as pd

# vendor A (US): volume is SHARE COUNT
us = pd.DataFrame({"ticker": ["AAPL"], "close": [180.0], "volume": [50_000_000]})

# vendor B (europe): volume is already NOTIONAL (local currency), not shares
eu = pd.DataFrame({"ticker": ["XYZ"], "close": [900.0], "volume": [45_000_000]})

# comparing these two "volume" columns directly treats them as the same unit --
# that is the bug. normalize both to dollar/notional ADV explicitly instead.
us_notional_adv = us["close"] * us["volume"]
eu_notional_adv = eu["volume"]  # already notional -- do NOT multiply by close again

print("US notional ADV:", us_notional_adv.iloc[0])
print("EU notional ADV (already in local currency):", eu_notional_adv.iloc[0])
# the wrong comparison (us["volume"] vs eu["volume"]) compares shares to currency`,
    trap: `Multiplying price times volume for EVERY feed uniformly "just to be safe" -- if a feed's volume column is already notional, multiplying it by price again doesn't fix the unit mismatch, it compounds it into a completely different, meaningless number.`,
    followUp: `How would you detect this kind of unit mismatch automatically, before it reaches a universe filter, for a new vendor feed you've never onboarded before?`,
  },
  {
    id: "qr-cleaning-20261114-dividend-type-collision",
    module: "cleaning",
    title: "A special dividend and a regular dividend landing on the same ex-date break a (ticker, ex_date) join-key assumption",
    difficulty: "hard",
    question: `Your corporate-actions feed has two rows for the same ticker on the same ex-date: one tagged "regular" dividend of $0.50/share and one tagged "special" dividend of $2.00/share. Your total-return adjustment code joins corporate actions onto the price panel on (ticker, ex_date) and expects at most one row per key. What breaks, and how do you fix the join?`,
    thinking: `The moment you see two legitimately distinct real-world events sharing what you assumed was a unique key, the bug isn't in the data, it's in your assumption that (ticker, ex_date) uniquely identifies a corporate action. A regular and a special dividend are both real cash distributions a shareholder actually received on the same date -- they are NOT duplicates to be deduplicated, and they are NOT alternatives where you pick one. If your merge expects a one-to-one match and silently keeps only one row (via a drop_duplicates on the join key, or an unintentional many-to-one merge that just takes the last match), your total-return series understates the true distribution by whichever amount got dropped. The fix is to aggregate BEFORE joining: group by (ticker, ex_date) and sum the dividend amounts across types first, so the join key really is unique by the time it meets the price panel, and keep the type field around separately for anyone who needs to distinguish regular income from a one-off special payout.`,
    answer: `Don't deduplicate on (ticker, ex_date) -- both rows are real, additive cash distributions. Group by (ticker, ex_date) and sum the dividend amounts first, producing one row per key with the type breakdown preserved in separate columns if needed, then join that aggregated table onto the price panel. Checking merge()'s validate parameter for a one-to-one join would have caught the silent collision immediately instead of just quietly losing a row.`,
    trap: `Fixing the merge error by adding drop_duplicates(subset=["ticker", "ex_date"]) -- it makes the error go away, but arbitrarily keeps whichever row came first or last and silently discards a real cash distribution, understating every subsequent total-return calculation for that stock.`,
    followUp: `How would you distinguish this case (two genuinely different dividends, same date) from an actual data error where the same dividend was ingested twice from two separate file drops?`,
  },
  {
    id: "qr-cleaning-20261115-rolling-mad-bad-tick-filter",
    module: "cleaning",
    title: "Filtering a single fat-finger print with a rolling median and MAD, instead of a fixed percent-move threshold",
    difficulty: "core",
    question: `A single bad print -- a trade reported at 10x the surrounding price, probably a fat-finger or feed glitch -- shows up in your tick data. A fixed threshold like "reject any tick more than 5% away from the previous tick" works for liquid names but constantly false-positives on names that are legitimately volatile intraday. What's a better filter?`,
    thinking: `A fixed percent-move threshold has no idea what "normal" looks like for this name right now -- it's the same bar for a stock that moves 0.1% a minute and one that moves 2%. You want a threshold that adapts to recent local volatility, which argues for a rolling window. But don't build that threshold from rolling mean and standard deviation: a single bad print is exactly the kind of outlier that inflates standard deviation the most, so the more extreme the bad tick, the more it widens its own acceptance band, making the filter LESS likely to catch it. Median and MAD (median absolute deviation from the median) barely move when one point out of a window of fifty is wild, which is the robustness property you need -- the yardstick shouldn't be built out of the same data you're trying to flag as bad.`,
    answer: `Use a rolling median and MAD instead of rolling mean and standard deviation, and flag a tick as bad if it's more than roughly 6-10 scaled MADs from the rolling median. MAD is robust to the very outliers you're filtering, so one bad print doesn't inflate its own acceptance band the way it would with standard deviation, and the threshold adapts to each name's recent local volatility instead of using one fixed percent for every stock.`,
    python: `import pandas as pd

prices = pd.Series([100.1, 100.3, 100.2, 1002.0, 100.4, 100.5, 100.3])  # one fat-finger print

# trailing-only window -- no future prints involved in judging a past tick
window = 7
rolling_median = prices.rolling(window, min_periods=3).median()

# MAD: median of the absolute deviations from the rolling median -- this
# barely reacts to the single outlier, unlike rolling std would
abs_dev = (prices - rolling_median).abs()
rolling_mad = abs_dev.rolling(window, min_periods=3).median()

# 1.4826 rescales MAD to be comparable to a standard deviation under a
# normal distribution, so "6 scaled MADs" reads like a familiar "6 sigma"
scaled_mad = 1.4826 * rolling_mad
z_robust = abs_dev / scaled_mad

is_bad_tick = z_robust > 6
print(prices[is_bad_tick])`,
    trap: `Building the threshold from rolling mean and standard deviation instead of median and MAD -- the single huge outlier you're trying to catch is exactly what inflates std the most, so the filter gets LESS sensitive to the biggest, most obvious bad ticks, the opposite of what you want.`,
    followUp: `How would you adapt this filter for a name that's genuinely in a fast-moving regime (earnings, a halt reopening) where several consecutive real prints are all far from the recent median?`,
  },
  {
    id: "qr-cleaning-20261116-zero-volume-administrative-print",
    module: "cleaning",
    title: "A consolidated-tape print with volume=0 (an administrative message, not a trade) silently pollutes a 'last price' calc that assumes every row is a trade",
    difficulty: "hard",
    question: `Your raw tick file has a "trade" table where almost every row has volume greater than zero, but a small fraction have volume equal to zero. You've been computing each stock's daily "last price" as the price of the last row for that day, sorted by timestamp. What's probably going on with the volume-zero rows, and why does ignoring them bias your last price?`,
    thinking: `A consolidated feed carries more than just executed trades through the same message schema -- some venues push administrative or informational prints (opening indications, zero-size corrections, housekeeping messages tied to the NBBO) through an identical record shape to a real trade, just with size set to zero. If you sort by timestamp and blindly take the last row of the day without filtering on size, you risk picking up one of these non-trade rows as your "close," and because they're administrative, the price field on them isn't guaranteed to reflect the last real execution at all -- it can be stale or a placeholder carried over from an earlier message. The fix is to filter to volume greater than zero before taking "last," and more robustly, to prefer the exchange's own flagged official-close field over a reconstruction from raw ticks whenever one exists.`,
    answer: `Rows with volume equal to zero are very likely administrative or informational messages riding the same schema as a trade, not executed trades, so their price field can be stale or meaningless. Filter to volume greater than zero before taking the day's last price, and where the feed is the primary source of truth, prefer the exchange's own official-close field over a reconstruction from raw ticks.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "ticker": ["AAPL"] * 5,
    "ts": pd.to_datetime(["09:30", "09:31", "15:59", "16:00", "16:00:01"]),
    "price": [190.0, 190.5, 191.2, 191.2, 0.0],
    "volume": [500, 300, 200, 0, 0],   # the last two rows are zero-volume
})

# WRONG: taking the literal last row of the day assumes every row is a trade
naive_close = ticks.sort_values("ts").iloc[-1]["price"]
print("naive close:", naive_close)  # grabs the administrative 0.0 print

# RIGHT: filter to real trades (volume > 0) before taking "last"
real_trades = ticks[ticks["volume"] > 0]
true_close = real_trades.sort_values("ts").iloc[-1]["price"]
print("true close:", true_close)`,
    trap: `Assuming volume-zero rows are just a data-quality nuisance to drop everywhere -- they're often a legitimate part of the feed with their own meaning, so the right move is filtering them OUT of trade-based calcs like "close" and "VWAP," not deleting them from the dataset entirely in case something downstream actually needs them.`,
    followUp: `How would you distinguish a genuine administrative zero-volume print from a vendor bug that's reporting volume as zero for what was actually a real trade?`,
  },
  {
    id: "qr-cleaning-20261117-double-dividend-adjustment",
    module: "cleaning",
    title: "Merging two already-adjusted vendor price histories can double-apply the same dividend",
    difficulty: "hard",
    question: `You splice a legacy vendor's total-return price history with a new vendor's series going forward, and both claim to already be dividend-adjusted. Months after the splice date, the combined series' cumulative return looks too high relative to the raw price change plus known dividends. What's the likely mechanism, and how would you check for it?`,
    thinking: `Think about what "adjusted" actually means mechanically: each vendor bakes a multiplicative factor into its own price history, built by looking back over its own window of dividend events. If your splice date falls inside a window where the legacy vendor has already adjusted for a dividend, and the new vendor's forward series treats its own first prices as anchored to that already-adjusted level while applying its own forward-looking adjustment logic, the same dividend's effect can get folded in twice across the join. It won't look like a jump -- it's a small multiplicative drift that only becomes visible as a slowly compounding error months later. The reliable check is to never trust either vendor's self-reported "adjusted" column across a vendor switch: reconstruct from raw unadjusted close plus an independently-sourced dividend/split list, and recompute the adjustment factor yourself in one pass across the whole stitched history.`,
    answer: `Each vendor's adjustment factor is multiplicative and computed independently over its own history; splicing two "already adjusted" series can silently apply the same ex-dividend adjustment twice if both vendors' adjustment windows overlap the splice date. The fix is to never trust the self-reported adjusted column across a vendor switch -- reconstruct from raw unadjusted close plus an independently-sourced dividend/split event list, and recompute the adjustment factor yourself across the whole stitched history in one pass.`,
    python: `import pandas as pd

# toy total-return factor built from raw close + a dividend event list,
# computed ONCE across the full stitched history instead of trusting
# two vendors' independently-adjusted columns to compose correctly
raw_close = pd.Series([100.0, 101.0, 99.0, 98.5, 97.0], name="raw_close")
dividends = pd.Series([0.0, 0.0, 2.0, 0.0, 0.0], name="dividend")  # paid at index 2

# multiplicative adjustment factor: price right before the ex-date gets
# scaled down by (1 - div / pre_div_close) once, going BACKWARD from today
adj_factor = pd.Series(1.0, index=raw_close.index)
for i in range(len(raw_close) - 1, -1, -1):
    if dividends.iloc[i] > 0:
        pre_div_close = raw_close.iloc[i - 1]
        adj_factor.iloc[:i] *= 1 - dividends.iloc[i] / pre_div_close

total_return_close = raw_close * adj_factor
print(total_return_close.round(4).tolist())`,
    trap: `Checking the splice by eyeballing that both series' closes "roughly line up" on the join date -- a double-counted dividend adjustment is a small, smooth multiplicative drift, not a visible jump, so it only shows up months later as a slowly compounding error in cumulative return.`,
    followUp: `If you can't get raw unadjusted prices from either vendor, what's the next-best diagnostic to detect a double adjustment?`,
  },
  {
    id: "qr-cleaning-20261118-cumulative-intraday-volume-reset",
    module: "cleaning",
    title: "A feed reports cumulative day-to-date volume at each print, not per-trade size -- summing it directly wildly overstates daily volume",
    difficulty: "hard",
    question: `Your tick feed's "volume" field at each print is the exchange's running cumulative total for the session so far, not that individual trade's own size. A teammate computes daily volume with df.groupby("date")["volume"].sum() and gets numbers roughly ten times too high. What's going on, and how do you fix it?`,
    thinking: `Recognize what the field actually encodes before touching it: if every print already carries the running total-so-far, then summing N prints adds up roughly N copies of numbers that are each already close to the day's final total, which is why the sum balloons by something like the average number of prints per name, not some small fixed multiple. The per-trade size you actually want is the first difference of that cumulative series, print to print, within each session -- diff() recovers it directly. The one genuine gotcha is the session boundary: the first print of a new day is not a difference from the previous print, because that previous print belongs to yesterday's cumulative total, which has nothing to do with today's -- the first print of each day IS the per-trade size outright, since today's counter starts fresh from zero, so a plain diff() across the whole series would wrongly treat the overnight drop back to zero as a real negative trade.`,
    answer: `The field is a running cumulative total, so summing raw values re-adds most of the day's volume at every single print. Recover per-trade size by taking the first difference within each session: group by date, then diff() the cumulative volume column. The one thing diff() alone doesn't handle is the session boundary -- the first print of each new day should be taken as-is rather than diffed against the prior day's last print, since the counter restarted from zero and that print IS the trade size, not a continuation of yesterday's total.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "date": ["2026-11-17"] * 3 + ["2026-11-18"] * 3,
    "cum_volume": [500, 1200, 2000, 300, 900, 1500],  # resets each session
})

# WRONG: summing the raw field re-adds most of the day's volume at
# every print, since each value already IS a running total
wrong_daily = ticks.groupby("date")["cum_volume"].sum()

# RIGHT: diff() WITHIN each date recovers per-print trade size; the
# first print of each date has no prior same-day row to diff against,
# so groupby().diff() correctly leaves it as NaN, which we fill with
# the cumulative value itself (that trade's own size, since the
# counter started fresh at zero for the new session)
ticks["trade_size"] = ticks.groupby("date")["cum_volume"].diff()
ticks["trade_size"] = ticks["trade_size"].fillna(ticks["cum_volume"])

daily_volume = ticks.groupby("date")["trade_size"].sum()
print(daily_volume)  # matches each day's own final cumulative print exactly`,
    trap: `Calling diff() on the whole series without grouping by date first. That subtracts the previous day's LAST cumulative total from today's FIRST print, producing a large negative "trade size" at every session boundary instead of correctly leaving the first print of each day un-diffed.`,
    followUp: `The exchange occasionally sends a corrective retransmission that re-sends an earlier cumulative value, briefly making the series go backwards within one session. How would you detect that case so it doesn't get silently treated as a negative trade?`,
  },
  {
    id: "qr-cleaning-20261119-ticker-symbol-reuse",
    module: "cleaning",
    title: "A delisted company's ticker gets reassigned to a new, unrelated company years later -- joining on ticker alone splices two companies' histories into one",
    difficulty: "hard",
    question: `You maintain a price history table keyed by ticker and date going back 20 years. The ticker "XYZ" has a price history with a sudden structural break in 2015: average daily volume jumps 50x, the price level changes by 10x, and there's a gap of several months right before the break. What's the most likely explanation, and what key should you actually be joining on instead of ticker?`,
    thinking: `Read the fingerprint literally: a multi-month data gap followed by a step change in BOTH price level and volume regime is the signature of ticker reuse, not a strange corporate event in one company's history. Likely story: Company A delisted (bankruptcy, buyout, voluntary delisting) around the gap, the exchange retired the symbol for its mandatory cooldown, and an unrelated Company B later got issued that same now-available ticker. A join keyed on (ticker, date) can't tell the two companies apart -- it silently splices both histories into what looks like one continuous security, so any rolling window crossing that boundary blends an unrelated firm's price action into the "same" name's feature. Ticker is a human-readable, reusable label, never a stable key. The real fix is joining on a permanent identifier that's never reassigned -- CUSIP, SEDOL, FIGI, or a vendor's permanent ID like PERMNO.`,
    answer: `This is ticker symbol reuse -- Company A was delisted around the gap, and years later an unrelated Company B was issued the now-recycled ticker. A join keyed on (ticker, date) silently stitches both companies into one continuous series, so any rolling-window feature computed across that boundary blends two unrelated firms' price action. The fix is to key all joins on a permanent security identifier that is never reassigned (CUSIP, SEDOL, FIGI, or a vendor's permanent ID like PERMNO), using ticker only as a display label, never as a join key.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["XYZ", "XYZ", "XYZ", "XYZ"],
    "permno": [10001, 10001, 20007, 20007],   # permanent ID, never reassigned
    "date": pd.to_datetime(["2015-01-30", "2015-02-02", "2015-09-14", "2015-09-15"]),
    "close": [8.40, 8.55, 62.10, 61.80],              # 10x level jump across the gap
    "volume": [120_000, 118_000, 6_200_000, 6_050_000],  # 50x volume jump
})

# WRONG: grouping by ticker treats both companies as one continuous name
wrong = prices.groupby("ticker")["close"].pct_change()

# RIGHT: group by the permanent ID -- permno 10001 and 20007 never mix,
# so a return calc can't straddle the symbol-reuse boundary
right = prices.groupby("permno")["close"].pct_change()
print(right.to_numpy())
# NaN for each permno's first row, real returns only within each company`,
    trap: `Trusting that a ticker uniquely identifies a company across your entire history just because it looks like a clean, stable string. Ticker reuse is most dangerous in long lookback windows and small/micro-cap names, where delistings and relistings are common and the reused ticker often doesn't even operate in the same industry.`,
    followUp: `Your vendor's permanent ID table also occasionally merges two IDs retroactively after discovering a data error of its own -- does that change how much you should trust "permanent" IDs, or just mean you need a versioned ID history too?`,
  },
  {
    id: "qr-cleaning-20261120-vendor-precision-change-midhistory",
    module: "cleaning",
    title: "A vendor silently drops price precision from 4 decimal places to 2 partway through history, quietly erasing the sub-cent moves a mean-reversion feature needs",
    difficulty: "hard",
    question: `You're building a short-horizon mean-reversion feature from a long daily close-price history. Backtested performance is strong before 2018 and mysteriously weak after. Investigating the raw values, every price before 2018 has 4 decimal digits; every price from 2018 onward has exactly 2. Nothing crashed, no column changed name or type. What happened, and why does it specifically break THIS feature rather than being a harmless cosmetic change?`,
    thinking: `A silent precision change is dangerous precisely because it produces perfectly valid-looking floats -- 101.2345 and 101.23 are both ordinary numbers, no parser error, no NaN, no type change to trip a schema check. But a mean-reversion feature typically works off small day-to-day or even intraday price deltas, and those deltas are exactly the information that extra decimal precision carries. Once the vendor rounds to 2dp, every "true" move smaller than half a cent gets snapped to the nearest cent, and on a liquid, tightly-priced name a meaningful fraction of genuine small moves are now either rounded to exactly zero or quantized onto a coarser grid than the feature's edge actually lives on. The backtest doesn't crash or warn, it just quietly loses the signal's fuel in the back half of the sample -- which is a much harder failure to catch than an outright data error, because the summary statistics on price level (mean, range, missingness) all look completely normal.`,
    answer: `The vendor rounded prices to 2 decimal places starting in 2018, discarding sub-cent information without any error, type change, or missing-value signal to flag it. A mean-reversion feature's edge lives in small price deltas, and rounding snaps many genuine small moves to zero or onto a coarser grid, destroying exactly the signal the feature depends on while leaving every column-level sanity check (dtype, nulls, min/max) looking perfectly normal. Detect it by tracking the number of decimal places actually present per period, not just price level, and either re-source finer-grained prices for the recent period or accept that a strategy calibrated on 4dp history needs re-tuning once the data's true resolution has changed.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2016-01-01", "2020-01-01", freq="B")
rng = np.random.default_rng(3)
true_prices = 100 + np.cumsum(rng.normal(0, 0.02, len(dates)))

prices = pd.Series(true_prices, index=dates)
cutover = pd.Timestamp("2018-01-02")
prices.loc[prices.index >= cutover] = prices.loc[prices.index >= cutover].round(2)
prices.loc[prices.index < cutover] = prices.loc[prices.index < cutover].round(4)

# the column-level checks everyone runs first look completely fine
print(prices.isna().sum(), prices.dtype, prices.min(), prices.max())

# the actual tell: how many decimal digits are really present, by period
def decimals_present(x: float) -> int:
    s = f"{x:.10f}".rstrip("0")
    return len(s.split(".")[1]) if "." in s else 0

digit_depth = prices.apply(decimals_present)
print("avg decimal digits before cutover:", digit_depth[digit_depth.index < cutover].mean())
print("avg decimal digits after cutover: ", digit_depth[digit_depth.index >= cutover].mean())
# a sharp drop here is the real signal -- not visible in dtype, nulls, or range`,
    trap: `Running only the standard data-quality checks (nulls, dtype, out-of-range values, duplicate timestamps) and declaring the feed clean because every one of them passes. Precision loss is invisible to all of them -- it needs a dedicated check on the data's actual resolution, which almost nobody runs by default.`,
    followUp: `The same vendor also rounds VOLUME to the nearest 100 shares starting the same year. Does that distortion matter the same way for a volume-based liquidity feature, or is volume's coarser-rounding tolerance fundamentally different from price's?`,
  },
  {
    id: "qr-cleaning-20261121-adr-ratio-change-unflagged",
    module: "cleaning",
    title: "An ADR ratio change needs the same cumulative price adjustment as a stock split, and vendors often don't flag it as a corporate action",
    difficulty: "hard",
    question: `A foreign company's US-listed ADR price drops by almost exactly half overnight. There's no earnings release, nothing in your corporate-actions feed is flagged as a split, and there's no dividend. Volume and reported market cap otherwise look continuous across the jump. What likely happened, and how do you detect and adjust for it generically, even when the vendor doesn't label it?`,
    thinking: `An ADR (American Depositary Receipt) represents a fixed number of ordinary shares of the foreign company, set by a ratio the depositary bank controls -- say 1 ADR = 4 ordinary shares. Depositary banks periodically change that ratio (much like a company doing a split or reverse split) to keep the ADR's US-dollar price in a conventional trading range, and a ratio change is mechanically identical to a split: the per-ADR price moves by the inverse of the ratio change while the economic claim per underlying share is unchanged. The catch is that ratio changes are administered by the depositary bank, not the primary exchange, so they fall outside a lot of standard corporate-actions pipelines that are built around exchange-sourced split and dividend announcements -- meaning you can't just trust the feed to flag it. Detect it the same way you'd catch any unflagged split: look for a price discontinuity that's a clean near-integer ratio (or its reciprocal) with no matching earnings or dividend event, and apply the same cumulative back-adjustment factor you would for a split.`,
    answer: `Likely an ADR ratio change -- the depositary bank adjusted how many ordinary shares back one ADR, which is mechanically identical to a split but administered outside the normal exchange corporate-actions pipeline, so vendors often fail to flag it. Detect it the same way you'd catch any unflagged split: a price jump that's a clean near-integer ratio with no earnings or dividend event behind it, confirmed against a jump in shares-outstanding or disclosed ADR ratio if available, then apply the same cumulative back-adjustment factor you'd use for a split.`,
    python: `import pandas as pd

adr = pd.DataFrame({
    "date": pd.to_datetime(["2026-03-01", "2026-03-02", "2026-03-03"]),
    "price": [40.0, 41.0, 20.5],   # price roughly halves on 3/3 -- no split/dividend flagged
})

adr["ret"] = adr["price"].pct_change()
print(adr)   # the 3/3 "return" of about -0.5 is the tell, not a real loss

# detect: a day-over-day price ratio close to a clean integer or its reciprocal
ratio = adr["price"].iloc[1] / adr["price"].iloc[2]
print(round(ratio, 3))   # ~2.0 -- looks exactly like an unflagged 2-for-1-style event

# treat it like an unflagged split: back-adjust everything before the change
adj_factor = ratio   # ADR ratio moved 2x, so pre-event prices divide by it
adr["adj_price"] = adr["price"]
adr.loc[adr["date"] < "2026-03-03", "adj_price"] /= adj_factor
print(adr[["date", "price", "adj_price"]])`,
    trap: `Treating the overnight price drop as a bad print and deleting or interpolating it, instead of recognizing the split-like ratio pattern and back-adjusting the whole pre-event history.`,
    followUp: `How does this interact with a dividend-yield calc, given the depositary bank also charges its own periodic ADR fee that shows up as a small cash outflow but isn't a real distribution from the underlying company?`,
  },
  {
    id: "qr-cleaning-20261122-double-adjusted-dividend",
    module: "cleaning",
    title: "A total-return series double-counts a dividend when the vendor's adjustment factor and your own reinvestment calc both apply it",
    difficulty: "hard",
    question: `You're building a total-return price series by taking a vendor's raw close prices and multiplying in your own cumulative dividend-reinvestment factor. The resulting series looks suspiciously too high relative to a trusted total-return index over a long history. What's the likely bug, and how would you confirm it?`,
    thinking: `Many vendors sell both a raw (price-only) series and an "adjusted close" that already has dividends baked in via a cumulative back-adjustment factor -- and it's easy to pull the adjusted close by accident, or for a vendor's "raw" field to not actually be fully raw. If you then apply your own dividend-reinvestment multiplier on top of a series that's already dividend-adjusted, every dividend gets compounded in twice, and the error compounds multiplicatively with every subsequent dividend, so it's small near the start of the history and enormous decades later -- exactly the "suspiciously too high over a long history" symptom. The fix is mechanical but requires discipline: pick ONE adjustment layer per calculation and verify which one a column actually is, never trust a column name. Confirm by checking a single well-known dividend date by hand: does the raw series show a price drop of roughly the dividend amount on the ex-date? If not, it's already adjusted.`,
    answer: `Almost certainly double-adjustment: the vendor's "raw" price column already has dividends baked in (mislabeled, or genuinely adjusted but not obviously so), and your own reinvestment multiplier compounds a second dividend-return on top of it. Each dividend event multiplies the error, so it's invisible early and huge after decades. Confirm by checking a specific known ex-dividend date -- the raw series should show a price drop near the dividend amount; if it doesn't drop, it's already adjusted and you should not reinvest again.`,
    python: `import pandas as pd

dates = pd.to_datetime(["2020-01-01", "2020-01-02", "2020-01-03", "2020-01-04"])
# "raw" column is mislabeled -- it's actually already dividend-adjusted upward
raw_but_actually_adjusted = pd.Series([100.0, 101.0, 102.03, 103.05], index=dates)
dividends = pd.Series([0.0, 0.0, 1.0, 0.0], index=dates)   # a $1 dividend on day 3

# sanity check: on the ex-dividend day, does the price show the expected drop?
pct_change = raw_but_actually_adjusted.pct_change()
ex_div_day = dates[2]
print(pct_change.loc[ex_div_day])
# a genuinely raw series would show roughly -1% here (the $1 drop on a ~$101 price);
# instead it shows a POSITIVE return -- the series never dropped, so dividends
# are already folded in and applying a second reinvestment factor would double-count
cumulative_div_factor = (1 + dividends / raw_but_actually_adjusted.shift(1)).cumprod()
print(cumulative_div_factor.iloc[-1])   # this factor should NOT be applied again`,
    trap: `Trusting a vendor column name like "close" or "adj" at face value instead of verifying empirically, on at least one known dividend date, whether the series actually shows the ex-date price drop before deciding whether it's safe to reinvest on top of it.`,
    followUp: `If you can't get a genuinely raw series from this vendor at all, how would you back out the vendor's own embedded dividend factor from the adjusted series plus a separate corporate-actions feed, so you can compute total return without guessing?`,
  },
  {
    id: "qr-cleaning-20261123-survivorship-bias-current-universe",
    module: "cleaning",
    title: "Building a 10-year backtest universe from today's index membership list silently deletes every stock that was delisted, acquired, or kicked out along the way",
    difficulty: "core",
    question: `You pull the current S&P 500 constituent list and use those 500 tickers' full price histories to backtest a strategy over the last 10 years. The backtest looks great. What's structurally wrong with the universe you just built, and which direction does the bias push your results?`,
    thinking: `Today's membership list only contains names that are still around and still good enough to stay in the index -- by construction, every company that went bankrupt, got delisted, or got acquired at a discount over those 10 years is invisible to you, because it's not on today's list. You're not just missing a few stocks; you're systematically missing the worst outcomes, since poor performers are exactly who gets removed from an index over time. This is survivorship bias, and it biases backtested returns upward and backtested volatility/drawdowns downward -- a momentum or quality strategy that would have held a stock right up until it collapsed never gets charged for that collapse in your test. The fix is a point-in-time constituent history: the actual membership list AS OF each historical date, including names later removed.`,
    answer: `Using today's constituent list for history silently excludes every name that was delisted, acquired, or removed for poor performance along the way -- exactly the worst outcomes, since bad performers are who gets dropped. That survivorship bias pushes backtested returns up and backtested drawdowns/volatility down relative to what a live strategy would actually have experienced. Fix it with a point-in-time membership history: the constituents as of each historical date, delisted names included.`,
    python: `import pandas as pd

# WRONG: today's membership applied across all of history
current_constituents = ["AAPL", "MSFT", "NVDA"]  # survivors only
prices = pd.read_parquet("prices_2016_2026.parquet")  # pretend this exists
biased_universe = prices[prices["ticker"].isin(current_constituents)]

# RIGHT: point-in-time membership, one snapshot per rebalance date,
# including tickers later delisted/removed -- so a name that got
# dropped in 2021 is still IN the universe for backtest dates before 2021
pit_membership = pd.read_parquet("sp500_membership_history.parquet")
# columns: ["date", "ticker", "is_member"] -- includes delisted names

correct_universe = prices.merge(
    pit_membership[pit_membership["is_member"]],
    on=["date", "ticker"],
    how="inner",
)`,
    trap: `Noticing the backtest's Sharpe ratio looks unusually strong and attributing it to the strategy, instead of checking whether the universe itself was built survivorship-bias-free in the first place.`,
    followUp: `Delisting returns themselves are often missing or wrong in vendor data -- a stock delisted for bankruptcy sometimes just vanishes with no final return recorded. How would you handle a delisting with no reported final price?`,
  },
  {
    id: "qr-cleaning-20261124-negative-price-real-event-vs-error-tick",
    module: "cleaning",
    title: "Clipping negative futures prices to zero as 'bad data' can delete a real historical event, like April 2020's negative WTI crude settlement",
    difficulty: "hard",
    question: `Your cleaning pipeline flags and drops any row where price is less than or equal to zero, on the theory that a negative price is obviously an error tick. Running it over a 10-year futures history, it quietly deletes the May 2020 WTI crude contract's settlement at about negative 37 dollars. Is this rule wrong, and if so, what should replace it?`,
    thinking: `The rule conflates two different things: a value that's impossible for a given instrument, and a value that's merely unusual but real. For many instruments a <= 0 filter is safe -- an equity price genuinely can't go negative. But commodity futures have no such floor: when April 2020 storage capacity ran out for physical delivery of the WTI contract, holders had to pay counterparties to take barrels off their hands, and the front-month contract settled at -37.63 on expiry. That's not noise, it's the market mechanism working exactly as designed under an extreme supply shock. The fix isn't a smarter universal filter, it's knowing your instrument's actual domain: a price floor borrowed from equities doesn't transfer to every asset class, so cleaning rules need to be instrument-aware rather than applied blindly across a mixed universe.`,
    answer: `The rule is wrong for commodity futures specifically. Negative prices aren't universally impossible -- a physically-delivered commodity future can legitimately go negative when storage or logistics costs exceed the value of the underlying, which is exactly what happened to WTI crude in April 2020. A universal less-than-or-equal-to-zero filter borrowed from equities should be instrument-aware instead: keep the hard floor for assets where negative truly is impossible, and for commodities, route negative prints to manual review rather than auto-dropping them.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": ["2026-04-20", "2026-04-21"],
    "instrument": ["CL_FRONT_MONTH", "CL_FRONT_MONTH"],
    "settle": [-37.63, 10.01],
})

# wrong: a blanket floor silently deletes a real, extreme-but-valid market event
naive_clean = prices[prices["settle"] > 0]
print(len(naive_clean))  # 1 -- the real settlement is gone, with no record it happened

# better: make the floor instrument-aware instead of universal
equity_like = {"AAPL", "SPY"}  # instruments where negative truly is impossible
is_commodity = ~prices["instrument"].isin(equity_like)
impossible = (prices["settle"] <= 0) & ~is_commodity
flagged = (prices["settle"] <= 0) & is_commodity

print(prices[impossible])   # drop these -- actually impossible for the instrument
print(prices[flagged])      # keep, but route to manual review, not auto-delete`,
    trap: `Assuming a cleaning rule that "obviously" makes sense for one asset class, like equities never going negative, generalizes to every instrument in a mixed universe, and never re-deriving the rule's assumptions per asset class before applying it blindly.`,
    followUp: `If you'd kept the negative print instead of dropping it, what would it do to a naive (1 + returns).cumprod() calculation on that contract the next day when the price flips back positive?`,
  },
  {
    id: "qr-cleaning-20261125-last-price-field-is-stale-quote",
    module: "cleaning",
    title: "Spotting rows where a vendor's 'last price' field is actually a stale quote, not a trade print, on a day with zero reported volume",
    difficulty: "core",
    question: `A small-cap name shows a "last price" every single day in your vendor feed, even on days its reported volume is exactly zero. Is that plausible, and how would you confirm what's actually sitting in that field on the no-volume days?`,
    thinking: `If volume is exactly zero, no trade executed that day, which means any "last price" value for that day cannot legitimately be a trade print -- there was nothing for it to record. It's most likely the vendor carrying forward a quote, like a bid, ask, or midpoint, or simply repeating the last genuine trade price under the same column name, something that happens more than you'd expect because a column's NAME is a vendor's documentation claim about its contents, not a guarantee. Confirm which it is by cross-checking the no-volume day's value against the bid/ask fields if the feed has them, or by checking whether it simply repeats the prior nonzero-volume day's close unchanged, which would point to a stale carry-forward rather than a real quote update.`,
    answer: `No, it's not plausible as a genuine trade print -- zero volume means no trade executed, so any "last price" on that day can't legitimately be a trade price. It's most likely a carried-forward quote or a stale repeat of the last real trade, mislabeled under the same column name. Confirm by cross-checking that day's value against the bid/ask fields if available, or by checking whether it simply repeats the prior nonzero-volume day's close unchanged.`,
    python: `import pandas as pd

feed = pd.DataFrame({
    "date": pd.date_range("2026-02-01", periods=5, freq="D"),
    "last_price": [10.05, 10.05, 10.12, 10.05, 10.20],
    "volume": [1200, 0, 800, 0, 950],
})

# a genuine trade print can't exist on a zero-volume day
suspect_rows = feed[feed["volume"] == 0]
print(suspect_rows)

# check: does the suspect price just repeat the prior traded day's close?
traded_closes = feed.loc[feed["volume"] > 0, "last_price"].reindex(feed.index).ffill()
feed["looks_carried_forward"] = (feed["volume"] == 0) & (feed["last_price"] == traded_closes)
print(feed[["date", "last_price", "volume", "looks_carried_forward"]])`,
    trap: `Trusting a column because of its name, "last_price", rather than checking what the vendor actually populates it with on days nothing traded -- the same column name silently means different things across vendors for the exact same no-trade scenario.`,
    followUp: `If the carried-forward value IS a stale quote rather than a repeated trade price, what does that do to a naive pct_change()-based return computed across that zero-volume day?`,
  },
  {
    id: "qr-cleaning-20261126-ohlc-bar-internal-consistency",
    module: "cleaning",
    title: "Checking that low <= open, close <= high on every OHLC bar -- one of the few validations that can only mean a data bug, never a real market event",
    difficulty: "warmup",
    question: `A vendor sends you daily OHLC bars. Before you trust any feature built off them, what's the single cheapest validation check you should run on every bar, and what does catching a violation usually mean?`,
    thinking: `An OHLC bar has a hard logical constraint baked into its definition: the low has to be the smallest of the four prices and the high the largest, so low must be <= open, close, and high, and high must be >= open, close, and low. This costs nothing to check -- one vectorized comparison, no history, no model -- and it's one of the few checks that can ONLY be a data error or feed bug, never a legitimate market event, unlike a big price jump which could easily be real. In practice a violation usually traces back to a vendor's field misalignment (open and close columns swapped on ingestion), a timezone-crossing bug that stitched together two different sessions' highs and lows into one row, or a plain transcription error in a backfilled historical file. Running this check on day one of a new feed, before building anything else on top of it, catches a class of error that would otherwise silently corrupt every downstream feature that touches the bar.`,
    answer: `Check that low <= min(open, close) and high >= max(open, close) on every bar -- it's a logical invariant of what a bar even means, costs one vectorized comparison, and a violation can only mean a data or feed bug (swapped columns, misaligned sessions), never a real market event. Run it immediately on ingestion of any new feed, before building features on top of it.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "open": [100.0, 101.5, 98.0],
    "high": [102.0, 103.0, 97.5],   # row 2's high is below its own open -- a bug
    "low":  [99.0, 100.0, 96.5],
    "close": [101.0, 102.5, 97.0],
})

# low must be <= every other price; high must be >= every other price
bad_low = bars["low"] > bars[["open", "close"]].min(axis=1)
bad_high = bars["high"] < bars[["open", "close"]].max(axis=1)
bad_bars = bad_low | bad_high

print(bars[bad_bars])
# row 2 fails: high (97.5) is below open (98.0) -- a field misalignment, not real data`,
    trap: `Only checking high >= low and skipping the open/close comparisons -- a bar can satisfy high >= low while open sits above the high because of a swapped-column bug, which that weaker check would miss entirely.`,
    followUp: `What should you actually do with a bar that fails this check -- drop it, try to repair it by relabeling the swapped fields, or flag it and carry it forward as NaN?`,
  },
  {
    id: "qr-cleaning-20261127-cumsum-nan-poisons-cumulative-volume",
    module: "cleaning",
    title: "One bad tick in the middle of the day turns a running cumulative-volume column into NaN for the rest of the session",
    difficulty: "core",
    question: `You compute each symbol's running intraday volume as df.groupby("symbol")["size"].cumsum() to feed a participation-rate check. Partway through one session, a single tick arrives with a missing (NaN) size field -- maybe a dropped field in a malformed message. What happens to that symbol's cumulative volume column for the rest of the day, and why does it matter beyond just that one row?`,
    thinking: `Think about what cumsum actually computes at each row: the running total including every prior row, recomputed freshly each step, not a one-time accumulation that can shrug off a single bad input. Any arithmetic operation with NaN as one operand produces NaN, so the moment one row's size is NaN, that row's cumulative sum is NaN -- and every row after it adds more volume to an already-NaN running total, which stays NaN forever. One malformed message silently destroys the entire remainder of that symbol's cumulative volume for the day, not just the single affected timestamp, and because the column still exists and still looks numeric, nothing raises an error -- a participation-rate check reading NaN as "no constraint" could let a position grow past its real limit for the rest of the session. The fix is to decide a policy for the bad tick before accumulating: drop the malformed row entirely if its size can't be trusted, since there was no observed trade size for it to contribute, then cumsum over the cleaned series -- never patch over it with a guessed value, and never let an isolated NaN silently poison every downstream row.`,
    answer: `cumsum's running total includes every prior row, so once one row's size is NaN, that row's cumulative value is NaN, and every subsequent row adds more volume on top of an already-NaN total -- it stays NaN for the rest of the session, not just at the bad tick. Since the column still looks like ordinary numeric data, nothing raises an error, and a downstream check that silently treats NaN as "no data" rather than a hard failure could let a real constraint like participation rate go unenforced for the rest of the day. Fix by dropping or explicitly resolving the malformed row's size before the cumsum, never after.`,
    python: `import pandas as pd
import numpy as np

sizes = pd.Series([100, 200, np.nan, 150, 300], name="size")
print(sizes.cumsum().to_numpy())
# [100. 300. nan nan nan] -- every row after the bad tick is poisoned too

# the fix: resolve the bad row BEFORE accumulating, don't patch after
cleaned = sizes.dropna()
running = cleaned.cumsum()
print(running.to_numpy())
# [100. 300. 450. 750.] -- the malformed tick is excluded, not guessed at,
# and every later row's running total is trustworthy again`,
    trap: `Noticing the NaN cumulative values later and "fixing" it with a forward-fill on the cumsum OUTPUT. That freezes the running total at its last good value instead of continuing to accumulate the real volume that kept arriving after the bad tick -- it stops the bleeding in the wrong place and quietly understates volume for the rest of the day.`,
    followUp: `If this symbol's feed drops size on roughly one tick in ten thousand, would you rather fix this with better input validation upstream, or build every downstream cumulative-volume consumer to tolerate occasional NaNs? (Fix it upstream where possible -- reject or re-request malformed messages at ingestion -- because every consumer that has to independently remember to guard against this is a repeated chance to forget, and a single validation point is easier to test and reason about than many scattered ones.)`,
  },
  {
    id: "qr-cleaning-20261128-record-date-vs-ex-date-vendor-mismatch",
    module: "cleaning",
    title: "Two vendors' dividend-adjusted prices disagree for two days around a dividend -- ex-date vs record date",
    difficulty: "warmup",
    question: `You pull daily adjusted-close prices for the same stock from two vendors and find they disagree by a small, consistent amount for a two-day window around a dividend payment, then agree again afterward. Both vendors say they adjust for dividends. What's the likely cause, and which date should your adjustment actually key off?`,
    thinking: `A dividend has several distinct dates -- declaration, ex-dividend, record, and pay -- and only one of them is the date the market actually prices the dividend into the stock: the ex-dividend date, when the stock trades without the right to the upcoming payment and its price mechanically drops by roughly the dividend amount. The record date (who's officially entitled to receive the dividend, used for the company's own bookkeeping) typically falls a day or two after the ex-date and has no pricing effect of its own. If one vendor's adjustment pipeline keys its back-adjustment off the record date instead of the ex-date, its adjusted series shifts the price-drop adjustment to the wrong day relative to a vendor that correctly uses the ex-date, producing exactly the small, temporary, self-correcting disagreement in that two-to-three-day window before both series re-converge once the adjustment has fully rolled through.`,
    answer: `The price actually moves on the ex-dividend date, not the record date, so a correct back-adjustment has to key off ex-date. If one vendor's pipeline uses record date instead, its adjusted series applies the price-drop adjustment on the wrong day, producing a small, temporary mismatch that self-corrects a day or two later once both series have rolled the adjustment through. Always confirm which date field a vendor's "dividend date" column actually means before trusting it.`,
    python: `import pandas as pd

# ex-date (price actually drops here) vs record date (bookkeeping only,
# typically 1-2 days after ex-date for most US equities)
raw = pd.DataFrame({
    "date": pd.to_datetime(["2024-03-13", "2024-03-14", "2024-03-15", "2024-03-18"]),
    "close": [100.0, 99.0, 99.2, 99.5],   # price drops on 03-14: the TRUE ex-date
})

ex_date = pd.Timestamp("2024-03-14")
record_date = pd.Timestamp("2024-03-15")   # one day later -- no pricing effect
dividend = 1.00

# correct: back-adjust everything strictly before the EX-date
raw["adj_close_correct"] = raw["close"]
raw.loc[raw["date"] < ex_date, "adj_close_correct"] += dividend

# wrong: a pipeline that keys off record date shifts the adjustment one day late
raw["adj_close_wrong"] = raw["close"]
raw.loc[raw["date"] < record_date, "adj_close_wrong"] += dividend

print(raw[["date", "close", "adj_close_correct", "adj_close_wrong"]])
# the two adjusted columns disagree only on 03-13 and 03-14, converging after`,
    trap: `Trusting a vendor column literally named "dividend_date" to mean ex-date without checking -- vendors are inconsistent about which of declaration, ex, record, or pay date they populate there, and the field name alone doesn't tell you.`,
    followUp: `If a vendor's adjustment is off by one day in this way across thousands of dividend events in your history, would it show up as a big, obvious error, or something you'd only catch by specifically reconciling against a second source? (Something you'd only catch by reconciling -- each individual event's error is a tiny, temporary one or two cents in one or two rows, invisible in aggregate statistics, and only shows up as a consistent small discrepancy when you diff two independently-adjusted series against each other.)`,
  },
  {
    id: "qr-cleaning-20261129-ticker-symbol-recycling-after-delisting",
    module: "cleaning",
    title: "A ticker symbol delisted and later reassigned to an unrelated company silently splices two companies' histories together",
    difficulty: "core",
    question: `You're building a 15-year price history keyed by ticker symbol. For one row in your universe, "ABCD" has a clean price series the whole period with no obvious gaps or breaks. Your PM flags that the fundamentals around year 8 look like they belong to a totally different business. What likely happened, and how do you guard against it?`,
    thinking: `Ticker symbols get recycled. When a company delists -- through bankruptcy, acquisition, or just moving exchanges -- its old ticker eventually becomes available again, and exchanges do reassign it to a new, completely unrelated listing. If your data pipeline keys purely on the ticker string without also checking a stable identifier (CUSIP, ISIN, or a vendor's permanent security ID like a PERMNO or FIGI), a naive join across time silently concatenates company A's early history with company B's later history under one "ABCD" row, with no NaN gap or obvious break to tip you off -- prices might even look continuous if both stocks happened to be in a similar range. This is more insidious than a plain data gap because nothing in the price series itself looks wrong; you only catch it by cross-checking against a source that carries company identity (name, sector, CIK) alongside the ticker, or by using a permanent entity identifier as the actual join key and treating ticker as a mutable, date-stamped attribute of that identifier instead of the key itself.`,
    answer: `Ticker symbols get recycled after a delisting, so "ABCD" in year 8 can be a different company than "ABCD" in year 1, with no gap in the price series to flag it. The fix is to never key historical data on the raw ticker string alone -- join and store by a permanent identifier (CUSIP, ISIN, PERMNO, FIGI) and treat ticker as a time-stamped, mutable attribute of that identifier, re-derived per date rather than relied on as a stable key.`,
    python: `import pandas as pd

# naive: keyed purely on ticker string across the whole history
raw = pd.DataFrame({
    "date": pd.date_range("2016-01-01", periods=6, freq="3YS"),
    "ticker": ["ABCD"] * 6,
    "permanent_id": ["PERM-1001", "PERM-1001", "PERM-1001",
                      "PERM-2050", "PERM-2050", "PERM-2050"],  # ticker reused after year 8
    "close": [50.0, 55.0, 48.0, 52.0, 60.0, 65.0],
})

# grouping by ticker treats this as one continuous 15-year history -- wrong
by_ticker = raw.groupby("ticker")["close"].count()

# grouping by the permanent identifier correctly splits it into two distinct
# companies that happened to share a ticker string at different times
by_permanent_id = raw.groupby("permanent_id")["close"].count()

print("rows per ticker:      ", by_ticker.to_dict())        # {"ABCD": 6} -- looks like one series
print("rows per permanent id:", by_permanent_id.to_dict())  # correctly 2 distinct entities`,
    trap: `Assuming a clean, gap-free price series is proof that the identity-join was safe -- symbol recycling produces no gap at all in the price data itself; the discontinuity only shows up in fundamentals, sector classification, or shares outstanding, which is exactly why it has to be caught by cross-referencing identity, not by eyeballing price continuity.`,
    followUp: `Would the same failure mode happen with CUSIPs, or are they immune to this kind of reuse? (CUSIPs are far more durable than tickers but aren't perfectly immune -- a CUSIP can be reassigned after certain corporate reorganizations, so the safest practice is to use a vendor's dedicated permanent entity identifier, like a PERMNO or a FIGI, specifically designed never to be recycled, rather than leaning on CUSIP alone as if it were guaranteed unique forever.)`,
  },
  {
    id: "qr-cleaning-20261130-options-per-share-vs-per-contract-multiplier",
    module: "cleaning",
    title: "Options price quoted per-share vs per-contract: double-applying the 100x multiplier inflates notional",
    difficulty: "warmup",
    question: `You're computing notional exposure for a book of equity option positions as contracts times price times 100 (the standard per-contract multiplier for 100 shares). One vendor's price field comes back already multiplied, and your notional numbers are 100x too large for exactly that vendor's rows. What happened?`,
    thinking: `An equity option's quoted price is conventionally per SHARE (e.g. "$2.50"), and the standard 100-share multiplier is what turns that per-share quote into the dollar value of one contract (2.50 times 100 equals $250 per contract) -- but some data feeds, especially ones built for a specific downstream system, report the field pre-multiplied, already expressed as "dollars per contract," so applying the 100x multiplier again on top of an already-multiplied number inflates the notional by exactly 100x for every row from that source. This is structurally identical to any other unit-convention mismatch (GBX vs GBP, basis points vs percent) -- the fix is never "add a correction factor," it's to pin down, per source, which convention that field actually uses, and sanity-check it against a known contract's expected notional before trusting a whole column.`,
    answer: `One vendor's option price field is already per-contract (pre-multiplied by 100), while your calculation assumes a per-share price and applies the 100x multiplier again, double-counting it for that source's rows. Fix it at ingestion, not downstream: check each vendor's documented convention, and sanity-check by computing notional for one known contract and comparing to its expected real-world dollar value before trusting the column at scale.`,
    trap: `Patching this by dividing that one vendor's notional column by 100 after the fact instead of fixing the per-source multiplier assumption at ingestion -- the next person to add a new vendor, or the next contract specification change (some options trade with non-standard multipliers after a corporate action), hits the exact same bug because the real fix, a per-source unit check, was never made structural.`,
    followUp: `A stock split happens on the underlying mid-position. Does the option's multiplier of 100 still hold afterward? (Not necessarily -- the Options Clearing Corporation adjusts existing contracts' multiplier and strike for certain corporate actions so that the position's economic value is preserved, which can leave you holding a non-round multiplier like 150 instead of 100; a notional calculation that hardcodes 100 everywhere silently mis-prices any adjusted contract.)`,
  },
  {
    id: "qr-cleaning-20261201-bond-clean-vs-dirty-price",
    module: "cleaning",
    title: "Clean price vs dirty price: a bond's accrued interest hiding inside a vendor's daily 'price' field",
    difficulty: "core",
    question: `You pull a corporate bond's daily price series from a vendor and compute daily returns the same way you would for an equity -- pct_change() on the raw price column. Returns look fine most days but show a suspicious, repeating sawtooth pattern: a small jump down every time a coupon is paid. What's happening, and what should you have used instead?`,
    thinking: `A bond's quoted "clean price" excludes accrued interest -- the interest that's accumulated since the last coupon date but hasn't been paid out yet -- while the "dirty price" (what you'd actually pay to settle a trade) is clean price plus accrued interest. Accrued interest climbs steadily day by day between coupons and then resets to zero the instant a coupon is paid, so if a vendor's "price" field is actually a dirty price (or if you're conflating the two), a naive pct_change() sees a real, mechanical sawtooth: interest quietly built in day over day, then a sudden drop at each coupon date that looks like a loss but is just the accrued-interest component resetting, not a change in the bond's actual value. The fix mirrors the equity dividend-adjustment problem: you need a return measure that accounts for the coupon cash flow explicitly -- total return using clean price change PLUS the coupon received that day -- rather than differencing a price series that has a cash-flow component silently embedded in it.`,
    answer: `The vendor's price field mixes in accrued interest (dirty price), which rises steadily between coupons and resets to zero the moment a coupon is paid -- that reset looks like a price drop under a naive pct_change() even though no value was actually lost. Strip out accrued interest to get the clean price for valuation, and compute total return as the clean-price change plus the coupon cash flow received that day, the same way you'd add back a dividend for an equity total-return series.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": pd.date_range("2024-01-01", periods=6, freq="D"),
    "dirty_price": [100.10, 100.14, 100.18, 95.22, 95.26, 95.30],  # coupon paid day 4
    "coupon_paid": [0.0, 0.0, 0.0, 5.00, 0.0, 0.0],
})

# naive return on the raw (dirty) price: shows a fake crash on the coupon date
df["naive_ret"] = df["dirty_price"].pct_change()

# accrued interest resets to zero at each coupon; clean price = dirty price minus
# whatever's accrued since the last coupon. Here we back it out using the paid
# coupon amount as the signal that a reset occurred (a real pipeline would track
# accrued interest explicitly via the day-count convention instead).
df["clean_price"] = df["dirty_price"] - df["coupon_paid"].cumsum().where(
    df["coupon_paid"].cumsum() == 0, df["coupon_paid"]
).fillna(0)

# total return: clean price change PLUS any coupon cash received that day,
# over yesterday's dirty price (the capital actually at risk)
df["total_ret"] = (df["clean_price"].diff() + df["coupon_paid"]) / df["dirty_price"].shift(1)

print(df[["date", "dirty_price", "naive_ret", "total_ret"]])
# total_ret has no artificial drop on the coupon date; naive_ret does`,
    trap: `Treating a bond price exactly like an equity price and differencing it directly -- unlike a stock, a bond's quoted price has a mechanical, sawtooth-shaped interest-accrual component built in by convention, so pct_change() on the raw field is measuring accrued-interest accumulation and reset, not just the market's reassessment of the bond's value.`,
    followUp: `Would this same sawtooth show up in a bond ETF's NAV-based price series? (Much less so -- a fund's NAV is typically already computed and reported net of this effect, since the fund accrues and distributes interest income separately from price appreciation; the sawtooth is specific to single-bond clean/dirty price quoting conventions, which is exactly why fixed-income total-return calculations need their own handling distinct from equities.)`,
  },
  {
    id: "qr-cleaning-20261202-spinoff-ex-date-price-not-yet-observable",
    module: "cleaning",
    title: "A spin-off's adjustment factor genuinely can't be computed until the child entity has a price -- not a bug, a timing gap",
    difficulty: "hard",
    question: `A parent company spins off a subsidiary. To back-adjust the parent's historical price series across the ex-date, you need the ratio of the new child entity's value to the combined pre-spin value -- which requires the child's opening or when-issued price on the ex-date itself. Your pipeline runs its end-of-day adjustment job a few hours after the parent's own close but BEFORE the child has started trading. What breaks, and how do you handle it?`,
    thinking: `The adjustment factor for a spin-off, unlike a stock split, isn't a fixed ratio known in advance -- it depends on the MARKET's valuation of the new entity, which doesn't exist as a number until the child actually starts trading. If your adjustment job runs before that price exists, there is no sense in which "the correct adjustment factor" is even computable yet -- not a bug to patch, a genuine temporal ordering constraint, since the thing you need hasn't happened yet. Two honest options exist: defer the parent's adjustment by a day (accepting the parent's series is temporarily un-adjusted, fine as long as nothing downstream reads that date assuming it's final) or compute a provisional estimate from the child's earliest available print and explicitly version/revise it once a firmer price exists, so a backtest run today knows a later-settled value differs from what the pipeline emitted that day. Either way, pretending the factor was knowable at the moment of your job's run is the actual error -- the fix is making the delay or revision visible, not papering over it with a same-day placeholder treated as final.`,
    answer: `The spin-off's adjustment factor genuinely isn't computable until the child trades, so running the job before that happens isn't a bug to silence -- it's a real data-availability gap. Either defer the parent's adjustment by a day and mark that date provisional, or compute a provisional factor from an early print and explicitly version/revise it once a firmer price exists, so any backtest knows which factor was actually available on which date rather than treating a same-day placeholder as final.`,
    python: `import pandas as pd

# the child's price doesn't exist yet at the time the EOD job runs on
# the ex-date itself -- this is a genuine data gap, not a bug to patch
child_price_available_date = pd.Timestamp("2026-03-11")  # one day late

def adjustment_factor_as_of(as_of_date, child_price):
    if as_of_date < child_price_available_date or child_price is None:
        return None  # honestly: not yet computable, don't fake a number
    combined_pre_spin = 150.00
    return (combined_pre_spin - child_price) / combined_pre_spin

# on the ex-date itself: factor is genuinely unknown -- mark it, don't guess
factor_on_ex_date = adjustment_factor_as_of(pd.Timestamp("2026-03-10"), None)
print("ex-date factor:", factor_on_ex_date)  # None -- correctly "not yet available"

# one day later, the child has a real price -- now it's computable
factor_next_day = adjustment_factor_as_of(pd.Timestamp("2026-03-11"), child_price=8.25)
print("next-day factor:", round(factor_next_day, 5))`,
    trap: `Filling in a "placeholder" adjustment factor of 1.0 (no adjustment) on the ex-date just so the pipeline doesn't error, and then forgetting to go back and overwrite it once the child's real price exists -- the parent's history silently stays unadjusted forever for that one critical date, understating the actual return investors experienced across the spin-off.`,
  },
  {
    id: "qr-cleaning-20261203-outlier-inflates-its-own-zscore-threshold",
    module: "cleaning",
    title: "A single fat-finger print inflates the very standard deviation used to flag it, understating its own z-score",
    difficulty: "hard",
    question: `You scan a stock's daily returns for data errors by flagging anything beyond 5 standard deviations from the mean. A known fat-finger print -- a single day that's really a typo, not a real move -- comes back with a z-score of only about 7.5. That clears your threshold, but less comfortably than you'd expect for an obvious typo sitting in 60 days of otherwise calm, quiet returns. What's going on, and what's the more robust fix?`,
    thinking: `Mean and standard deviation are themselves computed FROM the same data you're trying to screen, which creates a feedback loop: the one wild outlier you're trying to detect also drags the mean toward itself and, much more severely, inflates the standard deviation, since squaring a big deviation in the variance formula makes a single extreme point dominate the sum. The threshold you're comparing against is measured in units that the outlier itself corrupted -- so the detector's yardstick gets longer exactly when you need it to stay short, and a print that should look like 50+ sigma in a clean world instead limps in around 7 or 8. The standard fix is to swap in robust statistics that don't let one point dominate: use the median instead of the mean, and the median absolute deviation (MAD) instead of the standard deviation, scaled by 0.6745 so it's comparable to a normal-distribution sigma. Neither statistic moves much when you change one point out of sixty, so the outlier's score comes out looking like what it actually is.`,
    answer: `Mean and standard deviation are computed from the same sample you're screening, so the one outlier you want to catch also drags the mean toward itself and inflates the standard deviation (squaring in the variance formula lets one extreme point dominate), which stretches the very yardstick used to judge it -- the detector's threshold gets corrupted by the thing it's trying to detect, so an obvious typo can limp in around z equals 7 or 8 instead of screaming. Swap in robust statistics instead: the median (barely moved by one point) and the median absolute deviation, scaled by 0.6745 to be comparable to a normal sigma, neither of which a single extreme print can meaningfully drag around.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
returns = pd.Series(rng.normal(0, 0.01, 60))
returns.iloc[30] = 0.45  # one fat-finger print, far outside any normal daily move

# naive: mean/std computed from the SAME sample the outlier corrupted
z_naive = (returns - returns.mean()) / returns.std()

# robust: median and median absolute deviation barely move for one bad point;
# 0.6745 rescales MAD to be comparable to a normal distribution's sigma
mad = (returns - returns.median()).abs().median()
z_robust = 0.6745 * (returns - returns.median()) / mad

print("naive z at the bad print:        ", round(z_naive.iloc[30], 2))
print("naive z, next-largest move elsewhere:", round(z_naive.drop(30).abs().max(), 2))
print("robust z at the bad print:        ", round(z_robust.iloc[30], 2))
# the naive score (~7.5) barely clears a 5-sigma bar; the robust score (~50+)
# isn't close to ambiguous -- same data, same day, very different verdict`,
    trap: `Treating "it cleared the 5-sigma threshold" as reassurance that the detector is working well, rather than as a warning sign on its own -- a genuinely obvious, isolated bad print should score as wildly extreme, and a borderline score on an otherwise-calm series is itself evidence that the yardstick measuring it has been contaminated by the thing it's measuring.`,
    followUp: `Does this self-contamination problem get better or worse if there are TWO fat-finger prints in the same 60-day window instead of one? (Worse for the naive mean/std version -- two outliers inflate the variance even further, potentially masking each other's z-scores -- while MAD stays robust up to nearly 50% contamination of the sample, so the robust version degrades far more gracefully.)`,
  },
  {
    id: "qr-cleaning-20261204-options-strike-multiplier-special-dividend-adjustment",
    module: "cleaning",
    title: "A special dividend adjusts an option's strike AND multiplier, not just the underlying's price history",
    difficulty: "hard",
    question: `A stock pays an unusually large special dividend. You've already back-adjusted its equity price history the normal way. Now you need to clean up the options chain for that name around the ex-date. What actually needs to change on the option contracts themselves, and why is "just adjust the strike down by the dividend amount" wrong?`,
    thinking: `A regular dividend doesn't touch option contract terms at all -- it's priced into the option's value through the underlying's expected price drop, nothing on the contract changes. A special dividend above a size threshold is different: the options clearinghouse issues a contract adjustment, because a special dividend is economically similar to a partial return of capital, and leaving the contract terms untouched would hand option holders a windfall or loss unrelated to the stock's actual performance. The adjustment has two pieces, not one: the strike price is reduced by (roughly) the dividend amount, AND the deliverable multiplier changes to preserve the contract's pre-dividend economic value -- in extreme cases the contract starts delivering a non-round number of shares. A vendor's options history that only shows a strike change, with the multiplier still reading 100, is giving you half the adjustment.`,
    answer: `Adjusting only the strike and leaving the multiplier at 100 misses the second half of a real special-dividend adjustment: the strike moves down by roughly the dividend amount, AND the contract's deliverable multiplier is rescaled to preserve its pre-dividend economic value -- it can become a non-round number of shares. Pulling an options history without checking for a flagged corporate-action adjustment on that series will silently misprice every Greek computed from strike and multiplier around the ex-date.`,
    python: `import pandas as pd

# a toy options reference table before the adjustment
chain = pd.DataFrame({
    "contract": ["XYZ_100C", "XYZ_105C"],
    "strike": [100.0, 105.0],
    "multiplier": [100, 100],   # shares per contract, pre-adjustment
})

special_div = 8.0           # unusually large, triggers the adjustment
underlying_pre_div = 120.0   # last price before the ex-date

# strike moves down by (roughly) the dividend amount
chain["strike_adj"] = chain["strike"] - special_div

# multiplier is rescaled to preserve the contract's pre-dividend notional --
# NOT left at 100, the part a naive strike-only fix misses
scale = underlying_pre_div / (underlying_pre_div - special_div)
chain["multiplier_adj"] = (chain["multiplier"] * scale).round(4)

print(chain[["contract", "strike_adj", "multiplier_adj"]])
# multiplier_adj is now around 107.14, not 100 -- a naive "just shift the
# strike" fix would misstate every contract's actual deliverable value`,
    trap: `Treating a special dividend like an ordinary dividend (no contract change needed) or like a stock split (strike and multiplier both scale by the same ratio) both misfire -- the real adjustment is additive on the strike and multiplicative on the multiplier, two different operations, and getting either one wrong corrupts every downstream Greek that depends on strike or notional.`,
    followUp: `How do you even know an adjustment happened, if your vendor's options feed doesn't carry an explicit corporate-action flag? (Watch for an open-interest discontinuity and a multiplier that's suddenly not a round number right at the ex-date -- that's usually the tell that a silent re-tag happened upstream.)`,
  },
  {
    id: "qr-cleaning-20261205-treasury-32nds-quoting",
    module: "cleaning",
    title: "Treasury prices quoted in 32nds: 101-16 means 101.50, not 101.16",
    difficulty: "warmup",
    question: `A vendor's Treasury bond price feed shows a value of 101-16 for a 10-year note. You join this straight into a numeric "price" column and compute daily returns as a pct change. The returns come out wildly wrong on days where the format shifts between something like 101-16 and 101-165. What's going on?`,
    thinking: `Treasuries (and most government bonds) are quoted in points and 32nds, not decimal: 101-16 means 101 whole points plus 16/32, which is 101.50, not 101.16. A third digit after the hyphen, like 101-165, adds a half-32nd (so 16.5/32). Treating the hyphenated string as if it were already decimal -- or naively swapping the hyphen for a decimal point -- produces a number that's close enough to look plausible but is wrong by an amount that varies nonlinearly with the 32nds value, so the bug shows up as "noisy" returns rather than one clean, obviously-broken number. The fix has to run BEFORE any return or price calculation touches the column: parse the whole-points and 32nds parts separately and convert to true decimal, don't string-replace.`,
    answer: `Treasury prices are quoted in 32nds: 101-16 means 101 + 16/32 = 101.50, and a trailing half-32nd digit (101-165) means 101 + 16.5/32. Swapping the hyphen for a decimal point gives a plausible-looking but wrong number; parse the whole-points and 32nds parts separately and convert to true decimal before any downstream calculation.`,
    python: `import pandas as pd

def parse_32nds(price_str: str) -> float:
    # "101-16" -> 101 + 16/32; "101-165" -> 101 + 16.5/32 (half-32nd tick)
    whole, frac = price_str.split("-")
    if len(frac) == 3:
        thirty_seconds = int(frac[:2]) + int(frac[2]) / 2
    else:
        thirty_seconds = int(frac)
    return int(whole) + thirty_seconds / 32

raw = pd.Series(["101-16", "101-165", "101-08", "100-00"])
decimal_price = raw.map(parse_32nds)
print(decimal_price.tolist())
# [101.5, 101.515625, 101.25, 100.0]

# the WRONG way, for contrast: treating the hyphen as a decimal point
wrong = raw.str.replace("-", ".").astype(float)
print(wrong.tolist())
# [101.16, 101.165, 101.08, 100.0] -- plausible-looking, actually wrong`,
    trap: `Spot-checking one or two rows after a naive str.replace("-", ".") and seeing "reasonable-looking" prices in the 100-102 range. The wrongness doesn't announce itself with an out-of-range value -- it hides inside a number that still looks like a Treasury price, just a slightly different one.`,
    followUp: `Does this convention apply to all fixed income, or just Treasuries? (It's the dominant convention for US Treasuries and many government bonds; most corporate and credit instruments quote in plain decimal percent-of-par instead, so the parser needs to be asset-class-aware, not applied blindly to every "price" column in a mixed fixed-income universe.)`,
  },
  {
    id: "qr-cleaning-20261206-halt-flag-restated",
    module: "cleaning",
    title: "An exchange's halt log gets corrected weeks later -- the bad data has no price anomaly for an outlier filter to catch",
    difficulty: "hard",
    question: `Your historical tick database has a boolean is_halted column sourced from the exchange's official halt log, and you use it to exclude halted periods when computing a volatility feature. Weeks later the exchange publishes a corrected halt log for a date three months ago: a halt originally logged as 10:45-10:47 actually ran until 10:53, due to a processing error in the original feed. Your volatility feature for that stock-day was already computed and cached. What's the actual risk here, and how is it different from a bad price print?`,
    thinking: `A bad price print is a MAGNITUDE anomaly -- a statistical outlier filter (a rolling MAD, a z-score threshold) can catch it because the number itself looks wrong relative to its neighbors. A mislabeled halt window is a CATEGORICAL/structural error instead: the six extra minutes of ticks that should have been excluded look like perfectly ordinary trades, with no magnitude anomaly anywhere for a price-based filter to flag. The damage is entirely downstream, in anything that conditioned on is_halted being correct -- a volatility feature computed "only over non-halted ticks" now silently includes (or excludes) the wrong six minutes, and the resulting number itself carries no fingerprint pointing back at the cause. Operational/market-structure fields (halt status, short-sale-restriction flags, LULD bands) tend to get treated as permanent ground truth once ingested, unlike prices, which almost everyone already expects to need ongoing cleaning -- but exchanges do issue corrections to these logs, for the same reasons they correct busted trades. The fix mirrors fundamentals-restatement discipline, just applied to a boolean/categorical field: version it with a last-confirmed date, and re-run dependent features once a correction lands, rather than assuming the flag was permanent the moment it was first ingested.`,
    answer: `Bad price prints are magnitude anomalies a statistical outlier filter can catch; a corrected halt window is a categorical/structural error instead -- the extra six minutes of ticks look like perfectly ordinary trades, so there's nothing for a price-based filter to flag. The real risk is entirely downstream: anything that conditioned on is_halted being correct (like a volatility feature computed only over non-halted ticks) is silently wrong with no statistical fingerprint pointing at why. Treat operational fields like halt status the same way you'd treat a restated fundamental -- version them with a last-confirmed date, and re-run dependent features once the exchange issues a correction, instead of assuming a flag is permanent ground truth once ingested.`,
    python: `import pandas as pd

# cached feature run: computed using the halt log AS IT STOOD when the
# feature was first built
original_halts = pd.DataFrame({
    "ticker": ["XYZ"],
    "halt_start": pd.to_datetime(["2026-09-02 10:45:00"]),
    "halt_end": pd.to_datetime(["2026-09-02 10:47:00"]),
})

# the exchange's corrected log, published weeks later
corrected_halts = pd.DataFrame({
    "ticker": ["XYZ"],
    "halt_start": pd.to_datetime(["2026-09-02 10:45:00"]),
    "halt_end": pd.to_datetime(["2026-09-02 10:53:00"]),  # ran 6 min longer
})

merged = original_halts.merge(
    corrected_halts, on="ticker", suffixes=("_cached", "_corrected")
)
# a correction exists if the window actually changed -- flag for recompute
merged["needs_recompute"] = merged["halt_end_cached"] != merged["halt_end_corrected"]
print(merged[["ticker", "halt_end_cached", "halt_end_corrected", "needs_recompute"]])

# nothing about the raw tick PRICES in the extra 6 minutes looks anomalous --
# a price-based bad-tick filter would never surface this on its own`,
    trap: `Assuming a price-based outlier/bad-tick filter would eventually catch this kind of error because "bad data usually looks bad." A mislabeled halt window doesn't corrupt any individual print's price or size -- it corrupts which ticks a downstream feature includes or excludes, which is invisible to any check that only looks at price magnitude.`,
    followUp: `If you can't afford to re-run every historical feature every time the exchange issues a correction, how would you prioritize which stock-days to recompute first? (Rank by how much the correction actually changed the classification window relative to that name's trading activity in it -- minutes of reclassified time times that stock's typical volume or volatility in that window -- rather than recomputing uniformly or only when someone happens to notice a downstream number look off.)`,
  },
  {
    id: "qr-cleaning-20261208-cross-vendor-rounding-spurious-moves",
    module: "cleaning",
    title: "Two vendors rounding the same price to different decimal precision creates spurious sub-cent 'moves'",
    difficulty: "warmup",
    question: `You splice a stock's price history: vendor A's feed through 2023 reports prices to 4 decimal places, vendor B's feed from 2024 onward rounds to 2 decimal places. Right at the splice date, your daily-return outlier filter flags a "suspicious" tiny move that doesn't correspond to any real news. What's actually going on?`,
    thinking: `Before suspecting a data error, check whether the "move" you're looking at could be an artifact of how each source displays the same number, not a different number at all. A price of 101.2350 rounded to 2 decimals becomes 101.24 (or 101.23, depending on the rounding mode) -- so even a stock that didn't trade at all across the splice point can show a few-basis-point "return" purely from the precision change, which is exactly the size an outlier filter tuned for fat-finger prints might flag as something real. The fix isn't to loosen the outlier threshold everywhere, which would let real bad prints through elsewhere in the series -- it's to round every source to the coarsest shared precision (2 decimals here) before splicing, so the two halves are actually comparable numbers, and to note the precision level as metadata you check whenever you stitch vendors together.`,
    answer: `The two vendors report the same price at different decimal precision, so the splice point shows a tiny spurious "return" that's really just a rounding artifact, not a real price move -- a price of 101.2350 becomes 101.24 under vendor B's convention even if nothing traded. Round every source down to the coarsest shared precision (2 decimals here) before splicing the series, rather than loosening the outlier threshold, which would also let real fat-finger prints through elsewhere.`,
    python: `import pandas as pd

vendor_a = pd.Series([101.2350, 101.3012], index=["2023-12-29", "2023-12-30"])
vendor_b = pd.Series([101.30, 101.28], index=["2024-01-02", "2024-01-03"])

spliced = pd.concat([vendor_a, vendor_b])
print(spliced.pct_change())  # a few-bp blip right at the splice, from rounding alone

# fix: round every source to the coarsest shared precision BEFORE splicing
vendor_a_matched = vendor_a.round(2)
spliced_fixed = pd.concat([vendor_a_matched, vendor_b])
print(spliced_fixed.pct_change())  # the spurious blip is gone`,
    trap: `Widening the outlier filter's threshold until the splice-date blip stops triggering. That also raises the bar for catching a genuine fat-finger print anywhere else in the series -- the fix belongs at the precision-matching step, not the filter's sensitivity.`,
  },
  {
    id: "qr-cleaning-20261209-etf-premium-discount-vs-bad-tick",
    module: "cleaning",
    title: "An ETF trading at a persistent premium or discount to NAV isn't a bad tick -- and correcting it toward NAV is often wrong",
    difficulty: "hard",
    question: `You're cleaning a feed of ETF prices. A thinly-traded fixed-income ETF's market price sits persistently 1-2% away from the fund's published NAV (net asset value: the per-share value of the fund's underlying holdings) for days at a stretch. Your outlier filter, built for equities, flags these prints as "contaminated" and proposes correcting them toward NAV. Is that the right fix?`,
    thinking: `An ETF has two genuinely different prices: NAV, the computed value of the underlying basket, and market price, whatever the ETF's own shares trade at on-exchange, driven by supply and demand for the wrapper itself. An arbitrage mechanism -- authorized participants creating or redeeming ETF shares against the underlying basket -- normally keeps the two close, but it isn't instantaneous or costless, and it breaks down exactly where this shows up: an illiquid or hard-to-price underlying basket (common for fixed income), thin ETF trading, or stressed markets where the create/redeem mechanism itself gets slower or more expensive. A persistent premium or discount is frequently genuine, informative market information -- sometimes the live market price is a BETTER real-time read on the underlying's true value than a NAV built from stale bond-pricing-service marks, not noise to be erased. Treating NAV as ground truth and overwriting market price toward it can destroy exactly the information a researcher would want to study.`,
    answer: `Not necessarily -- NAV and market price are two different numbers that the creation/redemption arbitrage mechanism only keeps CLOSE, not identical, and that mechanism is slowest and least precise exactly where this shows up: illiquid, hard-to-price underlying baskets, common in fixed-income ETFs. A persistent premium or discount is often real information -- sometimes the market price is leading a stale NAV, not following it. Flag and investigate the divergence, track it as its own feature, but don't silently overwrite the market price toward NAV as if NAV were automatically the correct number.`,
    python: `import pandas as pd

nav = pd.Series([100.0, 100.1, 100.0, 99.9, 100.0])
market_price = pd.Series([98.3, 98.6, 98.2, 98.0, 98.4])  # persistent discount

premium_pct = (market_price - nav) / nav * 100
print(premium_pct.round(2).tolist())
# roughly -1.7% to -1.9% every single day -- not a one-off print to "fix"

# an equity-style outlier filter would flag market_price as contaminated
# relative to nav -- the right response is to track the gap as its OWN
# feature, not to overwrite one series toward the other
rolling_premium = premium_pct.rolling(3).mean()
print(rolling_premium.round(2).tolist())`,
    trap: `Treating NAV as "ground truth" just because it's labeled NAV. For many fixed-income and international ETFs, NAV itself is built from stale or model-based marks on the underlying basket, and the continuously-traded market price can be the fresher, more accurate number -- "correcting toward NAV" can mean throwing away the more current one.`,
    followUp: `Does a sudden, single-day spike in premium/discount deserve the same hands-off treatment as a persistent multi-day one? (Not necessarily -- a one-day spike is more likely a genuine bad tick or a late NAV calculation; it's the PERSISTENT, multi-day divergence that's the signature of a real structural wrapper/NAV gap worth keeping, not deleting.)`,
  },
  {
    id: "qr-cleaning-20261210-survivorship-bias-current-constituents",
    module: "cleaning",
    title: "Building a historical universe from today's index constituents silently deletes every name that was later delisted, acquired, or went bankrupt",
    difficulty: "hard",
    question: `You backtest a long-only equity strategy on "the S&P 500" over the last 20 years by taking today's list of 500 constituent tickers and pulling each one's full 20-year price history. The backtest shows a suspiciously high average return and a suspiciously low volatility compared to the real historical index. What's wrong with the universe construction, and how should it actually be built?`,
    thinking: `Today's constituent list is survivorship-FILTERED by construction -- it only contains names that are still around and still large enough to remain in the index right now, which systematically excludes every company that was removed for underperforming, got acquired, or went bankrupt over those 20 years. Averaging returns only over survivors overstates the true historical mean return, since exactly the bad outcomes were deleted, and understates true volatility, since some of the most volatile, failing names are gone -- a classic selection-on-the-outcome bias, not a random data gap. The correct universe needs the index's actual HISTORICAL point-in-time membership, which tickers were constituents on each historical date, additions and removals both, not today's roster projected backward onto history it wasn't actually part of.`,
    answer: `Today's constituent list already excludes every company removed over 20 years for underperforming, being acquired, or going bankrupt -- it's survivorship-filtered by construction, not a random sample of history. Averaging only over survivors overstates true historical mean return and understates true volatility, since the worst outcomes were deleted by definition. Build the universe from the index's actual point-in-time historical membership (additions and removals by date), not today's roster backfilled across the full 20 years.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)

# "survivors": 10 names still around today, ordinary return distribution
survivor_returns = rng.normal(0.0004, 0.012, size=(1000, 10))

# the true historical universe also included 2 names that went to zero
# partway through -- a real outcome a survivors-only pull would never see
delisted_returns = survivor_returns[:, :2].copy()
delisted_returns[500:, 0] = -1.0  # one name is wiped out at day 500
delisted_returns[700:, 1] = -1.0  # another wiped out at day 700

survivors_only_mean = survivor_returns.mean()
full_universe_mean = np.concatenate(
    [survivor_returns, delisted_returns], axis=1
).mean()

print("survivors-only mean daily return:", round(survivors_only_mean, 6))
print("full point-in-time universe mean:", round(full_universe_mean, 6))
# the full universe's mean is pulled down by the two names that failed --
# exactly the outcomes a today's-list pull silently drops`,
    trap: `Thinking this only matters for strategies that explicitly reference index membership. Any "build my universe from today's list of tickers I still have clean data for" shortcut has the identical bias, even for a strategy that never mentions index membership at all.`,
    followUp: `Does survivorship bias shrink if you only trade large, liquid, currently-well-known names? (It narrows, but rarely eliminates, the bias -- a megacap-only universe still drops names that WERE megacap and later collapsed, like a financial-crisis-era bank, so point-in-time membership still matters even inside a segment that seems to obviously survive.)`,
  },
  {
    id: "qr-cleaning-20261211-reverse-split-plus-ticker-change-same-day",
    module: "cleaning",
    title: "A reverse split and a ticker symbol change landing on the same effective date are two separate corporate actions bundled together -- handling them as one event, or in the wrong order, silently corrupts the price history",
    difficulty: "hard",
    question: `A company executes a 1-for-20 reverse split and changes its ticker symbol from "XYZA" to "XYZ" on the same effective date, which is common when a company exits bankruptcy or does a major restructuring. Your pipeline applies the split-adjustment factor keyed by ticker, then looks up "XYZA" going forward and finds nothing. What went wrong in the pipeline's assumptions, and how should a same-day combined event actually be handled?`,
    thinking: `Your pipeline implicitly assumed each historical row has exactly one stable identifier that corporate actions get applied against, but here two independent things changed on the same date: the share count (the reverse split, needing a retroactive price/volume adjustment) and the symbol used to look the stock up at all (the rename, needing a new identifier mapped onto the same underlying security). Applying the split factor keyed by the old ticker works fine for history up to and including the effective date, but any code that continues querying "XYZA" going forward is querying an identifier that no longer resolves to anything, even though the underlying company and its adjusted price history are both completely intact under the new symbol. The right model treats identifier continuity and price continuity as two separate pieces of state: a permanent, ticker-independent security ID carries the adjusted price history across the rename, while a separate ticker-to-security-ID mapping table, versioned by effective date, tells you which symbol to query at any point in time.`,
    answer: `Two independent things happened on the same date -- a share-count change (needing a retroactive price/volume adjustment) and an identifier change (needing a new ticker mapped onto the same security) -- and treating them as one bundled event, or applying the split without updating the identifier mapping, leaves code that queries the old ticker finding nothing even though the adjusted history is intact. Use a permanent, ticker-independent security ID to carry price continuity across the rename, and a separate ticker-to-security-ID mapping table versioned by effective date to resolve which symbol is valid for querying at any point in time.`,
    python: `import pandas as pd

# permanent security ID survives the rename; ticker does not
prices = pd.DataFrame({
    "security_id": ["SEC_042"] * 4,
    "date": pd.to_datetime(["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07"]),
    "raw_close": [0.40, 0.42, 8.60, 8.55],  # split-adjusted on and after 1/6
})

# the ticker-to-security-ID mapping changes effective the split date --
# it is its own small time series, not a field on the price row
ticker_map = pd.DataFrame({
    "security_id": ["SEC_042", "SEC_042"],
    "ticker": ["XYZA", "XYZ"],
    "effective_from": pd.to_datetime(["2020-01-01", "2026-01-06"]),
})

def ticker_as_of(security_id: str, as_of: pd.Timestamp) -> str:
    rows = ticker_map[ticker_map["security_id"] == security_id]
    valid = rows[rows["effective_from"] <= as_of].sort_values("effective_from")
    return valid.iloc[-1]["ticker"]

print(ticker_as_of("SEC_042", pd.Timestamp("2026-01-05")))  # XYZA
print(ticker_as_of("SEC_042", pd.Timestamp("2026-01-07")))  # XYZ`,
    trap: `Trying to fix this by treating the rename as "just another alias" and silently forward-mapping any lookup of "XYZA" to the new ticker forever. That works for a simple rename but breaks the moment a ticker gets RECYCLED to a totally unrelated company later -- the mapping needs an effective date range, not a permanent one-way alias.`,
    followUp: `What if the two events happen a few days apart instead of the same day? (The same two-piece model still works -- the split-adjustment factor's effective date and the ticker mapping's effective date just don't have to match; keeping them as independent, separately-dated pieces of state is exactly what makes same-day and different-day cases both handled by the same logic.)`,
  },
  {
    id: "qr-cleaning-20261212-split-adjusted-price-raw-volume-mismatch",
    module: "cleaning",
    title: "A split-adjustment factor applied to price but never inversely applied to historical volume breaks any dollar-volume universe filter computed over history",
    difficulty: "hard",
    question: `Your universe filter requires 60-day average dollar volume (price times share volume) above $5M, computed once over full history. A stock did a 4-for-1 split 18 months ago. Your price history is correctly split-adjusted (divided by 4 going backward), but historical share volume was never adjusted (it should be multiplied by 4 going backward, and wasn't). What does this do to the dollar-volume filter around the split date, and why does the error not just cancel out?`,
    thinking: `A split is supposed to leave dollar volume invariant: going backward in time, price divides by the split factor k and share count (and volume) multiplies by k, because the same dollar amount of trading now took k times as many shares pre-split-equivalent. Dollar volume = price * volume, so if both legs get their correct inverse adjustment, the k and 1/k cancel and the dollar figure is unchanged, exactly as it should be -- a $100 trade is $100 whether it took 1 share or 4. If you only adjust price (divide by k) and leave volume as the original raw number, you've divided the dollar-volume PRODUCT by k with nothing left to cancel it, so every pre-split day's computed dollar volume is understated by a factor of k. For a name that was genuinely liquid before the split, this can push its historical dollar volume below your $5M cutoff purely from the bug, silently and systematically excluding real trading days from the universe for a reason that has nothing to do with actual liquidity.`,
    answer: `Dollar volume is supposed to be split-invariant because price divides and volume multiplies by the same factor going backward -- when only price gets adjusted, the product is left divided by the split factor with nothing to cancel it, so every pre-split day's dollar volume is understated by exactly that factor. A previously-liquid name can get wrongly excluded from the historical universe purely from this bug. The fix: always compute dollar volume from a matched pair -- either both raw (unadjusted) price and raw volume, or both correctly split-adjusted -- never one adjusted and the other not.`,
    python: `import pandas as pd

dates = pd.date_range("2025-01-01", periods=6, freq="D")
# raw pre-split numbers: true dollar volume should be roughly flat
raw_price = pd.Series([40, 40, 40, 10, 10, 10], index=dates, dtype=float)
raw_volume = pd.Series([250_000] * 3 + [1_000_000] * 3, index=dates, dtype=float)
# split happens between day 3 and day 4: price /4, volume should be *4 (already is, in raw data)

true_dollar_volume = raw_price * raw_volume
print("true dollar volume (raw*raw):      ", true_dollar_volume.tolist())
# roughly flat at 10,000,000 -- correct, split-invariant

# BUG: adjust price for the split, but forget to adjust historical volume
split_factor = 4
adjusted_price = raw_price.copy()
adjusted_price.iloc[:3] /= split_factor  # pre-split prices divided down
buggy_dollar_volume = adjusted_price * raw_volume  # volume left un-adjusted

print("buggy dollar volume (adj price * raw volume):", buggy_dollar_volume.tolist())
# pre-split days understated by a factor of 4 -- could wrongly fail a $5M filter`,
    trap: `Trusting a split-adjusted price column by itself for any dollar-notional calculation, without checking that the volume (or shares outstanding) series it's being multiplied against carries the matching inverse adjustment.`,
    followUp: `Does this same mismatch affect a shares-outstanding-based market cap calculation? (Yes, identically -- if price is split-adjusted downward but shares outstanding is left at its raw historical value instead of being adjusted upward by the same factor, market cap comes out understated by exactly the split factor for every pre-split day.)`,
  },
  {
    id: "qr-cleaning-20261213-vendor-silently-restates-historical-ohlc",
    module: "cleaning",
    title: "A vendor's 'historical' close for the same date can differ between two pulls taken weeks apart -- silent restatement, not just corporate-action adjustment",
    difficulty: "hard",
    question: `You re-downloaded three years of daily OHLC from your vendor to extend the dataset through today, using the exact same API call as last quarter. When you diff the new pull against your old saved copy for dates that both cover, a handful of closes from over a year ago have changed by a few cents, with no split or dividend recorded on those dates. What's going on, and how should your pipeline handle it?`,
    thinking: `Not every change to a historical price comes from a corporate action you can look up. Vendors occasionally restate raw historical bars for reasons that have nothing to do with splits or dividends: a late correction to an exchange's consolidated tape, a reclassification of which venue's print counts as the official close, or a bug fix on the vendor's own side that reprocesses old data silently, with no changelog entry tied to the affected date. Because there's no corporate-action flag to explain it, a pipeline that only checks the corporate-actions feed before accepting a new pull will treat the restated number as correct without ever knowing it changed, and any cached derived feature (returns, rolling stats) computed from the old value is now stale relative to the new source of truth. The practical defense is to never silently overwrite an already-published historical bar in place -- keep both old and new values with their pull timestamp, log every diff above a tolerance when re-pulling overlapping history, and treat a sudden spike in small, unexplained diffs as a signal to ask the vendor what changed, rather than auto-trusting the newer pull as strictly better.`,
    answer: `Some vendors restate historical OHLC with no corporate action attached -- a tape correction, a venue-classification change, or a backend reprocessing bug -- so re-pulling the same historical window can legitimately return different numbers for dates you already have on file. The pipeline shouldn't silently overwrite old values in place; it should diff new pulls against the saved copy for any overlapping dates, log every unexplained change above a small tolerance, and keep both versions with a pull timestamp so a restated derived feature can be traced back to exactly when and how much the input changed.`,
    python: `import pandas as pd

old_pull = pd.DataFrame({
    "date": pd.to_datetime(["2025-03-03", "2025-03-04", "2025-03-05"]),
    "close": [142.11, 143.05, 141.98],
}).set_index("date")

new_pull = pd.DataFrame({
    "date": pd.to_datetime(["2025-03-03", "2025-03-04", "2025-03-05"]),
    "close": [142.11, 143.09, 141.98],  # 2025-03-04 quietly restated, no CA on file
}).set_index("date")

diff = (new_pull["close"] - old_pull["close"]).rename("delta")
restated = diff[diff.abs() > 1e-6]  # tolerance for float noise, not a real threshold
print(restated)
# 2025-03-04    0.04 -- unexplained by any split/dividend record

# never overwrite silently: keep both, tagged by when each was pulled
audit_trail = pd.concat(
    {"2025-06-01_pull": old_pull["close"], "2025-09-15_pull": new_pull["close"]},
    axis=1,
)
print(audit_trail.loc[restated.index])`,
    trap: `Treating "no corporate action recorded on that date" as proof the old value must have been wrong and the new pull is simply more accurate -- restatement can go either direction, and without knowing WHY it changed you can't tell which pull (if either) is right.`,
    followUp: `How would this interact with a backtest whose results you already reported? (Any derived feature or P&L number computed from the old pull is now technically stale relative to the vendor's current data -- which is exactly why saving the raw pull with its timestamp matters, so a restated result can be explained by pointing at the specific input that moved, instead of looking like an unreproducible backtest.)`,
  },
  {
    id: "qr-cleaning-20261214-spinoff-fractional-share-cash-in-lieu",
    module: "cleaning",
    title: "A spin-off's fractional-share remainder gets cash-settled -- omitting that cash-in-lieu payment from a total-return reconstruction understates what shareholders actually received",
    difficulty: "hard",
    question: `Company X spins off division Y, distributing 0.25 shares of Y for every share of X held. A shareholder with 100 shares of X is entitled to 25.0 shares of Y -- clean. But most real distribution ratios don't land on a whole number for an arbitrary share count, and exchanges don't issue fractional shares: any fractional remainder is instead paid out as cash, at Y's opening price, to the shareholder who held the fraction. If you reconstruct this spin-off's total return by crediting only "shares of Y received," what number do you get wrong, and for which shareholders is the error worst?`,
    thinking: `The distribution ratio applied to each shareholder's own holding is what actually determines whether they end up with a whole number of Y shares or a fraction, and that depends on the shareholder's own share count, not just the ratio -- a holder of 100 shares at a 0.25 ratio gets a clean 25.0 shares with nothing left over, but a holder of 97 shares gets 24.25 shares, and the 0.25-share remainder isn't distributed as part of a share; it's cashed out at Y's first trade price and paid to that specific shareholder as cash, not stock. If your total-return reconstruction only tracks "shares of Y received" and silently floors or drops the fractional remainder instead of adding its cash value back in, every shareholder whose holding doesn't divide evenly by the inverse of the ratio loses that cash-in-lieu amount from their computed return, even though they genuinely received it. The error is proportionally worst for small, odd-lot holders, where the fractional remainder is a larger share of their total position -- exactly the accounts a backtest assuming round, "clean" position sizes is most likely to mishandle.`,
    answer: `The cash-in-lieu payment for the fractional remainder is real value the shareholder received, priced at Y's distribution-date opening trade -- dropping it (by flooring fractional shares to whole shares) understates total return, and the understatement is proportionally largest for holders whose position size doesn't divide evenly by the inverse distribution ratio, since their fractional remainder is a bigger share of their total holding. A correct reconstruction adds shares_received = floor(holding * ratio) worth of Y stock plus (holding * ratio - shares_received) * Y's first trade price in cash.`,
    python: `import math

def spinoff_total_value(holding_shares: float, ratio: float, y_open_price: float) -> dict:
    # exact entitlement before rounding to a whole share count
    entitled = holding_shares * ratio
    whole_shares = math.floor(entitled)
    fractional_remainder = entitled - whole_shares
    cash_in_lieu = fractional_remainder * y_open_price
    return {
        "whole_shares_of_y": whole_shares,
        "cash_in_lieu": round(cash_in_lieu, 2),
        "total_value_received": whole_shares * y_open_price + cash_in_lieu,
    }

# 100 shares divides evenly at a 0.25 ratio -- no cash-in-lieu at all
print(spinoff_total_value(100, 0.25, y_open_price=40.0))

# 97 shares leaves a 0.25-share remainder, cashed out at Y's open price
result = spinoff_total_value(97, 0.25, y_open_price=40.0)
print(result)
# a shares-only reconstruction stops here and misses real value this
# specific shareholder was actually paid
print("value missed by a shares-only reconstruction:", result["cash_in_lieu"])`,
    trap: `Assuming the distribution ratio alone determines whether any cash-in-lieu exists -- it depends on each shareholder's own position size relative to the inverse of the ratio, so a backtest using one "representative" round lot can show zero fractional remainder while real accounts holding odd lots receive meaningful cash-in-lieu that a position-size-agnostic reconstruction never generates.`,
    followUp: `Would a backtest that always sizes positions in round lots (multiples of 100 shares) ever actually encounter this issue? (It still can, because the PRODUCT of the round lot and the distribution ratio is what has to divide evenly, not the lot size alone -- 100 shares times a 0.33 ratio still leaves a fractional remainder depending on the exact ratio's decimal precision, so even clean round-lot backtests need to handle cash-in-lieu unless the ratio itself happens to be a tidy fraction.)`,
  },
  {
    id: "qr-cleaning-20261215-split-unadjusted-volume-dollar-volume",
    module: "cleaning",
    title: "A rolling dollar-volume universe filter blends two different scales across a stock split if volume isn't adjusted the same way price is",
    difficulty: "core",
    question: `You screen for a liquid universe using a 20-day rolling average of price times volume. A stock does a 4-for-1 split mid-window. Even though nothing about the company's actual liquidity changed, your rolling dollar-volume number jumps around that date. Why, and how do you fix the feature?`,
    thinking: `Dollar volume is price times share volume, and a split changes BOTH inputs in offsetting directions on the real tape -- price drops by the split ratio and share volume rises by roughly the same ratio, so true dollar-traded-value is continuous through the split. The usual bug is that your pipeline adjusts historical PRICE for the split, which is standard practice so returns compute correctly, but leaves historical VOLUME unadjusted, or adjusts it on a different schedule. Once one side is adjusted and the other isn't, adjusted_price times raw_volume is off by roughly the split ratio on one side of the window, which produces exactly the kind of visible jump you're seeing with no real liquidity event behind it. The fix is making sure volume gets the inverse of whatever factor was applied to price, pulled from the same corporate-actions table every time.`,
    answer: `Price and share volume both get rescaled by a stock split, in opposite directions, so true dollar volume should be continuous across it -- the jump means price was split-adjusted but volume wasn't (or vice versa). Fix by applying the INVERSE of the price adjustment factor to historical volume from the same corporate-actions table, so price times volume stays apples-to-apples across the split date.`,
    python: `import pandas as pd

dates = pd.date_range("2026-06-01", periods=6, freq="D")
# split happens after day 3: price halves (2-for-1), raw volume doubles on the tape
raw_price = pd.Series([100, 101, 99, 50, 51, 49], index=dates)
raw_volume = pd.Series([1_000, 1_050, 980, 2_020, 2_000, 1_960], index=dates)
split_factor = pd.Series([2, 2, 2, 1, 1, 1], index=dates)  # price-adjustment factor

adj_price = raw_price / split_factor               # standard: make price continuous
wrong_dollar_vol = adj_price * raw_volume           # BUG: volume never adjusted
right_dollar_vol = adj_price * (raw_volume * split_factor)  # inverse factor on volume too

print(wrong_dollar_vol.round(0).tolist())  # jumps -- pre-split days read as half the real value
print(right_dollar_vol.round(0).tolist())  # smooth -- true traded value across the split`,
    trap: `Noticing the jump and "fixing" it with an ad hoc smoothing or outlier clip on the dollar-volume series itself, instead of tracing it back to the corporate-actions adjustment pipeline -- the clip hides a real scale error rather than correcting it.`,
    followUp: `Does this same bug affect shares-outstanding-based features like market cap? (Yes, in the mirror-image direction -- shares outstanding also jumps at a split, so a market-cap feature needs the same split factor applied consistently, or price times shares outstanding shows the same kind of artificial discontinuity.)`,
  },
  {
    id: "qr-cleaning-20261216-mad-outlier-detection-fat-tails",
    module: "cleaning",
    title: "Median absolute deviation (MAD) flags outliers in fat-tailed return series that a mean+std z-score misses, because the extreme point itself distorts the mean and std used to find it",
    difficulty: "core",
    question: `You're flagging outlier daily returns across a universe of small-cap names using a z-score: (return minus mean) divided by std, flagging anything beyond 4 sigma. On a stock that just had one genuine 40% single-day move, the z-score of that very day comes out unremarkable -- not flagged. Why, and what's a more robust approach?`,
    thinking: `Mean and standard deviation are themselves computed from the same data you're trying to screen, and both are heavily influenced by extreme values -- one 40% move inflates the std enough that the move looks like only 2-3 sigma relative to its own inflated denominator, hiding exactly the point you wanted to catch. This is the same self-referential problem winsorizing-after-z-scoring runs into. The median and the median absolute deviation are far more resistant to this: the median barely moves if you change one extreme point, and MAD (median of the absolute deviations from the median) likewise barely moves, so a genuine outlier still looks extreme relative to a measure of spread the outlier itself couldn't drag around. A common robust z-score uses 0.6745 times (x minus median) divided by MAD, where 0.6745 rescales MAD to be comparable to a standard deviation under a normal distribution.`,
    answer: `A single large move inflates the std used in its own z-score denominator, masking itself. Median and MAD (median absolute deviation) are robust statistics -- resistant to the very outliers you're trying to detect -- so a MAD-based robust z-score, 0.6745 times (x minus median) divided by MAD, still flags the genuine outlier because neither the median nor the MAD gets dragged around by it.`,
    python: `import pandas as pd

returns = pd.Series([0.01, -0.02, 0.005, 0.40, 0.015, -0.01, 0.02])  # one genuine 40% move

# naive: std is inflated by the very outlier it's supposed to catch
z_naive = (returns - returns.mean()) / returns.std()

# robust: median and MAD barely move when one point is extreme
median = returns.median()
mad = (returns - median).abs().median()
z_robust = 0.6745 * (returns - median) / mad  # 0.6745 rescales MAD to ~std under normality

print(z_naive.round(2).tolist())
print(z_robust.round(2).tolist())
# the 0.40 entry's robust z-score is far larger relative to the rest than its naive z-score`,
    trap: `Using a fixed sigma threshold (e.g. 4 sigma) on a std that was itself computed including the outliers -- the threshold is only meaningful if the denominator wasn't contaminated by the thing you're screening for.`,
    followUp: `Does this generalize to a cross-sectional screen, flagging outlier names on a given day instead of outlier days for one name? (Yes -- same formula, just compute the median and MAD across tickers on that date instead of across dates for one ticker.)`,
  },
  {
    id: "qr-cleaning-20261217-cross-sectional-vs-time-series-outlier",
    module: "cleaning",
    title: "A return that looks unremarkable in its own history can be a glaring outlier against sector peers the same day -- time-series and cross-sectional checks catch different errors",
    difficulty: "hard",
    question: `A mid-cap industrial stock returns +6% on a Tuesday. That's within its own normal daily range historically, so a per-stock rolling-std or MAD filter waves it through. It turns out to be a bad tick from an FX conversion error. How did it slip past your cleaning pipeline, and what check would have caught it?`,
    thinking: `A time-series outlier filter asks "is this move big relative to THIS STOCK'S own history" -- it has no idea what every other name did that same day, so a 6% move it's seen before passes clean even when it's wrong today. A cross-sectional check asks a different question: "is this move big relative to its PEERS on the SAME day," which catches exactly the error a time-series filter is blind to -- a lone name moving sharply while its sector, its beta-matched benchmark, and the broader market are all flat. The two checks aren't redundant; they catch different failure modes, and a mature pipeline runs both: time-series for a name quietly drifting outside its own normal range, cross-sectional for a name that's suddenly out of step with everything correlated to it.`,
    answer: `Time-series filters (rolling MAD/std) flag a move as unusual relative to that stock's own history; cross-sectional filters flag it as unusual relative to its peers on the same day. A move that's normal-sized for the stock but completely out of step with its sector and benchmark on that date is exactly the error time-series checks miss and cross-sectional checks catch -- run both.`,
    python: `import numpy as np
import pandas as pd

# one day's cross-section: sector peers flat, one name spikes on a bad FX tick
rets = pd.Series(
    {"AAA": 0.001, "BBB": -0.004, "CCC": 0.002, "DDD": 0.060, "EEE": -0.001},
)

# time-series check (not shown): DDD's own history has seen +-6% before -> passes clean

# cross-sectional check: is DDD an outlier relative to TODAY's peer group?
med = rets.median()
mad = (rets - med).abs().median()
robust_z = 0.6745 * (rets - med) / mad  # 0.6745 makes MAD consistent with std under normality

print(robust_z.round(2))
# DDD's robust z-score is enormous relative to a near-zero cross-section,
# even though its own time series would never have flagged it`,
    trap: `Running only a per-name time-series outlier filter and treating "passed" as "clean" -- it only ever compares a stock to its own past, so a move that's merely unusual relative to everything else trading that day has nothing to trip it.`,
    followUp: `What if the whole sector really did move together that day on genuine news? (Then the cross-sectional check correctly stays quiet too -- it flags a name that's out of step with its peers, not every name that moves; a true sector-wide move shows up as low dispersion, not a high robust z-score for any one name.)`,
  },
  {
    id: "qr-cleaning-20261218-gbx-pence-vs-gbp-pounds-mismatch",
    module: "cleaning",
    title: "LSE equities quoted in pence (GBX) versus pounds (GBP) is a currency-convention mismatch baked into the exchange, not a bad tick",
    difficulty: "hard",
    question: `You're building a cross-listed universe that includes London Stock Exchange names. One vendor's feed shows a price of 450.00 for a given LSE-listed stock on a given day; a second vendor shows 4.50 for the same ticker, same day. Both feeds label the currency "GBP". What's actually going on, and how do you handle it systematically across your whole universe rather than ticker by ticker?`,
    thinking: `This isn't a bad print from either vendor -- it's the London Stock Exchange's own quoting convention. Most LSE equities are quoted in pence (GBX, sometimes written GBp), not pounds sterling (GBP), with 100 pence to the pound, and vendors are inconsistent about whether their "currency" field actually distinguishes GBX from GBP or just defaults to GBP regardless. Left unhandled, this is a silent 100x error anywhere price gets multiplied by shares into notional, or anywhere a GBP-denominated price gets FX-converted as if it were already in pounds. The fix has to be systematic, not per-ticker: establish one canonical currency convention per instrument from a trusted reference (exchange-segment metadata, or a sanity ratio check against a known price level), then assert at ingestion time that every incoming vendor row matches that canonical convention, converting whichever side doesn't -- rather than trusting any single vendor's currency label.`,
    answer: `This is the LSE's pence-versus-pounds (GBX vs GBP) quoting convention, not a data error -- most LSE equities trade in pence, and vendors are frequently sloppy about labeling GBX distinctly from GBP. Fix it by establishing one canonical currency per instrument from a trusted reference source, then asserting at ingestion that every vendor's incoming price matches that convention (flagging anything off by roughly a factor of 100), converting as needed rather than trusting any single vendor's currency field.`,
    python: `import pandas as pd

# two vendor rows for the same LSE name, same day, both labeled GBP
rows = pd.DataFrame({
    "vendor": ["vendor_a", "vendor_b"],
    "ticker": ["LSE_CO", "LSE_CO"],
    "price": [450.00, 4.50],
    "currency_label": ["GBP", "GBP"],
})

canonical_pence_price = 450.00  # established once from a trusted reference source

# flag any row whose price differs from canonical by roughly a factor of 100,
# in either direction -- that's the GBX/GBP mismatch signature, not noise
ratio = rows["price"] / canonical_pence_price
is_likely_pounds_mislabeled_as_pence = (ratio - 0.01).abs() < 0.001
rows["corrected_price_pence"] = rows["price"].where(
    ~is_likely_pounds_mislabeled_as_pence, rows["price"] * 100
)
print(rows[["vendor", "price", "corrected_price_pence"]])`,
    trap: `Trusting the vendor's own currency_label field as ground truth -- GBX-vs-GBP mislabeling is exactly the kind of error that field most often carries, so using it to decide whether conversion is needed just propagates the same mistake into notional and P&L calculations undetected.`,
    followUp: `Are there other exchanges with the same pattern? (Yes -- South Africa quotes many equities in cents (ZAc) against the rand (ZAR) the same way, and a handful of other markets have analogous major-unit-vs-minor-unit quoting conventions; the fix is the same, establish and assert a canonical convention per instrument rather than trusting any one feed's label.)`,
  },
  {
    id: "qr-cleaning-20261219-silent-closing-print-source-switch",
    module: "cleaning",
    title: "A vendor silently switches its 'close' field from the official closing-auction print to the last regular-hours trade print partway through history, with no column rename and no announcement",
    difficulty: "hard",
    question: `You're reconciling five years of a vendor's daily close prices against your own exchange-sourced closing-auction prints. They match almost exactly for the first three years, then start showing small but consistent differences -- a few basis points on a typical day, but occasionally 30-50 basis points on days you separately know had a large closing-auction imbalance. Nothing in the vendor's schema changed: same column name, same data type, no corporate action involved. What's the likely explanation, and how would you confirm it?`,
    thinking: `Notice what kind of day makes the gap blow up: big closing-auction imbalances, not earnings days, not halts, not splits. That's the tell, because the closing auction exists specifically to net out large imbalanced order flow into one official print, and that print can differ meaningfully from wherever the stock's last regular-hours continuous trade happened to cross right before the auction -- most days those two numbers are nearly identical because imbalances are small, which is exactly why the discrepancy would hide for years in typical reconciliation tolerances. The most likely cause is an upstream data-source migration on the vendor's side -- a new exchange feed handler, a vendor switching primary data suppliers, or a internal pipeline rewrite -- that silently repoints the same "close" column from the official auction print to the last-trade-before-close print, without the vendor treating it as a breaking change because the column name and dtype never moved. Confirm it by finding the exact changeover date (binary-search the history for where the gap pattern starts appearing) and checking whether it lines up with any disclosed vendor platform migration; cross-check a handful of known-large-imbalance days against the exchange's own published auction volume and official closing price for direct confirmation.`,
    answer: `The likely cause is a silent upstream switch in what the vendor's unchanged "close" column actually sources -- from the official closing-auction print to the last regular-hours trade print, probably from a feed-handler or data-supplier migration that never showed up as a schema change. The tell is that the gap is negligible on ordinary days but spikes specifically on days with large closing-auction imbalances, because that's exactly when the auction print and the last pre-auction trade diverge. Confirm it by locating the changeover date in the history and cross-checking a few known-large-imbalance days against the exchange's own official closing print.`,
    python: `import pandas as pd
import numpy as np

# toy reconciliation: vendor close vs our own exchange-sourced auction print
df = pd.DataFrame({
    "date": pd.date_range("2024-01-01", periods=6, freq="YE") ,
    "vendor_close": [100.02, 100.01, 99.98, 101.40, 100.95, 102.10],
    "exchange_auction_close": [100.00, 100.00, 100.00, 100.00, 100.50, 101.60],
    "auction_imbalance_pct": [0.4, 0.3, 0.5, 9.8, 7.2, 6.5],  # pct of ADV
})
df["gap_bps"] = (df["vendor_close"] / df["exchange_auction_close"] - 1) * 1e4

print(df[["date", "gap_bps", "auction_imbalance_pct"]])
# gap stays within a couple bps while imbalance is small, then widens sharply
# once imbalance crosses into the high single digits -- consistent with the
# vendor field quietly tracking last-trade instead of the auction print from
# that point onward

# a real check: correlate |gap_bps| against imbalance size across many days,
# separately for an early window and a late window of the history
corr_check = df["gap_bps"].abs().corr(df["auction_imbalance_pct"])
print(f"correlation between |gap| and imbalance size: {corr_check:.2f}")`,
    trap: `Treating the small average gap as "vendor rounding noise" and widening the reconciliation tolerance to make the alerts go away, instead of asking why the gap's SIZE correlates with a specific market-structure variable (imbalance) rather than being randomly distributed. A tolerance band tuned to hide a systematic source-switch doesn't fix anything -- it just stops you from noticing it, right as the bias is largest on exactly the days a closing-auction-sensitive strategy cares about most.`,
    followUp: `Your backtest's fills are modeled off this same "close" field, assuming it's the official auction print you could actually trade at via a market-on-close order. What does the undetected switch do to a strategy that trades MOC orders around earnings-adjacent imbalance days specifically? (It quietly degrades fill realism precisely on the days the strategy cares most about -- the backtest ends up pricing MOC fills off a number that was never actually achievable through an MOC order for the affected period, overstating or understating edge exactly where the strategy's thesis concentrates.)`,
  },
  {
    id: "qr-cleaning-20261220-detect-unflagged-stock-split-price-volume-discontinuity",
    module: "cleaning",
    title: "Detecting a stock split that a vendor's feed didn't flag, by checking for a price drop near a clean ratio paired with an inverse jump in volume on the same day -- not just a large one-day price move",
    difficulty: "hard",
    question: `One of your price vendors sometimes fails to flag corporate action adjustments -- a stock does a 2-for-1 split and the feed just shows the price roughly halving overnight with no split indicator set. A naive outlier filter would see "a huge one-day return" and might winsorize or drop the day as bad data, which is wrong -- the price move is real, it needs an adjustment factor applied, not a trim. How do you detect this case specifically, without relying on the vendor's flag?`,
    thinking: `Separate two very different explanations for a huge one-day return: a genuine price shock (earnings surprise, M&A news) versus a mechanical unit change where nothing about the company's value moved at all. The tell that distinguishes them is volume, not price alone -- a real split multiplies share count by the split ratio, so volume jumps by close to the INVERSE of the price ratio on the exact same day, because the same dollar amount of trading now takes roughly twice as many shares to represent at half the price. A genuine news-driven shock has no structural reason to come with a precisely inverse volume jump on that same day. So the detector isn't "is this return large," it's "is this return close to a clean fractional ratio AND does volume move by close to the inverse of that same ratio on the same day" -- a joint condition a single-variable outlier filter can't express.`,
    answer: `Check for the two-sided signature of a split, not just the size of the return: a price drop close to a clean ratio (around -50% for 2-for-1, -67% for 3-for-1) on the same day as a volume jump close to the inverse of that ratio. A genuine price shock has no reason to pair with a precisely inverse volume move; a mechanical split does, since share count and price move in exactly offsetting directions while nothing about the company changed. Flag days meeting both conditions and apply a split adjustment factor -- don't winsorize or drop them.`,
    python: `import pandas as pd

dates = pd.date_range("2026-01-01", periods=6, freq="D")
# a 2-for-1 split lands between day 2 and day 3; this vendor's feed has
# no split-flag column set, so a naive check only sees a huge return
close = pd.Series([100.0, 101.0, 102.0, 51.3, 51.8, 52.0], index=dates)
volume = pd.Series([1_000_000, 1_050_000, 980_000, 1_960_000, 2_010_000, 1_990_000], index=dates)

ret = close.pct_change()
vol_ratio = volume / volume.shift(1)

# real split candidate: price drops near a clean ratio AND volume jumps
# by close to the INVERSE ratio on the SAME day
split_candidate = ret.between(-0.6, -0.4) & vol_ratio.between(1.6, 2.4)
print(pd.DataFrame({"ret": ret.round(3), "vol_ratio": vol_ratio.round(2), "flag": split_candidate}))

implied_factor = (1 / (1 + ret)).round(0)
flagged = implied_factor[split_candidate]
print("implied split factor:", flagged.iloc[0] if len(flagged) else None)
# implied split factor: 2.0 -- apply as an adjustment, don't winsorize this day`,
    trap: `Treating this as a univariate outlier problem and winsorizing or clipping the return -- that corrupts the pre-split history's comparability to post-split prices (dampening a real, fully explainable price-level change) while doing nothing to fix the actual issue, which is that every price and volume figure before the split date needs rescaling by the split factor, not softening.`,
    followUp: `What about a reverse split (e.g. 1-for-10), common for a struggling small-cap trying to stay above an exchange's minimum price requirement? Does the same joint check catch it? (Yes, symmetrically -- a reverse split shows a large POSITIVE one-day return close to a clean multiple, like +900% for 1-for-10, paired with a volume drop to roughly 1/10th, the same joint signature just flipped in direction.)`,
  },
  {
    id: "qr-cleaning-20261221-share-class-suffix-dotted-identifier-split",
    module: "cleaning",
    title: "A vendor's dotted identifier scheme (BRK.A, BRK.B, BF.B) breaks under a naive split('.') meant to strip an exchange suffix",
    difficulty: "warmup",
    question: `You're normalizing tickers across vendors. One vendor appends an exchange suffix with a dot, like AAPL.O for Nasdaq. You write ticker.str.split('.').str[0] to strip it -- and it silently mangles BRK.A and BRK.B into the same root symbol BRK, merging two distinct, independently-priced share classes into one instrument. How do you fix the parsing?`,
    thinking: `The core issue is that a dot in a ticker string isn't always a delimiter you control -- sometimes it's genuinely part of the identifier (a share-class letter), sometimes it's a vendor-appended venue suffix, and you cannot tell the two apart by splitting on punctuation alone. You need a reference, not a regex guess: either an explicit known-suffix map for venue codes (.O, .OQ, .N) that you strip only when the trailing piece actually matches one of those codes, or better, a real identifier field (CUSIP, ISIN, FIGI) that never needed parsing in the first place. The actual fix is almost always "don't recover structure by parsing a human-readable ticker string -- use a dedicated identifier when one exists, and when it doesn't, strip known suffixes via an explicit lookup, never a blind split."`,
    answer: `A plain split on "." can't tell "this dot is a venue suffix" apart from "this dot is a real part of the identifier." Strip venue suffixes with an explicit known-suffix map (or a vendor-supplied flag) instead of string splitting, and never collapse a share-class suffix -- BRK.A and BRK.B are different instruments with different prices, not formatting variants of the same one.`,
    python: `import pandas as pd

raw = pd.Series(["AAPL.O", "BRK.A", "BRK.B", "MSFT.O", "BF.B"])

# BUG: a blind split on "." treats every dot as a delimiter to strip,
# which silently merges BRK.A and BRK.B into the same root "BRK"
buggy = raw.str.split(".").str[0]
print(buggy.tolist())  # ['AAPL', 'BRK', 'BRK', 'MSFT', 'BF'] -- two share classes collapsed

# FIX: only strip suffixes you KNOW are venue codes, via an explicit map,
# and leave anything else -- including real share-class letters -- alone
KNOWN_VENUE_SUFFIXES = {"O", "OQ", "N", "PK"}

def strip_venue_suffix(ticker: str) -> str:
    root, sep, suffix = ticker.rpartition(".")
    if sep and suffix in KNOWN_VENUE_SUFFIXES:
        return root
    return ticker  # no dot, or the suffix isn't a known venue code -- leave as-is

fixed = raw.map(strip_venue_suffix)
print(fixed.tolist())  # ['AAPL', 'BRK.A', 'BRK.B', 'MSFT', 'BF.B']`,
    trap: `Treating every dot in a ticker string as equivalent "noise" to strip. The same character encodes two completely different things depending on vendor convention, and a rule that handles one correctly (venue suffixes) will actively destroy information in the other (share classes) unless it checks against a known list instead of just splitting.`,
    followUp: `What if a venue suffix AND a share-class suffix both appear, like BRK.A.N? Parse right to left against the known venue-suffix map first (vendors append it last), strip only that known trailing suffix, and leave whatever remains -- including any share-class dot -- untouched.`,
  },
  {
    id: "qr-cleaning-20261222-cumulative-intraday-volume-vs-per-bar-volume",
    module: "cleaning",
    title: "A vendor's intraday volume field is the session's CUMULATIVE running total, not each bar's own trade volume -- and a rolling volume feature silently compounds the mistake",
    difficulty: "core",
    question: `You're building a 5-minute-bar volume feature from an intraday feed. Each row has a volume column, and you compute rolling_volume = df["volume"].rolling(6).sum() for a 30-minute trailing total. Your numbers come out enormous -- tens of times too large by midday, and the error gets worse as the session goes on. What's actually in that column, and how do you fix the feature?`,
    thinking: `When a feature that should be a modest rolling sum of bar volumes instead grows through the session in a way that compounds rather than staying roughly flat, that's the signature of a cumulative counter being treated as a per-period delta. Some vendors report "volume" as shares traded since the day's open through that bar's timestamp, not shares traded DURING that bar -- it only ever increases across the session. Summing six of those together with rolling().sum() adds up increasingly large running totals instead of six independent per-bar volumes, which is exactly why the error compounds worse later in the day. The fix is to groupby the session date and diff() the cumulative column first to recover each bar's own true volume, then apply the rolling sum to that -- watching for the session boundary, since the very first bar of a new day has nothing to diff against.`,
    answer: `The column is the session's cumulative running volume, not each bar's own trade count -- it only ever increases through the day. Summing six of those with rolling().sum() adds increasingly large cumulative numbers instead of six real per-bar volumes, which is why the error grows worse by midday. Fix: groupby(date).diff() the cumulative column to recover true per-bar volume, filling the first bar of each session with its own raw value since there's nothing to diff it against, then roll the sum on that.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "date": ["2026-03-10"] * 4,
    "time": ["09:30", "09:35", "09:40", "09:45"],
    "cum_volume": [1000, 2500, 3200, 5100],  # cumulative since the open
})

# wrong: summing cumulative values directly -- grows far past true traded volume
wrong_rolling = bars["cum_volume"].rolling(2).sum()

# recover true per-bar volume by differencing within each session
per_bar = bars.groupby("date")["cum_volume"].diff()
# the first bar of each session has nothing to diff against -- its own
# cumulative value IS its per-bar volume, since the session just started
per_bar = per_bar.fillna(bars["cum_volume"])

correct_rolling = per_bar.rolling(2).sum()

print(wrong_rolling.tolist())    # [nan, 3500.0, 5700.0, 8300.0] -- compounding cumulative noise
print(correct_rolling.tolist())  # [nan, 2500.0, 1400.0, 2600.0] -- real per-bar totals`,
    trap: `Assuming any column literally named "volume" means per-period volume. A cumulative counter and a per-bar count look identical in a single row -- the tell only shows up once you look at the column's trend across a session (monotonically non-decreasing) versus a real per-bar volume (noisy, can go up or down bar to bar).`,
    followUp: `What happens at the first bar of the NEXT session if you forget to groupby(date) before diffing? The diff crosses the session boundary and computes "today's first cumulative reading minus yesterday's last cumulative reading," which can come out negative or wildly wrong depending on how the vendor resets the counter overnight.`,
  },
  {
    id: "qr-cleaning-20261223-negative-volume-silently-absorbed-by-abs",
    module: "cleaning",
    title: "A vendor's negative volume value (an impossible data error) gets silently absorbed by squaring or abs() in a downstream calc, instead of surfacing the bad row",
    difficulty: "warmup",
    question: `One ticker-day in your feed shows volume = -500000, clearly a vendor glitch since trade volume can never be negative. Your dollar-volume feature (price times volume) flags it immediately as an obviously wrong negative number. But a separate feature elsewhere squares volume as part of a normalization step, and that one shows nothing unusual at all. Why does the same bad row look fine in one place and broken in another, and what should you actually do about it?`,
    thinking: `Notice that a negative volume isn't a borderline or context-dependent outlier the way an unusually large return might be -- it's a value sitting entirely OUTSIDE the field's legitimate domain, since volume by definition cannot be negative, full stop. The danger is that some downstream math mathematically erases the sign: squaring or abs() turns -500000 into a large but perfectly plausible-looking positive number, so the one place you might have noticed something wrong never gets the chance to. Meanwhile price times volume happens to PRESERVE the sign, so the identical bad row glares there instead. Whether you catch a sign-erasing bug at all becomes pure luck, depending on which formula downstream happens to touch the value first. The actual fix isn't a cleverer transform -- it's validating the field against its known domain (volume >= 0) immediately at ingestion, before any computation gets a chance to launder the impossible value into something that looks fine.`,
    answer: `Negative volume is outside the field's domain entirely, not a borderline outlier -- but squaring or abs() mathematically erases the impossible sign, making the bad row look like a normal large positive value in any formula that touches it that way, while a sign-preserving formula like price times volume glares immediately. Whether the bug gets caught becomes a matter of which calculation happens to see it first. Validate volume >= 0 at ingestion, before any computation can launder a certain data error into something that looks plausible.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "ticker": ["XYZ"] * 3,
    "price": [50.0, 50.5, 51.0],
    "volume": [120000, -500000, 98000],  # the middle row is a vendor glitch
})

# squaring (or abs()) silently erases the impossible sign -- this
# "looks" like a perfectly normal, large positive volume afterward
squared_vol = bars["volume"] ** 2
print(squared_vol.iloc[1])
# 250000000000.0 -- large but plausible-looking, the error is now invisible

# price * volume PRESERVES the sign, so the identical bad row glares here
dollar_volume = bars["price"] * bars["volume"]
print(dollar_volume.iloc[1])
# -25250000.0 -- obviously wrong, but only because this formula kept the sign

# the real fix: validate the field's domain at ingestion, before any
# computation gets a chance to launder the impossible value away
invalid_volume = bars["volume"] < 0
print(bars.loc[invalid_volume])`,
    trap: `Trusting that "the numbers downstream look reasonable" means the data was clean. A sign-erasing operation can make a 100%-certain, impossible data error completely invisible in exactly the place you'd otherwise expect a sanity check to catch it.`,
    followUp: `What about a volume of exactly 0 on a day the price clearly moved? Zero is still IN-domain -- a real halt or a day with no reported print can legitimately show it -- so it needs separate handling from a negative value, which is never in-domain regardless of context. Don't lump "suspicious" and "impossible" into the same catch-all filter.`,
  },
  {
    id: "qr-cleaning-20261224-exchange-migration-microstructure",
    module: "cleaning",
    title: "A ticker's exchange migration changes tick size and opening-auction mechanics with no price-history flag",
    difficulty: "core",
    question: `A mid-cap stock moved its primary listing from NYSE to Nasdaq three years ago; the ticker symbol never changed. You're building a microstructure feature off opening-auction imbalance data, and it works fine on recent history but produces garbage for years before the migration. Your price and volume series show nothing unusual across the switch. What actually broke, and why wouldn't a normal data-quality check catch it?`,
    thinking: `Separate what a corporate action changes from what an exchange migration changes. A split, merger, or ticker change rewrites the price or volume SERIES itself, which is exactly what your cleaning checks are built to catch -- continuity gaps, implied ratios, volume discontinuities. An exchange migration is different: price and volume keep behaving completely normally across the switch, because the stock itself didn't do anything. What silently changed is the MARKET STRUCTURE the data was generated under -- NYSE and Nasdaq have historically used different opening auction designs, different minimum tick increments at points in history, and different imbalance-publication conventions. A feature built on "opening auction imbalance" is implicitly reading a specific exchange's auction mechanics into its formula; once the primary listing moves, the same column name describes a structurally different process, and no price-continuity check was ever going to catch that because the thing that broke isn't in the price series at all.`,
    answer: `The price and volume series are completely continuous because the company didn't change -- only the market microstructure generating the data did. NYSE and Nasdaq run structurally different opening auctions and imbalance-publication conventions, so a feature calibrated on one exchange's auction mechanics reads a different process after the migration, with nothing in the price or volume history itself to flag the switch. The fix is tracking primary-listing-venue as its own point-in-time attribute per ticker, not inferring it from price behavior.`,
    python: `import pandas as pd

# a minimal per-ticker listing-venue history -- maintained separately
# from the price series, since nothing in prices will ever reveal this
listing_changes = pd.DataFrame({
    "ticker": ["XYZ"],
    "effective_date": [pd.Timestamp("2023-06-12")],
    "new_venue": ["NASDAQ"],
})

bars = pd.DataFrame({
    "date": pd.date_range("2022-01-01", periods=4, freq="YS"),
    "ticker": "XYZ",
    "open_imbalance": [1000, 1200, 900, 1100],
})

# tag each bar with the venue that was ACTUALLY primary-listing at that date,
# via merge_asof against the listing-change log, not a single hardcoded venue
bars = bars.sort_values("date")
listing_changes = listing_changes.rename(columns={"effective_date": "date"}).sort_values("date")
bars = pd.merge_asof(bars, listing_changes[["date", "new_venue"]], on="date", direction="backward")
bars["venue"] = bars["new_venue"].fillna("NYSE")  # default for dates before any logged change

print(bars[["date", "venue"]])
# the auction-imbalance feature should branch its formula on this column,
# not assume one exchange's mechanics for the ticker's entire history`,
    trap: `Treating "the price and volume series look clean across the migration date" as proof the data is fine. Continuity checks only catch changes IN the series; a venue migration changes the process that GENERATES the series while leaving every individual number perfectly plausible, so a clean-looking history is exactly what you'd expect whether or not this bug is present.`,
    followUp: `What about a stock that's dual-listed and the "primary" listing designation itself flips back and forth over time (common for some ADRs and cross-listed names)? You can't resolve it with one static effective_date at all -- you need a genuine time-varying venue history, same shape as a corporate-action log, maintained with its own point-in-time discipline.`,
  },
  {
    id: "qr-cleaning-20261225-dropna-vs-fillna-policy",
    module: "cleaning",
    title: "dropna() versus fillna() as a default missing-data policy for a daily price panel -- why picking one without thinking introduces its own bias",
    difficulty: "warmup",
    question: `You load a panel of daily closing prices for 500 stocks and some cells are missing -- a halted stock, a late listing, a vendor gap. Your teammate says "just dropna() it." Someone else says "just forward-fill it." What actually changes about your dataset under each choice, and why does it matter?`,
    thinking: `Treat this as two different silent decisions, not one neutral cleanup step. dropna() on a wide panel, applied row-wise, removes any DATE where even one stock is missing -- on a 500-stock panel that can delete most of your history, since some single name is almost always missing something on any given day. Applied column-wise it instead removes entire STOCKS that ever had a gap, which quietly shrinks your universe and can introduce survivorship bias if the stocks it drops are disproportionately ones that later delisted. fillna with forward-fill avoids deleting rows or columns, but a forward-filled price is not a real observation -- it's "last known price," and if that gap was a multi-day halt, your feature engineering might compute a zero-return day that's actually an unobserved gap pretending to be "nothing happened." The right default is to decide, explicitly and separately, what a gap MEANS for your use case (halt, late listing, vendor error) before choosing dropna, ffill, or an explicit "unavailable" flag.`,
    answer: `dropna() on a panel either deletes every date with any missing name (row-wise) or deletes every name with any missing date (column-wise, which can survivorship-bias your universe). fillna/ffill keeps the shape but manufactures fake "no change" observations on days nothing was actually observed. Neither is a safe default; the right move is to classify why the value is missing first -- halt, late listing, true vendor error -- and apply a different, explicit policy to each case rather than one blanket call.`,
    python: `import pandas as pd
import numpy as np

prices = pd.DataFrame({
    "AAPL": [150.0, 151.0, np.nan, 153.0],
    "MSFT": [300.0, np.nan, 302.0, 303.0],
})

# row-wise dropna: ANY missing name on a date removes that whole date --
# on a 500-name panel this can wipe out most rows
all_present_days = prices.dropna(how="any")

# column-wise dropna: removes any STOCK that was ever missing a value --
# if dropped names skew toward later delistings, this is survivorship bias
clean_cols = prices.dropna(axis=1, how="any")

# forward-fill keeps the shape but manufactures a fake zero-return day --
# a halted stock's ffill'd price looks like "no price move" to a naive
# return calc, when really nothing was observable that day
filled = prices.ffill()

# better: keep the gap explicit and let downstream code decide
is_observed = prices.notna()`,
    trap: `Forward-filling before computing returns, so a multi-day halt shows up as a string of exact-zero daily returns instead of missing data -- a volatility or momentum feature built on that silently treats "unobserved" as "unchanged," which are very different things.`,
  },
  {
    id: "qr-cleaning-20261226-ticker-symbol-reuse-zombie-company",
    module: "cleaning",
    title: "A delisted company's ticker gets reassigned to an unrelated new company years later -- a naive JOIN on ticker splices two different companies into one continuous history",
    difficulty: "hard",
    question: `You're building a long history for a ticker, say "XYZ", by joining price and fundamentals tables purely on the ticker string. The resulting series looks continuous -- no obvious gap -- but a colleague flags that the company's business description and sector change abruptly midway through, with no corporate action recorded at that date. What's going on, and how do you prevent it?`,
    thinking: `Exchanges don't retire ticker symbols permanently -- once company A delists (bankruptcy, acquisition, going private) its ticker eventually becomes available again, and a completely unrelated company B can later list under that SAME symbol. If your database keys everything by ticker string alone with no stable identifier, a join across time silently stitches company B's post-listing history onto company A's pre-delisting history as if it were one continuous entity -- no split, no merger, no corporate action to flag the discontinuity, because as far as the ticker-keyed join is concerned nothing happened. This corrupts anything that looks at a stock's long-run behavior: a momentum or valuation feature computed across the splice compares two unrelated businesses' numbers as if they were one trajectory, and a long-run backtest that holds "XYZ" through the gap earns a return that is actually your exit price in company A relative to your entry price in company B, which is not a return anyone could have realized. The fix is the same identity discipline as every other problem in this module: never key long-run joins on a ticker symbol, which is a mutable label the exchange recycles; key on a permanent instrument identifier (CUSIP, FIGI, or a vendor's own persistent internal ID) that is retired forever with the company and never reassigned, and treat ticker as a point-in-time-varying attribute of that permanent ID, not the join key itself.`,
    answer: `Exchanges recycle delisted ticker symbols onto unrelated later companies, so a join keyed purely on the ticker string silently splices company B's later history onto company A's earlier one with no corporate-action flag anywhere, since nothing actually happened to either individual company at that date. Any feature or backtest spanning the splice treats two unrelated businesses as one continuous entity. The fix: join on a permanent, never-reassigned instrument identifier (CUSIP, FIGI, or a vendor's persistent internal ID), and store ticker only as a point-in-time attribute of that ID, never as the key itself.`,
    python: `import pandas as pd

# the trap: keying purely on the recycled ticker string
prices = pd.DataFrame({
    "ticker": ["XYZ"] * 4,
    "date": pd.to_datetime(["2020-01-01", "2020-06-01", "2023-01-01", "2023-06-01"]),
    "close": [10.0, 2.0, 55.0, 57.0],   # company A delisted near 2020, company B listed 2023
})

# a (ticker, date) -> permanent_id mapping lets you tell the two
# companies apart even though they shared the exact same ticker string
id_map = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "permanent_id": ["ID_A", "ID_B"],
    "start": pd.to_datetime(["2015-01-01", "2022-09-01"]),
    "end":   pd.to_datetime(["2020-12-31", "2099-01-01"]),
})

# join each row to the instrument that actually existed on that date,
# never to the bare ticker symbol alone
prices["permanent_id"] = prices["date"].apply(
    lambda d: id_map.loc[(id_map.start <= d) & (d <= id_map.end), "permanent_id"].iloc[0]
)
print(prices)
# each row now correctly tagged ID_A (pre-delisting) or ID_B (new listing)
# -- a groupby("permanent_id") instead of groupby("ticker") now treats
# these as the two separate companies they actually are`,
    trap: `Trusting that "no gap in the date index" means no discontinuity. Ticker recycling specifically does NOT leave a gap if the new company starts trading shortly after the old one delists -- the date index looks perfectly continuous, which is exactly why this bug survives basic sanity checks that only look for missing dates.`,
    followUp: `Your vendor's permanent IDs themselves occasionally get a new ID issued after a simple ticker change with no real corporate event -- a vendor data-modeling mistake, not a real discontinuity. How would you detect that mirror-image bug?`,
  },
];
