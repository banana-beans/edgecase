import type { QRQuestion } from "./index";

// M8 -- Backtest Mechanics: lagging discipline, cost models, rebalance
// calendars, vectorized P&L, capacity, and the classic bug catalog.
export const backtestQuestions: QRQuestion[] = [
  {
    id: "qr-backtest-20260922-rolling-hedge-ratio",
    module: "backtest",
    title: "Rolling OLS hedge ratio for a pairs trade, without lookahead",
    difficulty: "core",
    question: `You are backtesting a pairs trade: spread equals price of A minus beta times price of B, and you trade the spread's mean reversion. Beta is a hedge ratio estimated by regressing A on B. What is wrong with fitting one beta on the full sample and using it throughout the backtest, and how do you compute it correctly?`,
    thinking: `Fitting beta once on the full history and applying it to every day in that same history is a lookahead leak of the same family as full-sample z-scoring: the regression on day 100 has already seen days 101 through 2500, so the hedge ratio used to trade day 100's spread was not knowable on day 100. It also silently assumes the true relationship between A and B is CONSTANT for the entire backtest, which is rarely true -- share counts change, business mix shifts, correlation regimes break. The fix is the same pattern used throughout this module: estimate beta from a ROLLING trailing window ending strictly before today, so the hedge ratio used to construct today's spread only ever depends on information available before today. That has a real cost, not just a lookahead fix: a short rolling window reacts to genuine regime changes in the relationship but produces a noisier, more volatile beta estimate that itself adds turnover and spread-construction risk; a long window is stable but slow to react if the true relationship shifts. Verify with the same truncation test used elsewhere in this module: truncate the data at a cutoff, recompute, and the rolling-beta spread at or before the cutoff must be bit-for-bit identical to the full-sample run -- the full-sample-fit version will fail that test everywhere.`,
    answer: `Fitting one beta on the whole sample lets every early day's hedge ratio see the entire future relationship between A and B -- a full-sample-statistic lookahead leak, and it also silently assumes the relationship never changes. Fix by estimating beta on a rolling trailing window ending strictly before today, so each day's spread uses only a hedge ratio that was actually computable at the time. That costs stability: a short window reacts to real regime shifts but is noisier; a long window is stable but slow to adapt. Verify with a truncation test -- rolling beta gives identical past output when future data changes; a full-sample fit does not.`,
    python: `import pandas as pd
import numpy as np

# a_px, b_px: aligned daily prices for the two legs, index ascending dates

# WRONG: one beta from the whole sample, applied to every historical day
beta_full = np.polyfit(b_px, a_px, 1)[0]      # sees the ENTIRE future
spread_leaky = a_px - beta_full * b_px

# RIGHT: rolling beta, using only trailing data strictly before today
window = 120
def rolling_beta(a: pd.Series, b: pd.Series, win: int) -> pd.Series:
    cov = a.rolling(win).cov(b)
    var = b.rolling(win).var()
    return (cov / var).shift(1)   # shift(1): today's spread uses YESTERDAY's beta

beta_roll = rolling_beta(a_px, b_px, window)
spread_safe = a_px - beta_roll * b_px
# early rows are NaN until the window fills -- honest, not a bug

# mechanical proof of the leak, same truncation test used elsewhere:
cut = a_px.index[len(a_px) // 2]
full_a = spread_leaky.loc[:cut]
trunc_beta = np.polyfit(b_px.loc[:cut], a_px.loc[:cut], 1)[0]
trunc_a = (a_px - trunc_beta * b_px).loc[:cut]
n_changed = (full_a != trunc_a).sum()   # > 0: full-sample beta leaked

roll_full = spread_safe.loc[:cut]
roll_trunc = (a_px.loc[:cut] - rolling_beta(a_px.loc[:cut], b_px.loc[:cut], window) * b_px.loc[:cut])
assert roll_full.equals(roll_trunc)     # rolling version: past is stable`,
    trap: `Refitting the rolling beta but forgetting the shift(1) on it, so today's spread uses a beta whose rolling window includes TODAY's own prices. That is a smaller, single-day version of the same leak the rolling window was built to fix -- the truncation test with a lag of zero will still fail even though the window itself is now rolling.`,
    followUp: `Your rolling-beta spread's z-score threshold for entering the trade also needs to be computed on trailing data only. Walk through why using an expanding window for the entry threshold but a fixed rolling window for beta itself is a defensible combination, rather than an inconsistency.`,
  },
  {
    id: "qr-backtest-01-shift-discipline",
    module: "backtest",
    title: "The shift(1) discipline",
    difficulty: "warmup",
    question: `Your signal is computed from day t closing prices. Show me the exact pandas line that turns weights into P&L without lookahead, and tell me what goes wrong if you skip the shift.`,
    thinking: `Fix the timeline in your head before writing anything: information date, decision date, and the return the position earns must be strictly ordered. If your signal needs the day-t close, the earliest you can plausibly hold the resulting position is from the close of day t onward, so it earns the return from close t to close t+1 - which pandas labels as day t+1. In code, the position vector must be the weight matrix shifted forward one day before multiplying by returns. Skip the shift and day-t weights multiply day-t returns: the return from close t-1 to close t, which ENDS at the price your signal was computed from. You are trading on information from the future of the trade. The tell is a reversal-flavored signal that suddenly backtests at Sharpe 5 - mean reversion plus lookahead equals buying yesterday's losers with tomorrow's newspaper.`,
    answer: `pnl equals weights shifted by one day, multiplied elementwise by returns, summed across names: the day-t position must come from information available strictly before the return it earns. Without the shift, day-t weights earn the close-t-1-to-close-t return that ends at the very price the signal used - textbook lookahead. It inflates fast signals most: a reversal strategy jumps to absurd Sharpe because it is buying losers before the loss finishes printing.`,
    python: `import pandas as pd
# weights: dates x stocks, decided using info through the close of each date
# rets:    dates x stocks, close-to-close simple returns labeled at the END date

pos = weights.shift(1)                    # day t position = weights decided at t-1
pnl = (pos * rets).sum(axis=1)            # day t pnl: position held INTO day t

# the bug, for contrast -- never ship this:
pnl_lookahead = (weights * rets).sum(axis=1)   # WRONG: t weights earn t return

# quick self-audit: if the "wrong" version is much better, your signal
# is correlated with same-day returns -- i.e. it contains the future.
print(pnl.mean() / pnl.std(), pnl_lookahead.mean() / pnl_lookahead.std())`,
    trap: `Shifting the returns instead: weights times rets.shift(-1) gives numerically identical P&L but stamps it on the signal date. Now your P&L series is dated one day early, costs and risk are misaligned by a day, and every downstream join quietly inherits the offset. Shift positions, not returns.`,
    followUp: `shift(1) assumes you executed AT the close that produced your signal - zero computation and execution time. What does shift(2) represent, and what does it tell you if your Sharpe halves under it?`,
  },
  {
    id: "qr-backtest-02-vectorized-pnl",
    module: "backtest",
    title: "Loop-free daily P&L",
    difficulty: "warmup",
    question: `Write the complete daily P&L for a long-short equity backtest - weights DataFrame, returns DataFrame, 5 bps per dollar traded - with no loops. Where do people usually get the cost line wrong?`,
    thinking: `A daily backtest is four vectorized lines: lag the weights, earn gross P&L, charge costs on turnover, compound the net. Think about each alignment. Gross: lagged position times returns, summed across names. Costs: charged on dollars TRADED, which is the absolute day-over-day weight change summed across names - not on dollars held. Date-stamp costs on the day the trade happens, the same day the new position starts earning. Then resist the loop instinct. A row-by-row loop over dates is not just a thousand times slower; it is where lookahead bugs breed, because inside a loop you hand-mix "today" and "yesterday" variables and nothing stops you grabbing the wrong one. The vectorized shift makes the time discipline structural: the lag is in the code shape, not in your discipline.`,
    answer: `Position is weights shifted one day; gross P&L is position times returns summed across names; turnover is the summed absolute weight change; costs are turnover times 5 bps; net is gross minus costs; equity compounds net. Costs must be charged on turnover - dollars traded - not on gross exposure, and stamped on the trade date. Loops are wrong twice: orders of magnitude slower, and they invite the exact date-mixing errors shift makes impossible.`,
    python: `import pandas as pd
COST = 5.0 / 10000.0                       # 5 bps per dollar traded

pos = weights.shift(1)                     # lag: t position from t-1 decision
gross = (pos * rets).sum(axis=1)           # daily gross return of the book

turnover = weights.diff().abs().sum(axis=1)  # dollars traded per $1 of book
costs = turnover * COST                    # cost hits on the trade date
net = gross - costs

equity = (1.0 + net.fillna(0.0)).cumprod() # compounded equity curve

# the classic anti-pattern, shown only to name it:
# for date, row in weights.iterrows(): ...   # 1000x slower AND the loop
# body is where lookahead bugs live -- today/yesterday get hand-mixed.
print(net.mean() / net.std() * (252 ** 0.5))  # annualized net Sharpe`,
    trap: `Charging costs on gross exposure instead of turnover - 5 bps times the whole book every day taxes HOLDING, not trading, and murders low-turnover strategies by roughly 12 percent a year at gross 1. The symmetric bug, forgetting day-one entry costs and final liquidation, flatters short backtests.`,
    followUp: `This P&L is in weight-space returns, which silently assumes you re-lever to constant gross daily. What changes if you track dollar positions on fixed capital instead, and when does the difference matter?`,
  },
  {
    id: "qr-backtest-03-compounding",
    module: "backtest",
    title: "Compounding vs additive returns",
    difficulty: "warmup",
    question: `One analyst sums daily returns to get a 10-year cumulative number; another compounds them. The answers differ badly. Who is right, when does the gap matter, and which should a backtest report?`,
    thinking: `Ask what question each number answers. Summing daily returns approximates a strategy that bets the SAME fixed dollar amount every day - profits are withdrawn, losses topped up. Compounding answers what happens to reinvested capital, which is what an investor actually experiences. Over short windows with small returns the two nearly agree, because log(1+r) is approximately r. Over ten years the gap is enormous and systematically ordered: compounding is dragged below the sum by variance - the average of the compounded path loses roughly half the variance per period relative to the arithmetic sum. Lose 50 percent then gain 50 percent: additive says flat, compounding says down 25, and compounding is what your account statement says. Practical workflow: use log returns when you want addition to be legitimate, report compounded (geometric) performance, and keep arithmetic daily returns for Sharpe, whose numerator is an arithmetic mean.`,
    answer: `Compounding reflects reinvested capital and is what to report; summing models constant-dollar betting and only approximates reality when returns are small and the window short. The gap is variance drag: geometric growth is approximately arithmetic mean minus half the variance, so volatile strategies look systematically better under addition. Down 50 then up 50 is flat additively but minus 25 compounded. Use log returns if you need additivity; keep arithmetic returns for Sharpe.`,
    python: `import numpy as np
import pandas as pd
rng = np.random.default_rng(0)
# 10 years of daily returns: modest edge, realistic vol
r = pd.Series(rng.normal(0.0004, 0.012, 2520))

additive = r.sum()                          # constant-dollar fiction
compounded = (1.0 + r).prod() - 1.0         # what capital actually does
log_total = np.log1p(r).sum()               # log returns: addition is legal
print(additive, compounded, np.expm1(log_total))  # last two agree exactly

# variance drag, visible directly:
# geometric mean/day ~ arithmetic mean/day - 0.5 * daily variance
drag = 0.5 * r.var()
print(r.mean() - drag, np.log1p(r).mean())  # ~ equal: the drag is real`,
    trap: `Computing Sharpe from log returns "for consistency". Sharpe's numerator is the arithmetic expected return - that is what compensates risk per period. Log returns understate it by the variance drag, so high-vol strategies get unfairly penalized twice. Compound for the equity curve, stay arithmetic for Sharpe.`,
  },
  {
    id: "qr-backtest-04-cost-survival",
    module: "backtest",
    title: "Does it survive costs?",
    difficulty: "core",
    question: `Your strategy turns over 40 percent a day two-sided and costs are 5 bps per dollar traded. Gross Sharpe is 1.2 on 10 percent annualized vol. Walk me through whether it survives.`,
    thinking: `Do the arithmetic before any opinion. Cost drag per day is turnover times cost rate: 0.40 times 5 bps is 2 bps a day, times 252 is about 5 percent a year. Gross annual return is Sharpe times vol: 1.2 times 10 percent is 12 percent. Net is roughly 7 percent, and since costs are nearly constant they barely change vol, so net Sharpe is about 0.7. It survives - but you just watched costs eat over 40 percent of the Sharpe, so interrogate the cost number itself. Is 5 bps all-in: spread, impact, fees, borrow on the short side? Impact grows with size, so at target AUM 5 might really be 10 - rerun at 10 bps and the drag doubles to 10 percent a year, Sharpe about 0.2, strategy dead. The deliverable is not yes or no; it is net Sharpe as a function of the cost assumption, plus the breakeven cost.`,
    answer: `Drag is 0.40 times 5 bps times 252, about 5 percent a year. Gross return is 1.2 times 10 percent, so 12; net about 7, and net Sharpe about 0.7 since costs add little vol. So it survives at 5 bps - but costs consumed 40 percent of the Sharpe, and at 10 bps all-in it is roughly dead. Breakeven is about 12 bps. I would present net Sharpe versus cost assumption, not a point estimate.`,
    python: `import numpy as np
turn = 0.40            # two-sided daily turnover (fraction of book traded)
vol = 0.10             # annualized vol of the strategy
sr_gross = 1.2

gross_ann = sr_gross * vol                 # 12% a year gross
for cost_bps in [3, 5, 10, 15]:
    drag = turn * cost_bps / 10000.0 * 252 # certain, linear-in-turnover drag
    net = gross_ann - drag
    sr_net = net / vol                     # costs ~ constant: vol unchanged
    print(cost_bps, round(net, 4), round(sr_net, 2))
# 5bps -> net ~7%, SR ~0.70 : alive
# 10bps -> net ~2%, SR ~0.19 : dead in practice
# breakeven cost: gross_ann / (turn * 252) ~ 11.9 bps
print(gross_ann / (turn * 252) * 10000)`,
    trap: `Treating 5 bps as a constant of nature. Quoted costs are for someone else's size and market regime; impact scales with your AUM and spikes in stress. A strategy whose viability flips between 5 and 10 bps has no margin of safety - the honest answer names that fragility explicitly.`,
    followUp: `Same numbers, but now you can smooth the signal and cut turnover to 15 percent at the cost of 20 percent of the gross alpha. Do the arithmetic - is the trade worth it?`,
  },
  {
    id: "qr-backtest-05-impact-models",
    module: "backtest",
    title: "Linear vs square-root impact",
    difficulty: "core",
    question: `When is a flat per-dollar cost model good enough, and when do you need square-root market impact? What actually changes in the backtest's conclusions?`,
    thinking: `Separate the two physical costs. Crossing the spread costs roughly half the bid-ask per share regardless of your size - per dollar traded that is flat, so a linear model (cost proportional to turnover) captures it. Moving the price is different: to trade a meaningful fraction of a stock's daily volume you climb the book and signal your intent, and the empirical regularity across decades of execution data is that this impact scales with daily volatility times the SQUARE ROOT of your trade as a fraction of average daily volume. Square root means concave: doubling size less-than-doubles per-share impact but total cost still grows superlinearly in size. The consequence for backtests: a linear model makes net Sharpe independent of AUM, which is fiction. Square-root impact makes Sharpe decay as capital grows - the backtest stops answering "is this profitable" and starts answering "at what size does it stop being profitable".`,
    answer: `Flat-per-dollar is fine while your trades are a tiny fraction of daily volume - spread dominates and it is size-independent. Once you trade meaningful participation, use square-root impact: cost per dollar scales with volatility times the square root of trade size over average daily volume. The strategic difference: linear costs leave net Sharpe flat in AUM; square-root impact makes Sharpe a decreasing function of capital, turning the backtest into a capacity estimate rather than a yes/no.`,
    python: `import numpy as np
# per-dollar cost of one trade in one name, as trade size grows
adv = 20e6                    # average daily volume traded, dollars
sigma = 0.02                  # daily volatility of the stock
spread_bps = 3.0              # half-spread cost, size-independent
k = 0.6                       # impact coefficient, empirically ~0.3-1.0

q = np.array([0.1e6, 0.5e6, 1e6, 2e6, 5e6])   # trade sizes in dollars
lin = np.full(q.shape, spread_bps)             # flat: spread only
impact = k * sigma * np.sqrt(q / adv) * 10000  # sqrt law, in bps

for qi, li, ii in zip(q, lin, impact):
    print(int(qi), round(li, 1), round(ii, 1), round(li + ii, 1))
# at 0.5% of ADV impact ~ 8bps already rivals spread; at 25% of ADV
# it is ~60bps and dominates. same STRATEGY, cost per dollar tripled
# purely because size grew -- linear models cannot express this.`,
    trap: `Backtesting at 5 bps flat, raising capital, and being confused when live costs triple. The model was not wrong at small size - it was extrapolated. The related trap is calibrating k from your own small live trades and assuming it holds at 10x participation.`,
    followUp: `Square-root impact partly REVERTS after you finish trading - temporary versus permanent impact. Why does that distinction matter enormously for a fast signal but barely at all for a slow one?`,
  },
  {
    id: "qr-backtest-06-rebalance-calendar",
    module: "backtest",
    title: "Monthly signal, daily prices",
    difficulty: "core",
    question: `Your signal updates monthly but you have daily returns. How do you build the daily weight matrix for the backtest, and what subtle error does the obvious forward-fill introduce?`,
    thinking: `The obvious construction: place target weights on each rebalance date, reindex to the daily calendar, forward-fill. Now ask what forward-fill physically asserts: that your WEIGHTS are constant between rebalances. But real holdings drift - winners grow as a fraction of the book, losers shrink. Constant weights would require trading back to target every single day: tiny hidden daily turnover your cost line never charges, and a small mean-reversion bet (trimming winners daily) you never decided to make. The honest alternative lets weights drift with returns between rebalances and only snaps to target on rebalance dates - then turnover concentrates on those dates where costs are actually charged. For a diversified monthly equity book the P&L difference is small; for concentrated books, volatile names, or leverage it compounds. Also pin down WHICH close you rebalance at and whether the signal was available by then - calendar bugs and lookahead love rebalance dates.`,
    answer: `Reindex month-end targets to the daily calendar and forward-fill - but know that ffill freezes weights, which implicitly assumes free daily micro-rebalancing back to target and a small unintended winner-trimming bet. The cleaner version lets weights drift with returns between rebalances and snaps to target only on rebalance dates, so turnover and costs land where trading actually happens. Verify signal availability at each rebalance close - stale or future signals concentrate exactly there.`,
    python: `import pandas as pd
# targets: index = month-end rebalance dates, columns = stocks
# rets:    daily returns, the master daily calendar

w_ffill = targets.reindex(rets.index).ffill()   # naive: frozen weights

# drift-aware: between rebalances, weights evolve with relative returns
# w_next = w * (1 + r) / (1 + portfolio return) -- winners grow in weight
grown = w_ffill.shift(1) * (1.0 + rets)          # numerator: each name grows
port = 1.0 + (w_ffill.shift(1) * rets).sum(axis=1)
w_drift = grown.div(port, axis=0)                # renormalize by book growth

is_rebal = w_ffill.index.isin(targets.index)     # snap back on rebal dates
w_real = w_drift.where(~pd.Series(is_rebal, index=w_ffill.index), w_ffill)

# turnover now concentrates on rebalance dates -- charge costs there,
# not smeared daily. compare: w_ffill charges (almost) nothing between
# rebalances yet silently assumes daily trading to hold weights fixed.`,
    trap: `Rebalancing ON the signal date at that day's close when the signal needs that close to compute - month-end lookahead, repeated twelve times a year. Shift the trade to the next session. It looks like a one-day detail; for turn-of-month effects it is the whole result.`,
    followUp: `Your monthly strategy's Sharpe changes noticeably when you rebalance on the 3rd business day instead of the 1st. What does that sensitivity tell you, and what would you do about it?`,
  },
  {
    id: "qr-backtest-07-cost-on-notional",
    module: "backtest",
    title: "Spot the bug: costs on notional",
    difficulty: "core",
    question: `A junior's backtest charges 5 bps times gross exposure as the daily cost. The strategy rebalances weekly. What is wrong, how big is the distortion, and which strategies does this bug favor?`,
    thinking: `Locate what costs are physically for: you pay when dollars change hands, so the cost base is dollars TRADED (turnover), never dollars HELD (notional). Then size the damage. Gross exposure 1, 5 bps daily: that is 5 bps times 252, about 12.6 percent a year in phantom costs regardless of trading. The weekly-rebalance strategy might really trade 30 percent of the book once a week - true cost around 0.30 times 5 bps times 52, roughly 0.8 percent a year. The bug overstates costs sixteenfold and would kill a perfectly good strategy in review. Now flip it: for a strategy churning 200 percent daily, notional-based costing charges 5 bps when the truth is 10 - it UNDERSTATES, flattering exactly the strategies costs should kill. One bug, two failure modes, both selecting the wrong strategies. The unit test: zero trading days must incur zero cost.`,
    answer: `Costs belong on turnover - dollars traded - not on notional held. At gross 1, the bug charges about 12.6 percent a year no matter what, versus a true cost near 0.8 percent for a weekly strategy trading 30 percent per rebalance: a 16x overstatement that kills good slow strategies. For a 200-percent-daily churner it understates instead, flattering the strategies that least deserve it. Test: a day with no trades must cost zero.`,
    python: `import pandas as pd
COST = 5.0 / 10000.0

# THE BUG: taxes holding -- nonzero cost even on days with zero trades
gross_exp = weights.abs().sum(axis=1)          # ~1.0 every day
costs_bug = gross_exp * COST                   # ~12.6%/yr of pure fiction

# CORRECT: taxes trading
turnover = weights.diff().abs().sum(axis=1)    # zero between rebalances
costs_ok = turnover * COST

ann_bug = costs_bug.mean() * 252
ann_ok = costs_ok.mean() * 252
print(round(ann_bug, 4), round(ann_ok, 4))     # ~0.126 vs ~0.008

# regression test worth keeping forever:
no_trade_days = turnover < 1e-12
assert (costs_ok[no_trade_days] == 0).all()    # no trade -> no cost`,
    trap: `Believing this bug is conservative because it usually overstates costs. It is not conservative - it is WRONG in a direction that depends on turnover, so it reorders strategies: slow good ones die, fast bad ones survive. A biased filter is worse than a noisy one.`,
    followUp: `Some real costs DO scale with notional held - short borrow fees, financing on leverage. How would you add a borrow-cost line correctly alongside the turnover-based trading cost line?`,
  },
  {
    id: "qr-backtest-08-delisting",
    module: "backtest",
    title: "Delisted names and vanishing losses",
    difficulty: "core",
    question: `Your vendor file only contains currently listed stocks, and separately, returns go NaN after a name delists mid-backtest. What do these two problems do to your results, and how do you handle a delisting day properly?`,
    thinking: `These are two distinct diseases. First, universe construction: building the historical universe from TODAY'S listings is survivorship bias - every bankruptcy and failed acquisition target is deleted from history, and since your shorts would have feasted on exactly those names (and your longs bled on them), a long-short backtest gets a phantom tailwind measured in percent per year. The fix is a point-in-time universe: membership as it stood on each historical date, with dead names included. Second, the mechanical NaN trap: after delisting, returns go NaN, and pandas sum skips NaN - so a position in a name that went to zero contributes NOTHING on its worst day. The backtest silently assumes you exited at the last quoted price, free. Proper handling: on the delist date apply the delisting return (the actual terminal payout if the vendor has it, a punitive default like minus 30 percent for bankruptcies if not), then force the weight to zero afterward.`,
    answer: `Currently-listed-only data is survivorship bias: the disasters are deleted, inflating longs and starving shorts - you need point-in-time universe membership including dead names. Separately, NaN returns after delisting get skipped by sum, so the backtest exits collapsing positions at the last price for free. On the delist date, apply the true delisting return, or a punitive default such as minus 30 percent for involuntary delistings, then zero the position permanently.`,
    python: `import pandas as pd
import numpy as np
# rets: daily returns, NaN forever after each name's delist date
# delist: Series indexed by stock -> delist date (NaT if still alive)
# dl_ret: Series indexed by stock -> terminal return (NaN if unknown)

DEFAULT_DL = -0.30                 # punitive default for involuntary delists
final = dl_ret.fillna(DEFAULT_DL)  # never let "unknown" mean "free exit"

rets_fixed = rets.copy()
alive = delist.notna()
for stk in delist.index[alive]:            # few delist events: loop is fine
    d = delist[stk]
    if d in rets_fixed.index:
        rets_fixed.loc[d, stk] = final[stk]        # terminal hit lands
        rets_fixed.loc[rets_fixed.index > d, stk] = 0.0  # then flat, not NaN

# force positions to zero after delisting so no weight lingers
# (upstream, the weight builder must also stop selecting dead names)
pnl = (weights.shift(1) * rets_fixed).sum(axis=1)
# without the fix, (w * NaN) is skipped by sum(): the -30% day vanishes.`,
    trap: `Testing whether survivorship matters by comparing against the same biased database with a different filter - both runs share the missing graveyard, so they agree, and the agreement gets misread as evidence the bias is small. You can only measure survivorship against a database that contains the dead.`,
    followUp: `Short positions make delisting handling harder: a bankruptcy is a big WIN for a short, but can you realize it? What do borrow recalls and buy-ins do to that paper profit?`,
  },
  {
    id: "qr-backtest-09-stale-signals",
    module: "backtest",
    title: "Rebalancing on stale signals",
    difficulty: "core",
    question: `Your earnings-based signal is forward-filled so every stock has a value every day. One stock stopped reporting eighteen months ago but stays listed. What is your backtest doing, and how do you cap staleness?`,
    thinking: `Forward-fill is an assumption wearing a convenience costume: it asserts the last observation is still the best estimate today. For a quarterly fundamental that is reasonable for about one quarter. Beyond that, the unbounded ffill keeps trading a ghost - and not a random ghost: firms that STOP reporting are disproportionately distressed, mid-acquisition, or delisting-bound, so stale values concentrate in exactly the names where acting on dead information is most expensive. The defense is a staleness budget: forward-fill with an explicit limit tied to the data's natural refresh cycle - around 65 business days for quarterly data - after which the signal becomes NaN and the position sizer must treat the name as no-information (zero active weight), not carry it. Then audit: compute the age of the last observation per name per day and plot its distribution. Every ffill in a pipeline should have a limit argument and a reason for its value.`,
    answer: `Unbounded ffill means the backtest confidently trades an eighteen-month-old number, and non-reporting names skew distressed, so the stale bets cluster where they hurt most. Fix: forward-fill with a limit matched to the data's cadence - roughly 65 business days for quarterly earnings - after which the value is NaN and the portfolio construction must map no-signal to no-active-position. Then monitor signal age as a first-class diagnostic.`,
    python: `import pandas as pd
import numpy as np
# raw: signal values only on announcement days, NaN elsewhere

LIMIT = 65                                  # ~ one quarter of business days
sig = raw.ffill(limit=LIMIT)                # carry at most one refresh cycle
# after LIMIT days without news the signal expires to NaN --
# downstream weighting must treat NaN as "no view", i.e. zero weight,
# NOT skip the stock silently or crash.

# staleness audit: business days since last real observation
obs = raw.notna()
day_no = np.arange(len(raw))[:, None]       # 0,1,2,... as a column
day_frame = pd.DataFrame(np.broadcast_to(day_no, raw.shape),
                         index=raw.index, columns=raw.columns)
last_obs = day_frame.where(obs).ffill()     # day number of last real print
staleness = day_frame - last_obs            # age in business days, per cell
print(staleness.stack().describe())         # tail of this distribution = risk
# rule of thumb: if the 95th percentile of staleness exceeds the data's
# refresh cycle, some ffill upstream is missing its limit argument.`,
    trap: `Mapping expired signals to zero SCORE instead of zero POSITION. A zero z-score is a real, mid-pack view and the portfolio will happily hold the name on it. No information and neutral information are different states; only the first should force the weight itself to zero.`,
  },
  {
    id: "qr-backtest-10-paper-live-gap",
    module: "backtest",
    title: "The paper-vs-live gap",
    difficulty: "core",
    question: `Your fund's strategies consistently realize about 60 percent of backtested Sharpe once live. Break the gap into its causes and tell me which you can fix in the backtest itself.`,
    thinking: `Sort the causes into three buckets before proposing fixes. Bucket one, backtest optimism you can fix: execution assumed at the exact close with full fills; understated impact at real size; ignored borrow fees, locate availability, and financing; a universe quietly including untradeable names. Bucket two, selection effects you can only discount for: the strategy that went live was the best of many tried, so its backtest embeds multiple-testing bias - winner's curse guarantees live underperformance on average even with flawless mechanics; and markets adapt, so the alpha itself decays after discovery and crowding. Bucket three, live frictions with no backtest analog: risk overlays cutting positions in drawdowns, discrete share constraints, compliance restrictions, outages. A consistent 60 percent realization across many strategies actually argues the mechanics are roughly honest and the residual is mostly bucket two - which you handle by haircutting expectations, not by patching code.`,
    answer: `Fixable in the backtest: execution and fill assumptions, size-dependent impact, borrow and financing costs, tradeability screens. Only discountable: selection bias - the live strategy won an in-sample tournament, so its backtest is optimistic by construction - plus post-discovery alpha decay and crowding. Live-only: risk overlays, discrete shares, restrictions. A stable 60 percent haircut across strategies suggests honest mechanics and dominant selection effects: the response is to haircut projections systematically, not to hunt one bug.`,
    trap: `Modeling the gap as a single fudge factor and moving on - or its opposite, endlessly re-auditing backtest code for a bug that is actually multiple-testing bias. The tell that it is selection, not mechanics: the haircut is uniform across strategies with very different turnover and cost profiles.`,
    followUp: `Design the measurement: what would you log in production, and what paired analysis would you run after six months to attribute the gap between fills, costs, and alpha decay?`,
  },
  {
    id: "qr-backtest-11-capacity",
    module: "backtest",
    title: "Estimating capacity",
    difficulty: "hard",
    question: `Your backtest assumes 100 million of capital. The PM asks: how much money can this strategy actually run? Give me a defensible first-pass capacity estimate from the backtest's own trade data.`,
    thinking: `Capacity is where costs eat the alpha, and costs bind through participation: what fraction of each name's daily volume your rebalancing consumes. Start from the trades the backtest already implies. At AUM A, the dollars traded in name i on day t are A times the absolute weight change. Impose a participation ceiling - say 5 percent of that name's average daily volume, above which square-root impact and adverse selection get ugly - and each name-day yields an implied maximum AUM: the ceiling times ADV divided by the weight change. Your book-level capacity is set by the binding name-days, but taking the absolute minimum lets one illiquid outlier define the answer; a low percentile of the distribution is the robust envelope, with the caveat that you would restructure the tail names rather than obey them. Then sanity-check with the smarter framing: capacity is not a wall but a Sharpe-versus-AUM curve from the impact model - report the AUM where net Sharpe hits your floor.`,
    answer: `From the backtest's weight changes: dollars traded per name-day equal AUM times the absolute weight change; capping participation at around 5 percent of each name's ADV turns every name-day into an implied max AUM, and a low percentile of that distribution is the first-pass capacity. Then refine: with square-root impact, capacity is really the AUM where net Sharpe decays to your minimum acceptable level - a curve, not a cliff - and turnover is the biggest lever on it.`,
    python: `import pandas as pd
# adv: dates x stocks, average daily dollar volume (e.g. 21-day mean)
# weights: the backtest's daily weights

P_MAX = 0.05                              # max participation: 5% of ADV
dw = weights.diff().abs()                 # fraction of book traded, per name-day

# implied max AUM from each name-day: A * dw <= P_MAX * adv
implied = (P_MAX * adv) / dw.where(dw > 1e-6)   # ignore negligible trades

flat = implied.stack()
cap_min = flat.min()                      # one illiquid outlier sets this
cap_p05 = flat.quantile(0.05)             # robust binding envelope
print(round(cap_min / 1e6), round(cap_p05 / 1e6))

# report the 5th percentile, but LIST the names below it -- in practice
# you would cap or drop those positions rather than let the tail set
# strategy capacity. full answer: sweep AUM through a sqrt-impact cost
# model and report net Sharpe vs AUM; capacity = AUM at your SR floor.`,
    trap: `Quoting capacity from average liquidity. Capacity is set by the binding tail - the illiquid names and the heavy-trade days - not the typical ones. An average-based estimate can be an order of magnitude too high, and the error is discovered with real money already deployed.`,
    followUp: `Turnover enters capacity roughly inversely - halve the turnover, double the capacity. Given your smoothing tools from portfolio construction, how would you trade Sharpe against capacity, and who in the firm should make that call?`,
  },
  {
    id: "qr-backtest-12-timing-sensitivity",
    module: "backtest",
    title: "Execution timing sensitivity",
    difficulty: "hard",
    question: `Delaying your backtest's execution by one extra day drops Sharpe from 1.8 to 0.4. What exactly does that experiment measure, and does it kill the strategy?`,
    thinking: `Be precise about what each lag asserts. The shift(1) run assumes you compute the signal and execute at effectively the same close - zero latency between information and position. The shift(2) run gives you a full day. The Sharpe collapse from 1.8 to 0.4 measures the alpha's decay rate at daily resolution: most of the predictive content is spent within one day of formation. That is a fact about the signal, not yet a verdict. The verdict depends on whether your real execution sits closer to lag one or lag two: if you can genuinely compute and trade near that same close, 1.8 might be attainable - but now the strategy is an execution-infrastructure bet as much as an alpha bet, and slippage in HOURS matters. If your ops realistically land mid-way, neither backtest is your strategy. The general habit: treat the lag-sensitivity curve as a standard diagnostic; steepness equals operational fragility.`,
    answer: `It measures alpha decay at daily resolution: the signal spends most of its content within a day, so the strategy's economics live in the execution gap between signal time and fill time. It is only fatal if you cannot execute near the assumed timestamp - the honest next steps are to locate your true operational lag, backtest at that lag including intraday slippage, and treat the steep decay as an infrastructure requirement and a fragility flag, not a reason to trust the 1.8.`,
    python: `import numpy as np
import pandas as pd

def ann_sharpe(pnl):
    return pnl.mean() / pnl.std() * np.sqrt(252)

# lag-sensitivity curve: THE standard robustness diagnostic.
# lag=1 assumes execution at the signal close (zero latency);
# each +1 gives execution one more day of delay.
for lag in [1, 2, 3, 5]:
    pnl = (weights.shift(lag) * rets).sum(axis=1)
    print(lag, round(ann_sharpe(pnl), 2))
# read the CURVE, not one point:
#  flat curve  -> slow alpha, execution timing is a detail
#  cliff at 2  -> fast alpha; the business case now depends on proving
#                 you can trade inside the day-one window, and on
#                 intraday slippage the daily backtest cannot see.
# a cliff plus optimistic close-fill assumptions is how strategies
# ship at paper Sharpe 1.8 and realize 0.6.`,
    trap: `Reporting the shift(1) Sharpe because "we will build fast execution later". Zero-latency close fills are the single most common optimistic assumption in daily backtests, and for fast signals they are the entire result. Underwrite the strategy at the lag you can prove today.`,
    followUp: `The curve is flat from lag 1 to 5 but the alpha is small. Flip side: what does a FLAT lag curve buy you operationally in execution cost terms, and how would you monetize that flexibility?`,
  },
  {
    id: "qr-backtest-13-sharpe-three-checklist",
    module: "backtest",
    title: "Backtest says Sharpe 3",
    difficulty: "hard",
    question: `A fresh backtest of your new idea prints Sharpe 3. Before showing anyone, what is your ordered checklist - and in your experience of these bugs, what is the base rate that the 3 is real?`,
    thinking: `Start from the prior: genuine Sharpe 3 at daily frequency in liquid markets is rare enough that "bug" should be your default hypothesis - most of what you will ever see at that level is leakage. So order the checklist by yield. First, timing: is every input shifted, including inside feature construction, joins, and the rebalance calendar - and does Sharpe survive one extra day of lag? Second, point-in-time integrity: as-of joins for fundamentals, no restated data, universe membership as of each date, delistings present. Third, costs and frictions at honest levels, charged on turnover, with borrow for shorts. Fourth, concentration: P&L by name, day, and period - is it three meme-stock days? Fifth, stale or misprinted prices manufacturing reversal alpha in illiquid names. Sixth, multiple testing: how many variants preceded this one? Each check that passes moves the posterior a little; a Sharpe that DROPS under scrutiny and stabilizes around 1 is the realistic good outcome.`,
    answer: `Ordered by hit rate: lookahead - audit every shift, join, and the rebalance calendar, then demand survival at one extra day of lag; point-in-time violations - as-of joins, universe membership, delistings; costs charged on turnover at honest levels including borrow; P&L concentration by name and day; stale-price reversal in illiquid names; and multiple-testing - count the variants that died before this one. Base rate honest answer: at daily frequency, well under one in ten survive as Sharpe 3; the good outcome is stabilizing near 1.`,
    trap: `Running the checks in whatever order is convenient and stopping at the first pass - or worse, "fixing" the backtest by iterating until Sharpe recovers, which converts a bug hunt into another round of overfitting. Decide the checklist before looking, and let the number fall where it falls.`,
    followUp: `Now invert it: the backtest prints Sharpe 0.3 on an idea with a strong prior - solid economics, worked at another shop. What is the checklist for bugs that DESTROY real alpha, and why do those get so much less attention?`,
  },
  {
    id: "qr-backtest-20260808-walk-forward",
    module: "backtest",
    title: "Walk-forward validation vs a single train/test split",
    difficulty: "hard",
    question: `You tune a lookback window and a threshold for a signal using an 8-year sample split 70/30 into train and test. It looks great out of sample. Your PM asks you to redo it with walk-forward validation before it goes live. Why isn't the single split good enough, and what does walk-forward buy you?`,
    thinking: `A single 70/30 split gives exactly ONE out-of-sample verdict, so you cannot tell whether it generalizes across regimes or whether you simply drew a lucky -- or unlucky -- test window. It is also quietly leakier than it looks: if you iterate parameter choices and re-check the same fixed test set even a few times during research, that "out of sample" set has functioned as extra training data through researcher degrees of freedom, whether or not you meant it to. Walk-forward validation refits or reselects parameters on a rolling or expanding window and scores only the NEXT chunk, chaining many small train/test folds through time. That produces a distribution of out-of-sample outcomes across different regimes instead of one number, and it mirrors how the strategy will actually be run in production -- periodically retuned on what was knowable so far. It is not immune to overfitting the walk-forward PROCESS itself, but it turns one lucky window into a visible distribution you can actually interrogate.`,
    answer: `A single split gives one out-of-sample data point, which cannot distinguish genuine generalization from a lucky test window, and repeated peeking at that fixed test set during tuning quietly leaks information back into it. Walk-forward validation chains many rolling or expanding train/test folds through time, producing a distribution of out-of-sample outcomes across different regimes and mirroring how the strategy will actually be periodically retuned in production -- turning one lucky verdict into a visible, checkable spread.`,
    trap: `Running walk-forward once, looking only at the aggregate Sharpe across all folds, and declaring victory without checking the DISPERSION between folds. A walk-forward that is excellent in some two-year windows and terrible in others is not more trustworthy than the single split -- it is the same instability, just now visible if you bother to look fold by fold.`,
    followUp: `Two designs: an expanding window, where the training set grows every fold, versus a rolling window, a fixed-size training set that slides forward. Which would you prefer for a signal you suspect is regime-dependent, and why?`,
  },
  {
    id: "qr-backtest-20260809-short-borrow-constraints",
    module: "backtest",
    title: "Modeling short-sale constraints: borrow and locate",
    difficulty: "core",
    question: `Your long-short backtest assumes every short position can be entered at any size, any time, for free. In production, shorting requires borrowing shares from a lender, paying a borrow fee, and the borrow can be recalled or simply unavailable for hard-to-borrow names. What does ignoring this do to a backtest, and how do you model it?`,
    thinking: `Separate the two costs the free-shorting assumption hides. First, borrow fee: a continuous cost, quoted in annualized basis points on the position's notional, paid for as long as the short is held -- a few basis points a year for easy-to-borrow large caps, but tens of percent annually for hard-to-borrow small caps, recent IPOs, or heavily-shorted names, easily exceeding the alpha the position was entered for. Second, availability: some names simply have no borrow supply at any price on a given day, so the short cannot be entered at all -- a backtest that ignores this silently assumes access to a short book that does not exist, and this concentrates exactly where short alpha tends to be strongest, since distressed and controversial names are disproportionately hard to borrow because everyone else wants to short them too. A defensible backtest needs a borrow-cost line charged on notional held, and a hard availability filter that removes unborrowable names from the tradable short universe rather than silently trading them for free.`,
    answer: `Free-shorting backtests both overstate short P&L (missing the borrow fee, which can be tens of percent annually on hard-to-borrow names) and overstate short CAPACITY (some names have zero borrow supply and cannot be shorted at any cost, yet the backtest happily sizes into them). Both errors concentrate exactly where short alpha is strongest, since crowded or distressed names are the ones everyone wants to borrow. Model it with a borrow-fee cost line charged on notional held, and a hard availability filter that drops unborrowable names from the tradable short universe rather than trading them for free.`,
    python: `import pandas as pd
import numpy as np

# weights: dates x stocks target weights (negative = short)
# borrow_bps: dates x stocks, annualized borrow fee in bps (from a borrow feed,
#             or a conservative tiered proxy: cap-bucket x short-interest-bucket)
# available: dates x stocks boolean, True if borrow supply exists that day

shorts = weights.clip(upper=0.0)

# 1) hard-to-borrow / unavailable names simply cannot be shorted --
#    zero them out rather than silently pricing an impossible position for free
shorts_feasible = shorts.where(available, other=0.0)

# 2) borrow fee: a HOLDING cost (like financing), charged on notional held,
#    not on turnover -- this is separate from the trading-cost line
daily_borrow_rate = borrow_bps / 10000.0 / 252
borrow_cost = (shorts_feasible.abs() * daily_borrow_rate).sum(axis=1)

longs = weights.clip(lower=0.0)
gross_ret = ((longs + shorts_feasible).shift(1) * rets).sum(axis=1)
net_ret = gross_ret - borrow_cost               # plus trading costs separately

# sanity check: how much short alpha lived in NOW-unborrowable names?
lost_short_exposure = (shorts - shorts_feasible).abs().sum(axis=1)
print(lost_short_exposure.describe())`,
    trap: `Using a single flat borrow rate (say, 30 bps) for every short in the book "to keep it simple". That materially understates cost on the hard-to-borrow tail where fees can be 20-50% annualized, and just as importantly hides the AVAILABILITY problem entirely -- a flat rate implies every name is always shortable at that price, which is false for exactly the names a short-alpha strategy wants most.`,
    followUp: `A stock you are short becomes very hard to borrow mid-quarter and your lender issues a recall notice. Your signal still says short. What does a realistic backtest do on the day of a forced buy-in versus what a naive backtest assumes?`,
  },
  {
    id: "qr-backtest-20260810-cost-model-choice",
    module: "backtest",
    title: "Linear cost vs square-root market impact",
    difficulty: "warmup",
    question: `Your backtest currently charges a flat 5 basis points per unit traded, regardless of trade size. A teammate says that is fine for a 50-million-dollar book but will badly understate costs if the strategy scales to 2 billion. What is missing from a flat linear cost, and what is the standard fix?`,
    thinking: `A flat bps-per-dollar-traded cost really models only the bid-ask spread -- a cost that genuinely is roughly proportional to notional traded, since crossing the spread costs the same rate whether you trade one share or a thousand, up to the size quoted at the touch. What it misses entirely is market impact: pushing a large order through the book moves the price against you, and that effect grows faster than linearly in size, because you consume progressively worse levels of liquidity the more you trade -- empirically and theoretically, impact scales roughly with the SQUARE ROOT of order size relative to average daily volume, not linearly. At 50 million dollars in a liquid book, impact is a rounding error next to the spread cost, so a flat rate looks fine -- the two cost models only diverge once trade size becomes a meaningful fraction of daily volume, exactly what happens when a strategy scales. The fix is a two-term cost model: a linear spread-crossing component plus a square-root impact component scaled by trade size over ADV.`,
    answer: `A flat bps rate only captures the spread-crossing cost, which genuinely is linear in size -- it is silent on market impact, the price move YOU cause by trading, which grows roughly with the SQUARE ROOT of trade size relative to average daily volume, not linearly. At small size relative to ADV the two models barely differ, which is why the flat rate looked fine at 50 million; at 2 billion, impact dominates and a linear-only model badly understates true cost. Standard fix: a two-term cost model, a linear spread component plus a square-root impact component scaled by (trade size / ADV).`,
    python: `import numpy as np

# trade_notional: dollars traded in one name on one day
# adv_notional: that name's average daily dollar volume
trade_notional = np.array([1e6, 1e6])
adv_notional = np.array([50e6, 500e6])   # same trade size, very different liquidity

spread_bps = 3.0          # linear: crossing the spread, roughly size-independent rate
impact_coef = 15.0        # bps at 100% of ADV traded -- calibrated per universe

participation = trade_notional / adv_notional          # fraction of ADV traded

linear_cost_bps = np.full_like(participation, spread_bps)
impact_cost_bps = impact_coef * np.sqrt(participation)  # square-root law

total_cost_bps = linear_cost_bps + impact_cost_bps
print(np.round(total_cost_bps, 2))
# same $1mm trade: cheap in the 500mm-ADV name, meaningfully pricier
# in the 50mm-ADV name -- a flat rate would have charged both identically`,
    trap: `Calibrating a single flat bps rate once, on a period when the strategy traded small relative to ADV, and reusing it unchanged as AUM grows. The rate that looked conservative at launch silently understates real costs precisely as the strategy scales into the size range where impact starts to dominate -- the backtest's cost line gets LESS accurate exactly when the stakes get larger.`,
    followUp: `You calibrate the impact coefficient from your own historical fills. What is the risk of estimating impact only from trades your OWN strategy already made, versus what a strategy trading 10x the size would actually experience?`,
  },
  {
    id: "qr-backtest-20260811-overnight-intraday-decomposition",
    module: "backtest",
    title: "Overnight vs intraday return decomposition",
    difficulty: "core",
    question: `You have a mean-reversion signal that looks solid on close-to-close returns, but you suspect its edge is concentrated in just the first few minutes after the open rather than spread across the trading day. How do you decompose a daily close-to-close return into its overnight and intraday components, and why does knowing the split change how you would actually trade the signal?`,
    thinking: `Start from the identity: the close-to-close return compounds two pieces that happen in completely different market states. Overnight return is open_t divided by close_{t-1} minus one -- the gap that accumulates while the market is CLOSED and nobody can trade through it continuously, only cross it in one jump at the open. Intraday return is close_t divided by open_t minus one -- the part that unfolds while the market is open and continuously tradable. Multiply (1 + overnight) by (1 + intraday) and you recover the close-to-close return exactly. Once you can measure both pieces separately, you can measure the signal's information coefficient against EACH component instead of only the blended total, and well-documented equity anomalies concentrate almost entirely in one -- short-term reversal, famously, mostly lives in the overnight gap in US equities. That matters enormously for execution realism: an edge that lives overnight can only be captured by holding a position INTO the close and through the gap, typically via a market-on-close order, with real overnight gap risk (earnings, news) the whole time you cannot trade out of it; an edge that lives intraday is captured with continuous execution and no overnight exposure at all. Backtesting only the blended close-to-close return implicitly assumes both windows are equally and freely tradable, which understates the execution difficulty and risk of whichever piece is actually driving the number.`,
    answer: `Split the close-to-close return into overnight (open over prior close, minus one -- the untradeable gap) and intraday (close over open, minus one -- the continuously tradable part); the two compound multiplicatively back to the total. Measuring the signal's IC against each component separately often reveals the edge is concentrated in one -- short-term reversal, for instance, mostly lives overnight in US equities. That determines the right execution: an overnight edge needs a market-on-close order and carries real gap risk through a window you cannot trade out of, while an intraday edge is captured with continuous execution and no overnight exposure. Backtesting the blended close-to-close number alone hides which of those two very different risk profiles you are actually underwriting.`,
    python: `import pandas as pd
import numpy as np

# open_px, close_px: wide DataFrames, dates x tickers

overnight_ret = open_px / close_px.shift(1) - 1.0     # gap: prior close -> today's open
intraday_ret = close_px / open_px - 1.0                # continuous session: open -> close

# reconciliation: the two compound back to close-to-close, exactly
close_to_close = close_px.pct_change()
recon_gap = ((1 + overnight_ret) * (1 + intraday_ret) - 1 - close_to_close).abs().max().max()
assert recon_gap < 1e-9

# decompose the signal's forward IC by component instead of only the blend
# sig: wide DataFrame, signal known as of yesterday's close
def cs_ic(a, b):
    za = a.sub(a.mean(axis=1), axis=0).div(a.std(axis=1), axis=0)
    zb = b.sub(b.mean(axis=1), axis=0).div(b.std(axis=1), axis=0)
    return (za * zb).mean(axis=1)

ic_overnight = cs_ic(sig, overnight_ret).mean()
ic_intraday = cs_ic(sig, intraday_ret).mean()
print(round(ic_overnight, 4), round(ic_intraday, 4))
# a large gap between the two tells you WHERE the edge lives, and therefore
# what execution assumption the backtest needs to make honest`,
    trap: `Assuming the overnight component is the "free" or lower-cost half just because it is often the larger share of the raw return. Overnight positions carry real gap risk -- earnings surprises and overnight news the position cannot be exited from -- that a same-day intraday round-trip never bears, so the two components differ in RISK, not only in return; a Sharpe computed by blending a low-vol intraday edge with the overnight return driving most of the raw number understates true risk unless each component's own volatility is measured separately.`,
    followUp: `Your signal's IC is strong overnight and near zero intraday. What does that suggest about the underlying economic mechanism -- is this more likely a liquidity-provision effect or an information-driven effect, and how would that change how aggressively you size the position going into the close? (Overnight-concentrated reversal is usually attributed to liquidity provision -- absorbing order-flow imbalance that built up during the day and reverts at the next open -- rather than genuine new information, which argues for disciplined, capacity-aware sizing rather than scaling up as if it were a fundamental signal.)`,
  },
  {
    id: "qr-backtest-20260812-nav-lookahead-sizing",
    module: "backtest",
    title: "Sizing today's trade off today's own NAV",
    difficulty: "hard",
    question: `Your vectorized backtest computes each day's target dollar position as target_weight * nav, where nav is the portfolio's net asset value built with nav = nav0 * (1 + strategy_returns).cumprod(). A teammate sizes today's trade using that SAME row's nav. The backtest's returns look suspiciously smooth. What's the bug?`,
    thinking: `Trace the dependency: nav on row i, built via cumprod, already folds in day i's own return before that row exists. Using nav[i] -- this same row -- to size day i's trade means the position size depends on a portfolio value that already reflects day i's own outcome, equivalent to knowing today's P&L before deciding how big a position to take today. It's a subtler cousin of the classic shift(1) signal-lagging discipline, except the leak runs through the SIZING variable, NAV, rather than the signal itself. The fix is the same idea applied one level down: size day i's position off nav as of the START of day i, i.e. nav shifted by one row, and only let nav absorb day i's return after that position is already fixed.`,
    answer: `nav[i] as constructed already includes day i's own return, so sizing day i's position off that same-row nav means you know day i's P&L before deciding day i's position size -- a lookahead leak through the sizing variable, not the signal. The position for day i must be sized off nav as of the START of day i, i.e. nav.shift(1) (yesterday's ending value), with nav[i] only reflecting the return that position actually earned. Same discipline as lagging the signal, just applied to NAV instead.`,
    python: `import pandas as pd

df = pd.DataFrame({"target_weight": weights, "asset_ret": asset_returns})
nav0 = 1_000_000.0

# WRONG: reads like an innocent one-liner, but nav on row i ALREADY
# reflects day i's own return (cumprod folds it in) -- sizing off this
# same-row nav leaks day i's own outcome into day i's own sizing
strat_ret_wrong = df["target_weight"] * df["asset_ret"]
nav_wrong = nav0 * (1 + strat_ret_wrong).cumprod()
position_wrong = df["target_weight"] * nav_wrong          # <- leak: same-row nav

# RIGHT: size off nav as of the START of the day -- shift(1) so day i's
# position uses day i-1's ending value, fixed BEFORE day i's return is known
strat_ret = df["target_weight"] * df["asset_ret"]
nav = nav0 * (1 + strat_ret).cumprod()
start_of_day_nav = nav.shift(1).fillna(nav0)
position_dollars = df["target_weight"] * start_of_day_nav   # sized off YESTERDAY's nav`,
    trap: `Vectorizing this as target_weight * nav in a single column expression without ever asking which nav row that is. It reads as perfectly ordinary code, but nav on the same row already reflects that day's own return by construction -- the leak hides inside an operation that looks completely innocent.`,
  },
  {
    id: "qr-backtest-20260813-limit-order-fills-touch-vs-cross",
    module: "backtest",
    title: "Limit order fills in a vectorized backtest: touch vs cross",
    difficulty: "hard",
    question: `Your vectorized backtest fills a resting buy limit order whenever that bar's low is less than or equal to the limit price -- price <= limit means filled. Live trading, the same strategy fills noticeably less often at that price than the backtest predicts. What's the gap, and how do you model it without dropping to bar-by-bar simulation?`,
    thinking: `The backtest rule confuses two different events: the market TOUCHING your limit price and the market actually TRADING THROUGH enough size at that price to fill YOUR order. Touch just means the bar's low reached your price at some instant -- it says nothing about how much volume traded there, how far back in the queue your order sits behind other resting orders at the same price (queue priority), or whether the touch was a single print that reversed instantly with no real liquidity behind it. "Low <= limit" during the bar is necessary for a fill but nowhere close to sufficient, and treating it as sufficient systematically overstates your fill rate, especially right at support/resistance levels where lots of other orders cluster at exactly the same round-number price and are fighting for the same queue position you are. The fix without going to full bar-by-bar event simulation: require the price to trade THROUGH your limit by some cushion, not just touch it, and cross-check against the bar's volume, only marking a fill when it's plausible your order size could have been filled given how much total volume traded at or through that level.`,
    answer: `"Low <= limit" only confirms the market touched your price, not that it traded through with enough volume to actually fill your order given queue priority -- treating touch as fill systematically overstates fill rate, worst at popular round-number levels where many resting orders compete for the same price. Fix without full event simulation: require price to trade through the limit by a small cushion rather than merely touch it, and gate the fill on the bar's volume being large enough, relative to typical volume at that price level, that your order size plausibly got through the queue -- a probabilistic fill model, not a deterministic touch rule.`,
    python: `import pandas as pd
import numpy as np

bars = pd.DataFrame({
    "low": [99.8, 100.0, 99.95], "high": [101.0, 100.5, 100.2],
    "volume": [500_000, 20_000, 800_000],   # middle bar: a thin, low-conviction touch
})
limit_price = 100.0
order_size = 50_000

# WRONG: touch-only fill rule -- fires on EVERY bar where low reaches the limit,
# including the thin bar that barely touched with almost no volume behind it
naive_fill = bars["low"] <= limit_price

# BETTER: require trading THROUGH the limit by a cushion, not just touching it,
# and require enough volume that the order plausibly cleared the queue
CUSHION = 0.02
MIN_VOLUME_MULTIPLE = 5   # order must be a small fraction of the bar's volume
realistic_fill = (
    (bars["low"] <= limit_price - CUSHION) &
    (bars["volume"] >= order_size * MIN_VOLUME_MULTIPLE)
)

print("naive fills:    ", naive_fill.tolist())      # [True, True, True]
print("realistic fills:", realistic_fill.tolist())  # thin middle bar drops out`,
    trap: `"Fixing" the overstated fill rate with a flat fill-probability haircut, like assuming only 70% of touch-triggered orders fill, applied uniformly regardless of the bar's actual volume or how far through the limit price traded. That's an improvement over the naive rule but still ignores that fill likelihood genuinely varies bar to bar with real liquidity conditions, so it can still misrank strategies that differ in how aggressively they place limits relative to typical volume.`,
    followUp: `Your realistic-fill model now shows the strategy's live fill rate is well matched by the backtest, but live slippage on FILLED orders is still worse than backtested. What's a second, separate mechanism -- distinct from the fill-rate question -- that a touch-based fill model still doesn't capture?`,
  },
  {
    id: "qr-backtest-20260814-adv-participation-cap",
    module: "backtest",
    title: "Capping trade size to a fraction of ADV",
    difficulty: "hard",
    question: `Your vectorized backtest computes target position sizes from a signal and assumes every trade fills completely, same day, at no market impact beyond your cost model. For a strategy that would need to trade 50,000 shares against a name with only 100,000 shares of average daily volume, is that realistic, and how do you cap it in a vectorized way?`,
    thinking: `No -- trying to trade 50% of a name's ADV in one day isn't realistic; real desks cap participation at roughly 5-15% of ADV per day specifically to avoid the impact a linear or square-root cost model doesn't fully capture at that size. The naive fix, dropping low-ADV names from the backtest, throws away real capacity information. Better: model the cap explicitly. Clip each day's target trade to +/- (participation_rate * ADV) and either carry the unfilled remainder forward to the next day or, as a simpler first pass, just accept the position undershoots target that day. Since ADV and participation rate are both just per-date vectors, this is a single Series.clip() against a per-day cap -- no loop needed, the same vectorization discipline the rest of the backtest already relies on.`,
    answer: `Not realistic -- 50% of ADV in a day would incur far more impact than a simple cost model captures; real desks cap participation around 5-15% of ADV per day. Model it explicitly rather than dropping the name: clip the day's signed target trade to +/- (participation_rate * ADV), vectorized with Series.clip() against a per-day cap series, and either carry the unfilled remainder forward or accept the position undershoots target that day.`,
    python: `import pandas as pd

dates = pd.date_range("2024-06-03", periods=5, freq="B")
target_shares = pd.Series([50_000, 20_000, -80_000, 10_000, 5_000], index=dates)
adv = pd.Series([100_000, 100_000, 100_000, 100_000, 100_000], index=dates)
participation_cap = 0.10   # never trade more than 10% of ADV in a single day

max_tradable = adv * participation_cap
# clip the SIGNED target to +/- the cap; simplifying assumption here is that
# anything unfilled just doesn't trade rather than carrying forward to tomorrow
filled = target_shares.clip(lower=-max_tradable, upper=max_tradable)
unfilled = target_shares - filled

print(pd.DataFrame({"target": target_shares, "filled": filled, "unfilled": unfilled}))
# day 1: wanted 50k, capped to 10k -- 40k never trades under this simplification`,
    trap: `Sizing trades purely off the signal and a fixed cost-per-share model without ever checking traded size against ADV -- the backtest will happily report filling a $50M order in an illiquid name in one day at a cost that bears no resemblance to what would actually happen.`,
  },
  {
    id: "qr-backtest-20260815-cash-drag",
    module: "backtest",
    title: "Cash drag in a long-short backtest",
    difficulty: "warmup",
    question: `Your dollar-neutral long-short backtest (100% long notional, 100% short notional, net zero) computes daily strategy return as (long P&L + short P&L) divided by gross exposure (the sum of both legs). A teammate says this understates the strategy's true return because it ignores cash. Are they right?`,
    thinking: `Separate two different things hiding under "ignores cash." First, the denominator choice: dividing by gross exposure (long + short, roughly 2x your capital in a fully-invested dollar-neutral book) versus dividing by capital (roughly 1x) changes the reported return by about 2x with zero change in actual trades -- that's a leverage-convention question, not a cash question, and it needs to be stated explicitly and applied consistently whenever you compare Sharpe ratios across backtests. Second, the genuine cash point: shorting generates cash proceeds held as collateral, and in a real fully-funded fund that collateral typically earns something close to the risk-free rate -- financing income that a pure P&L-over-exposure calculation leaves out entirely. So the teammate is right that something is being left out, but the fix isn't automatically "add cash into the P&L" -- it's making the leverage convention explicit and, only if you're benchmarking against a real funded strategy, adding back the risk-free carry on collateral.`,
    answer: `Partly right, but the two issues are different. The denominator (gross exposure vs capital) is a leverage-convention choice that scales the reported return by a fixed factor with no bearing on cash -- state it explicitly and keep it consistent across backtests you compare. The genuine cash omission is financing income: short sales generate collateral that a real fund earns roughly the risk-free rate on, which a pure P&L/exposure calculation doesn't include. Add that back only if you're comparing against a fully-funded, real-world strategy.`,
    python: `import numpy as np

long_pnl, short_pnl = 12_000, 8_000
capital = 1_000_000
gross_exposure = 2 * capital   # 100% long + 100% short

ret_on_gross = (long_pnl + short_pnl) / gross_exposure
ret_on_capital = (long_pnl + short_pnl) / capital
# same trades, same P&L -- the two "returns" differ by exactly 2x.
# neither is wrong; they answer different questions, so pick one and label it

daily_rf = 0.04 / 252   # annual risk-free rate, daily
financing_income = capital * daily_rf   # collateral earned on the short leg
fully_funded_ret = (long_pnl + short_pnl + financing_income) / capital`,
    trap: `Comparing Sharpe ratios across two backtests that silently use different denominator conventions (one on gross, one on capital). The Sharpe ratios differ by roughly the leverage ratio between them, and it looks like a genuine performance difference until someone checks the denominator each one used.`,
    followUp: `The short leg's borrow cost (what you pay to borrow hard-to-borrow shares) is separate from financing income on collateral. Where does that cost belong in the P&L, and can it ever exceed the collateral interest you're earning?`,
  },
  {
    id: "qr-backtest-20260816-execution-latency-slippage",
    module: "backtest",
    title: "Modeling execution latency in a vectorized backtest",
    difficulty: "core",
    question: `Your signal fires at the 3:55pm close-approaching snapshot, and your vectorized backtest assumes the fill happens instantly at that exact price. In reality, order routing, exchange matching, and your own risk checks add roughly 200-500ms of latency before the order reaches the book. Does this matter for a daily-rebalance equity strategy, and how would you stress-test it without abandoning vectorization?`,
    thinking: `First separate two regimes by how much latency actually costs you. For a daily-rebalance, multi-day-holding-period equity strategy, a few hundred milliseconds is economically negligible -- the price barely moves in that time relative to the strategy's whole edge, so treating the fill as instantaneous at the decision price is a reasonable approximation, and simulating microsecond-level order queues would buy essentially nothing. Latency matters far more for high-turnover or short-holding-period strategies, where a few hundred milliseconds is a meaningful fraction of the trade's expected life and adverse selection -- the market moving against you specifically because your latency let faster participants react first -- becomes a real cost. Stress-testing it without abandoning vectorization means not simulating microstructure directly: inject a randomized price-impact penalty calibrated to a latency assumption -- say, always fill some basis points worse than the decision price, scaled by that name's typical volatility over the assumed latency window -- and check whether the strategy's edge survives a range of penalty sizes. If Sharpe collapses under a penalty far smaller than realistic latency-driven slippage, the strategy's edge was an artifact of unrealistically clean fills, not the frequency you were simulating.`,
    answer: `For a daily-rebalance equity strategy, a few hundred milliseconds of order latency is economically negligible relative to the holding period and can safely be approximated as instant. It matters much more for high-turnover, short-holding strategies, where adverse selection during that window is a real cost. Stress-test it without simulating microstructure directly: inject a randomized slippage penalty scaled to short-horizon volatility at each fill and check whether the edge survives across a plausible range of penalty sizes -- if it collapses under a small penalty, the backtest's edge depended on unrealistically clean fills.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# decision_price: price at signal time; vol: that name's daily vol, used
# to scale a plausible latency-driven price move over a short window
def simulate_with_slippage(decision_price, vol, side, latency_bps_scale=0.15):
    # side: +1 buy, -1 sell. Adverse selection means the price tends to
    # move AGAINST you during latency -- model a penalty with mean > 0,
    # not zero-mean noise (zero-mean would net out across many trades).
    penalty_bps = np.abs(
        rng.normal(latency_bps_scale * vol * 1e4, vol * 1e4 * 0.05)
    )
    return decision_price * (1 + side * penalty_bps / 1e4)

# re-run the whole backtest at several penalty scales and compare Sharpe:
for scale in [0.0, 0.15, 0.30, 0.60]:
    # fills = simulate_with_slippage(decision_prices, vols, sides, scale)
    # pnl = compute_pnl(fills, ...)
    # sharpe = pnl.mean() / pnl.std() * np.sqrt(252)
    pass  # wire into the actual vectorized P&L computation
# if Sharpe at scale=0.6 is still comfortably positive, the edge is
# robust to latency; if it's gone by scale=0.15, it was too optimistic`,
    trap: `Modeling latency slippage as zero-mean noise -- a random price bump in either direction. Real latency-driven adverse selection is NOT zero-mean: faster participants systematically react to information before your order arrives, biasing fills against you on average. A zero-mean penalty washes out in aggregate P&L and understates the true cost.`,
    followUp: `How would you distinguish latency-driven slippage from ordinary bid-ask spread cost in a post-trade analysis, since both show up as "my fill was worse than the decision price"? (Compare arrival price to the first-tradeable price on the far side of the spread versus the actual fill; spread-crossing cost exists even with zero latency, while extra degradation correlated with short-horizon momentum right after your decision timestamp points to latency specifically.)`,
  },
  {
    id: "qr-backtest-20260817-warmup-period-leakage",
    module: "backtest",
    title: "Warm-up period leakage: starting P&L before the lookback window is full",
    difficulty: "core",
    question: `Your signal needs a 60-day rolling window to compute (e.g. a 60-day momentum feature). You load 5 years of price history, compute the rolling feature over the whole series, and start your backtest's P&L accounting on day 1 of the loaded data. What's wrong with that, and what actually needs to happen?`,
    thinking: `The first 59 rows of any 60-day rolling computation are built on a PARTIAL window -- pandas' rolling defaults to producing NaN for those unless you've set a smaller min_periods, in which case it silently computes an average over however many days happen to be available, which is a materially different and noisier quantity than the intended 60-day feature. If your backtest's P&L timer starts on day 1 of the loaded data instead of the first day the full 60-day window is actually available, you're either trading on NaN signals (which a careless implementation might coerce to zero or forward-fill from nothing, both wrong) or trading on partial-window signals that don't match what production would ever compute, distorting early performance in a way that's not representative. The fix is to load extra history purely as a warm-up buffer -- at least one window-length extra before your true backtest start date -- compute the rolling feature over the whole thing, then slice OFF the warm-up period before P&L accounting begins, so every single P&L day used the fully-formed feature.`,
    answer: `The first 59 days of a 60-day rolling window are partial or NaN, so if P&L accounting starts on day 1 of loaded data you're trading on incomplete signals that production never actually computes. Load extra history as a pure warm-up buffer -- at least one window-length before your intended start date -- compute the rolling feature across all of it, then slice the warm-up period OFF before P&L accounting begins, so every backtested day uses a fully-formed signal.`,
    python: `import pandas as pd
import numpy as np

WINDOW = 60
backtest_start = pd.Timestamp("2024-01-01")

# load extra history: window trading days before the real start, as buffer
warmup_start = backtest_start - pd.tseries.offsets.BDay(WINDOW + 10)  # padding
dates = pd.bdate_range(warmup_start, "2024-12-31")
rng = np.random.default_rng(0)
prices = pd.Series(100 * (1 + rng.normal(0, 0.01, len(dates))).cumprod(), index=dates)

returns = prices.pct_change()
momentum = returns.rolling(WINDOW).mean()

# slice OFF the warm-up buffer -- P&L accounting only ever sees a
# fully-formed 60-day window, never a NaN or partial one
momentum_live = momentum.loc[momentum.index >= backtest_start]
assert momentum_live.isna().sum() == 0`,
    trap: `Silencing the NaNs with min_periods=1 to "make the backtest start earlier." That doesn't fix anything -- it just replaces an honest NaN with a dishonest partial-window average that production would never trade on, hiding the problem instead of solving it.`,
  },
  {
    id: "qr-backtest-20260818-weight-drift-between-rebalances",
    module: "backtest",
    title: "Weight drift between rebalances: your Monday target isn't Friday's actual weight",
    difficulty: "hard",
    question: `Your strategy rebalances to target weights every Monday, but you compute daily P&L all week using those Monday target weights held constant. Prices move every day. What's wrong with that P&L calculation, and how do you fix it?`,
    thinking: `Holding a dollar position, not a weight, constant is what actually happens when you don't trade -- if you put 10% of NAV into a name on Monday and its price rises 5% while everything else is flat, by Friday that position is worth more than 10% of the now-larger book, purely from price drift, with zero rebalancing trades. Using the ORIGINAL Monday weight for Tuesday through Friday's P&L calculation implicitly assumes you're re-buying back to that exact weight every single day for free, which is a phantom daily rebalance that never happened and never paid any transaction costs. This overstates realized P&L whenever a name that's been running well would organically have grown to a bigger weight than the code assumes it kept, and understates P&L for names that ran against you and organically shrank. The fix is computing each day's ACTUAL drifted weight -- starting from Monday's target, letting each position's dollar value evolve with its own daily return, then renormalizing by total book value -- and using that drifted weight, not the static target, to weight each day's return contribution, only resetting to the true target at the next real rebalance date.`,
    answer: `Using the static Monday target weight for every day that week silently assumes a free, frictionless rebalance happens every single day, which never occurred and paid no costs -- real weights drift with price moves between rebalance dates. Fix it by propagating each position's dollar value forward with its own daily return starting from the last rebalance, renormalizing by total book value to get that day's actual drifted weight, and using THAT weight to compute each day's P&L contribution, resetting only at the next true rebalance.`,
    python: `import pandas as pd

dates = pd.date_range("2026-08-17", periods=5, freq="D")  # Mon..Fri
tickers = ["A", "B", "C"]
target_weight = pd.Series([0.10, -0.05, 0.20], index=tickers)  # set at Monday's rebalance

daily_ret = pd.DataFrame(
    {"A": [0.02, 0.01, -0.01, 0.03, 0.00],
     "B": [-0.01, 0.00, 0.02, -0.02, 0.01],
     "C": [0.00, 0.01, 0.01, 0.00, -0.01]},
    index=dates,
)

# wrong: static Monday weight applied every day -- a phantom free daily rebalance
pnl_static = daily_ret.mul(target_weight, axis=1).sum(axis=1)

# correct: let each position's dollar exposure drift with its own return,
# renormalize by book NAV each day, only reset at the next real rebalance
weight = target_weight.copy()
nav = 1.0
pnl_drifted = []
for day in dates:
    day_ret = daily_ret.loc[day]
    day_pnl = (weight * day_ret).sum()
    pnl_drifted.append(day_pnl)
    dollar = weight * (1 + day_ret)     # drift each position's dollar exposure
    nav *= (1 + day_pnl)
    weight = dollar / nav               # renormalize to get tomorrow's actual weight

pnl_drifted = pd.Series(pnl_drifted, index=dates)
print((pnl_static - pnl_drifted).abs())   # nonzero after day 1: static P&L is wrong`,
    trap: `Believing this only matters for weekly rebalancers. Any strategy that computes P&L using a target weight instead of the ACTUAL held weight has this bug, including daily rebalancers, if the code path that computes weights and the code path that computes P&L aren't reading the same time-indexed weight series.`,
    followUp: `How would costs enter this picture at the actual rebalance day? (Compute the trade as new target weight minus the ACTUAL drifted weight from the prior day, not new target minus old target -- the real trade needed is smaller or larger than the naive target-to-target diff by however much weight had already drifted.)`,
  },
  {
    id: "qr-backtest-20260819-slippage-bps-vs-spread",
    module: "backtest",
    title: "Flat bps slippage vs spread-derived slippage: where a constant assumption misprices small caps",
    difficulty: "core",
    question: `Your backtest charges a flat 5 bps of slippage on every trade, regardless of ticker. It looks fine in aggregate P&L for a large-cap-heavy book, but a colleague suspects it's badly wrong for the small-cap sleeve specifically. What's the mechanism, and how do you fix it?`,
    thinking: `A flat bps assumption implicitly claims every name's round-trip transaction cost is the same fraction of price, conflating two things that vary enormously across names: the quoted bid-ask spread (a direct, observable floor on cost for any trade that crosses it) and market impact (how much your own order pushes the price, scaling with trade size relative to the name's typical volume). Large, liquid names often have spreads of just 1-2 bps -- a flat 5 bps assumption OVERSTATES their true cost, making a strategy that trades liquid names look artificially worse than it would live. Small caps can easily have spreads of 20-50+ bps -- a flat 5 bps assumption dramatically UNDERSTATES their true cost, making a strategy leaning on illiquid small-cap names look artificially BETTER than reality, exactly the direction that inflates a backtest's apparent edge. Fix: pull each name's own observed quoted spread from the data and charge roughly half-spread to cross it, layering a size-dependent impact term on top for larger orders, instead of one constant applied uniformly across a universe whose liquidity spans two or three orders of magnitude.`,
    answer: `A flat bps charge overstates costs for liquid large caps (real spreads often 1-2 bps) and understates them for illiquid small caps (real spreads can be 20-50+ bps) -- and understating cost on exactly the sleeve most likely to carry a big chunk of a value or size-tilted strategy's apparent edge inflates backtested performance precisely where it's least trustworthy. Fix: cost each trade off that name's own observed quoted spread (charging roughly half-spread to cross it) plus a size-dependent impact term, instead of one constant rate applied uniformly across names with wildly different liquidity.`,
    python: `import pandas as pd

# per-name daily data: quoted spread in bps, trade notional, and ADV (avg daily volume $)
trades = pd.DataFrame({
    "ticker": ["MEGA", "MEGA", "MICRO", "MICRO"],
    "spread_bps": [1.5, 1.5, 35.0, 35.0],       # observed quoted spread, per name
    "trade_notional": [500_000, 500_000, 500_000, 500_000],
    "adv_notional": [2_000_000_000, 2_000_000_000, 8_000_000, 8_000_000],
})

FLAT_BPS = 5.0
trades["cost_flat"] = trades["trade_notional"] * FLAT_BPS / 1e4

# spread-derived: half the quoted spread to cross it, one-way
trades["cost_spread"] = trades["trade_notional"] * (trades["spread_bps"] / 2) / 1e4

# the flat assumption is wrong in OPPOSITE directions for the two names:
# MEGA: flat overcharges (real cost far below 5bps)
# MICRO: flat drastically undercharges (real cost is ~17.5bps, not 5bps)
gap = trades["cost_flat"] - trades["cost_spread"]

# trading 6% of MICRO's ADV in one trade also implies real market impact on top
participation = trades["trade_notional"] / trades["adv_notional"]`,
    trap: `Calibrating the flat bps rate to match the strategy's OVERALL average cost across the whole backtest history and calling it done. That average is dominated by whichever names trade most often, so it can look well-calibrated in aggregate while being badly wrong for exactly the concentrated small-cap trades that drive the strategy's marginal edge -- the error hides in the composition, not the headline number.`,
    followUp: `You add per-name spread-derived costs and the small-cap sleeve's Sharpe drops from 2.1 to 1.3. Is that necessarily the "more correct" number, or could the spread data itself be biased? (Worth checking before trusting it at face value -- quoted spreads can be stale or unrepresentative for thinly-traded names, e.g. a wide quote sitting untouched for hours isn't necessarily what a small order would actually pay to cross; validate against realized fill data or a TCA vendor's estimate rather than assuming the quoted spread alone is ground truth.)`,
  },
  {
    id: "qr-backtest-20260820-split-during-holding-period",
    module: "backtest",
    title: "A stock splits while your backtest holds a position",
    difficulty: "core",
    question: `Your backtest tracks weight-space returns (target weight times daily return, as in the standard vectorized P&L), using unadjusted-looking daily returns that are actually already computed from split-adjusted prices upstream -- so the return series itself is clean, per the earlier back-adjustment cards. A junior researcher asks: does anything special need to happen in the P&L engine itself on a split's ex-date, given the return series is already adjusted? What is the one thing that is easy to get wrong even with clean returns?`,
    thinking: `Separate the return-cleanliness question, already solved upstream via back-adjustment, from a completely different question this scenario is actually testing: what happens to any state the backtest carries in SHARE or DOLLAR terms rather than in weight or percentage terms, across a split. If the P&L engine is pure weight-space -- weight times return, rebalancing to target weights each period -- the split is genuinely invisible and nothing needs to change, since weights are already scale-free. But the moment ANY part of the pipeline tracks share counts directly -- a discrete-lot position sizer, a minimum-round-lot constraint, a per-share commission or borrow-fee model -- the split silently breaks that state unless it is explicitly rescaled by the same split ratio on the ex-date. A position of 100 shares pre-split becomes 400 shares post-split at one-quarter the per-share price for a 4-for-1 split, same dollar value -- but a share-count-based rule that never learned about the split now measures a totally different economic exposure than it did the day before, even though the weight-space P&L shows nothing wrong at all.`,
    answer: `If the P&L engine is pure weight-space (weight times return, rebalanced to target weights), the split is invisible and correctly needs no special handling -- weights are scale-free and the split-adjusted return series already absorbs the event. The one thing that DOES break silently is any state tracked in raw SHARE COUNTS rather than weights: a discrete-lot position sizer, a per-share commission model, or a minimum-round-lot constraint must have its share count multiplied by the split ratio on the ex-date, or it silently measures a completely different dollar exposure than it did the day before, even though nothing in the weight-space P&L would show anything wrong.`,
    python: `import pandas as pd

# weight-space P&L: the split is genuinely invisible here, nothing to do
# pnl = (weights.shift(1) * split_adjusted_rets).sum(axis=1)   # already correct

# but a share-count-based position sizer needs explicit split handling:
shares_held = pd.Series({"AAPL": 100})   # pre-split share count
split_ratio = pd.Series({"AAPL": 4.0})   # 4-for-1 split, ex-date today
split_date = pd.Series({"AAPL": pd.Timestamp("2026-08-20")})

def apply_split_to_shares(shares_held, split_ratio, ex_date, today):
    # on and after the ex-date, share count must scale UP by the ratio
    # to represent the SAME dollar position -- miss this and a round-lot
    # or per-share-commission rule silently measures the wrong exposure
    if today >= ex_date:
        return shares_held * split_ratio
    return shares_held

shares_today = apply_split_to_shares(
    shares_held, split_ratio, split_date, pd.Timestamp("2026-08-20")
)
print(shares_today)   # {"AAPL": 400.0} -- same dollar value, 4x the shares

# a minimum-round-lot constraint (e.g. multiples of 100 shares) must also
# be re-evaluated in POST-split share terms after the ex-date, since a
# stale pre-split lot size no longer maps to the same dollar increment`,
    trap: `Assuming that because the return series is already split-adjusted, nothing else in the backtest can possibly reference raw share counts, so no further check is needed. Weight-space P&L and share-count-based execution logic (lot sizing, per-share fees, borrow quantities for shorts) are separate parts of most real backtest engines -- it is entirely possible for the returns to be clean while a share-count-based module silently breaks on the exact same event.`,
    followUp: `Your short-side borrow cost model charges a per-share borrow fee (dollars per share per day) rather than a percentage-of-notional fee. What does an unhandled split do to that specific cost line, and in which direction? (A 4-for-1 split quadruples the share count at one-quarter the per-share price for the same dollar short exposure; a per-share borrow fee that doesn't rescale with the split now charges roughly 4x the true dollar borrow cost for an unchanged economic position, since the fee model is implicitly measuring the wrong unit.)`,
  },
  {
    id: "qr-backtest-20260821-shares-outstanding-pit",
    module: "backtest",
    title: "Point-in-time shares outstanding for cap-weighted backtests",
    difficulty: "core",
    question: `You build a cap-weighted universe by multiplying each day's price by a shares-outstanding figure pulled from a "current" reference table, refreshed nightly with the LATEST known share count for every ticker. A stock did a large secondary offering in March, roughly doubling its share count. What does that do to your backtest's weights for January and February of the same year, and how do you fix the data?`,
    thinking: `Recognize this as the exact same disease as the fundamentals restatement card, just applied to a different field -- shares outstanding is a state variable that changes on discrete corporate events (secondaries, buybacks, conversions), and a "current" reference table has, by construction, already applied every such event retroactively to its single stored value, with no memory of what the share count used to be. So multiplying January's price, correctly historical, by the current share count, already post-secondary, computes a market cap that never existed -- a phantom doubling of size for two months the company didn't actually have that many shares. For a cap-weighted universe or a cap-weighted demeaning step, this directly corrupts portfolio construction: the stock gets weighted as if it were twice as large in January as it actually was, pulling capital toward it purely from a data artifact, and any cap-weighted benchmark comparison for that period is contaminated too. The fix is the same PIT machinery used everywhere else in this module: shares outstanding needs its own vintage table, effective from each corporate action's actual date, and market cap must be built by joining each date's price against the share count that was actually true on that date via an as-of merge, not against a single frozen current value.`,
    answer: `Multiplying a historically-correct price by a current share count that already reflects March's secondary offering computes a market cap for January and February that never existed -- the stock is weighted as if it had roughly twice as many shares outstanding two months before it actually did, which pulls cap-weighted portfolio construction and any cap-weighted comparison toward a phantom size for that period. This is the same disease as unversioned fundamentals: shares outstanding is a state variable with a real effective date, and a single current snapshot has already overwritten the true history. Fix it the same way as any other point-in-time field -- maintain a vintage table of share counts keyed by effective date, and merge_asof each day's price against the share count that was genuinely true on that date, never against today's value.`,
    python: `import pandas as pd

# WRONG: a single "current" shares-outstanding value, already post-secondary
current_shares = {"ACME": 200_000_000}

px = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-15", "2026-02-15", "2026-04-15"]),
    "ticker": ["ACME"] * 3,
    "close": [40.0, 42.0, 22.0],   # price roughly halved post-dilution -- expected
})
px["mkt_cap_wrong"] = px["close"] * current_shares["ACME"]
# January's cap looks nearly identical to April's despite the company being
# roughly HALF the market cap before the secondary -- a phantom size doubling

# RIGHT: a vintage table of share counts, keyed by the date each count
# became effective, joined as-of each price date
shares_vintages = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "effective_date": pd.to_datetime(["2025-01-01", "2026-03-10"]),
    "shares_out": [100_000_000, 200_000_000],   # doubled at the secondary's effective date
}).sort_values("effective_date")

px = px.sort_values("date")
px = pd.merge_asof(px, shares_vintages, left_on="date", right_on="effective_date",
                    by="ticker", direction="backward")
px["mkt_cap_correct"] = px["close"] * px["shares_out"]
print(px[["date", "close", "shares_out", "mkt_cap_correct"]])
# January and February correctly show ~half the market cap of a naive
# current-shares calculation -- matching what the company's true size was then`,
    trap: `Assuming this only matters for genuinely large events like secondaries or buybacks and skipping vintage tracking for "small, gradual" share count drift from routine employee equity issuance. Even modest annual dilution compounds over a multi-year backtest, and a strategy that trades on cap-weighted signals or benchmarks is silently drifting away from the true historical weighting the entire time, not just around the one obvious large event.`,
    followUp: `Your vendor's shares-outstanding vintage table only has quarterly snapshots, not the exact effective date of each corporate action. How would you bound the error this introduces, and does it bias market-cap-based signals in a predictable direction? (The error is bounded by roughly one quarter of staleness in either direction around each corporate action, and it doesn't bias in one universal direction -- a quarterly-snapshot lag understates market cap for names that grew shares between snapshots and overstates it for names that shrank shares via buybacks, so the honest fix is treating market-cap-based rankings as noisier right around any known corporate-action date rather than assuming the bias nets out.)`,
  },
  {
    id: "qr-backtest-20260822-signal-vs-execution-timestamp",
    module: "backtest",
    title: "Signal timestamp vs execution timestamp: the classic same-bar lookahead",
    difficulty: "warmup",
    question: `Your vectorized backtest computes today's momentum signal from today's close, and computes today's return as today's close over yesterday's close, then multiplies signal times return to get today's P&L. What's wrong with that pairing, and what's the one-line fix?`,
    thinking: `Ask what information was actually available at the moment a trade could have been placed. A signal built from today's close is only knowable AFTER today's close -- but today's return, today's close divided by yesterday's close, has already fully happened by then. Multiplying them together scores the signal against a return it could not possibly have captured, because capturing that return would have required trading before today's close, and the signal did not exist yet at that point. This is the single most common vectorized-backtest bug precisely because it never crashes: the code runs, produces a plausible-looking, often suspiciously good, number, and the bug is a purely semantic one-row index misalignment rather than an error. It inflates performance, since the signal appears to predict the very return it was computed from, and stays invisible until live trading fails to reproduce the backtest. The fix is a one-line shift: the signal driving today's position must be lagged by at least one bar relative to the return it is paired with.`,
    answer: `The signal uses today's close, but today's return covers the same close-to-close interval -- so the backtest scores a signal against the return it was itself computed from, information the trader would not have had until after that return already happened. Fix: lag the signal by one bar before multiplying, signal.shift(1) times today's return, so today's P&L reflects a position decided using only information known before today's close.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
px = pd.Series(100 * (1 + rng.normal(0, 0.01, 500)).cumprod())
ret = px.pct_change()

# momentum signal built directly from today's close
signal = np.sign(px.pct_change(5))

# WRONG: pairs today's signal with the SAME day's return it was built from
pnl_leaky = signal * ret
sharpe_leaky = pnl_leaky.mean() / pnl_leaky.std() * np.sqrt(252)

# RIGHT: the signal known before today's close trades TODAY's return,
# so it must be lagged by one bar relative to the return series
pnl_honest = signal.shift(1) * ret
sharpe_honest = pnl_honest.mean() / pnl_honest.std() * np.sqrt(252)

print("leaky Sharpe: ", round(sharpe_leaky, 2))
print("honest Sharpe:", round(sharpe_honest, 2))
# the leaky version is inflated -- it is partly just rediscovering
# the return it was computed from, not predicting anything`,
    trap: `Not seeing an error or crash, because the code runs and produces plausible, if suspiciously strong, backtest metrics. This bug never announces itself -- it has to be caught by explicitly checking the calendar alignment between the signal's information date and the return series' ending date, not by watching for an exception.`,
  },
  {
    id: "qr-backtest-20260823-pairs-trade-leg-risk",
    module: "backtest",
    title: "Pairs-trade backtests assume simultaneous fills -- leg risk when one side doesn't",
    difficulty: "hard",
    question: `A vectorized pairs-trading backtest opens both legs of a spread trade at the same timestamp and the same modeled price every time. In live trading, the two legs are separate orders hitting separate order books with separate latency and liquidity. What risk does the backtest completely miss by assuming simultaneous fills, and how would you stress-test for it?`,
    thinking: `A market-neutral spread trade is only actually market-neutral for the (possibly brief) window when both legs are live positions of the intended size -- the strategy's entire risk thesis depends on that simultaneity holding. In reality one leg can fill instantly while the other queues, gets partially filled, or fails to fill at all if liquidity is thin or the market moves before the second order reaches the book, leaving a naked, fully directional position in the meantime, exactly during the interval the trade was designed to hedge away. A backtest that always assumes both legs execute together at the same modeled price structurally cannot see this failure mode at all -- it's not a bug in the P&L formula, it's a missing state the simulation never models. To stress-test it, inject a fill-delay or fill-failure distribution on one leg (say, drawn from historical latency or reject-rate data for that venue) and measure the resulting tail of one-sided directional exposure and the degraded Sharpe under partial fills, comparing that to the idealized always-both-legs-fill baseline to see how much of the backtest's edge depends on an assumption that isn't guaranteed to hold live.`,
    answer: `The backtest misses leg risk: the possibility that one leg fills and the other doesn't (or fills late, at a worse price), leaving a fully directional, unhedged position exactly during the window the spread trade was meant to be market-neutral. A simultaneous-fill assumption can't surface this because it's not a P&L calculation error, it's a state the simulation never models at all. Stress-test by injecting a fill-delay or fill-failure distribution on one leg and measuring the resulting one-sided exposure and degraded Sharpe versus the idealized both-legs-fill baseline.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_trades = 5000
spread_move = rng.normal(0, 0.5, n_trades)   # expected spread P&L per trade if both legs fill
leg_notional = 100.0

# idealized backtest: both legs always fill together, fully hedged
pnl_idealized = spread_move * leg_notional

# stress test: leg B fails to fill with probability p, or fills late after
# the market has already moved, determined by an independent latency draw
fill_fail_prob = 0.04
leg_b_missing = rng.random(n_trades) < fill_fail_prob
directional_move = rng.normal(0, 1.2, n_trades)   # naked directional risk when unhedged

pnl_realistic = np.where(
    leg_b_missing,
    directional_move * leg_notional,   # leg A alone, fully exposed to market direction
    pnl_idealized,
)

print("idealized Sharpe-like ratio:", round(pnl_idealized.mean() / pnl_idealized.std(), 3))
print("realistic Sharpe-like ratio:", round(pnl_realistic.mean() / pnl_realistic.std(), 3))
print("worst single-trade loss, idealized:", round(pnl_idealized.min(), 2))
print("worst single-trade loss, realistic:", round(pnl_realistic.min(), 2))
# the realistic version has fatter tails even at a modest 4% failure rate --
# leg risk shows up as tail risk the idealized backtest never generates`,
    trap: `Believing that a low historical fill-failure rate makes leg risk immaterial. Fill failures cluster exactly when they're most costly -- during fast markets or liquidity gaps, which is also when the naked directional exposure from a failed leg is largest -- so a stress test using an average, unconditional failure rate understates the tail risk compared to one that lets failure probability rise during volatile regimes.`,
  },
  {
    id: "qr-backtest-20260824-cherry-picked-start-date",
    module: "backtest",
    title: "Cherry-picking a backtest's start date",
    difficulty: "warmup",
    question: `Two teammates backtest the same signal on the same universe. One reports results starting in 2015 with a Sharpe of 1.6; the other found the same signal looked poor from 2008 to 2014 and excluded those years, saying "the market regime was different back then." What's wrong with that reasoning, and what should the writeup actually show?`,
    thinking: `Notice that the start date wasn't chosen before looking at performance -- it was chosen because the performance split was already known, which makes the whole exercise circular: of course the surviving sample looks good, because it was picked specifically for looking good. This is survivorship bias applied to TIME instead of to stocks, and it's structurally the same failure as running many uncorrected backtests and reporting only the best one -- an ex-post-chosen date range is just another way to implicitly run multiple trials and keep the flattering one. "The regime changed" can be a legitimate reason to treat two periods differently, but only if the mechanism is named and argued BEFORE looking at the performance split -- a specific structural event, rule change, or shift in the strategy's own economic rationale -- not discovered by scanning history for the best-looking cutoff after the fact. The honest presentation reports the full available history's performance and a transparent period-by-period breakdown, the bad stretch included, rather than quietly truncating it.`,
    answer: `Picking the start date after already seeing performance is the same failure as the multiple-testing problem, just applied to time instead of to strategy variants -- the retained sample will look good by construction, regardless of whether the strategy has any real edge. "The regime changed" only justifies truncating history if the mechanism is identified and argued independently, before looking at the performance split, not discovered by searching for the best-looking cutoff afterward. The writeup should show full-history performance plus a transparent sub-period breakdown, including the weak years, rather than silently excluding them.`,
    trap: `Accepting "the market regime was different" as sufficient justification on its own, without asking whether that claim was made before or after the performance split was already visible -- the same words can describe either a legitimate structural argument or a purely post-hoc rationalization, and only the timing of when the claim was made tells you which.`,
    followUp: `The 2008-2014 stretch does have a real, independently verifiable structural difference -- the strategy's borrow costs were far higher pre-2015 due to a securities-lending market change. Does that change your answer, and what would you need to see to be convinced it's not just a convenient story?`,
  },
  {
    id: "qr-backtest-20260825-shift-sign-flip",
    module: "backtest",
    title: "The sign of shift(): a one-character lookahead bug",
    difficulty: "warmup",
    question: `A teammate's backtest computes signal.shift(-1) * returns instead of signal.shift(1) * returns, and it runs without any error -- no NaN explosion, no crash, just a suspiciously good Sharpe. What did the sign flip actually do, and why doesn't a typo this small announce itself the way you'd expect a bug to?`,
    thinking: `Work out what shift(1) and shift(-1) each mean in plain English before touching the sign. shift(1) moves each value forward one row -- today's cell now holds YESTERDAY's value, which is exactly "the signal I already knew about, applied to today's return" -- correct, causal. shift(-1) moves each value backward one row -- today's cell now holds TOMORROW's value, so signal.shift(-1) * returns is quietly computing "trade today using information that won't exist until tomorrow," a textbook lookahead, just spelled with the sign flipped on one call. The reason this doesn't announce itself: both versions are perfectly valid, shape-preserving, NaN-only-at-the-edges operations -- pandas has no way to know which temporal direction you meant, so nothing errors, nothing warns, and the backtest just quietly runs a strategy that can see the future, which shows up only as performance suspiciously better than the signal's true predictive power should allow.`,
    answer: `shift(1) moves values forward so today's row holds yesterday's value -- correct and causal, using only information already known. shift(-1) moves values backward so today's row holds tomorrow's value, so multiplying returns by signal.shift(-1) computes a return using a signal that will only exist the next day -- a lookahead. Neither call raises an error because both are valid, shape-preserving pandas operations with no way for the library to know which time direction was intended; the only symptom is a backtest whose Sharpe looks implausibly good, since the strategy is secretly trading tomorrow's information today.`,
    python: `import pandas as pd

signal = pd.Series([1, -1, 1, 1, -1], name="signal")
returns = pd.Series([0.01, -0.02, 0.03, -0.01, 0.02], name="ret")

# RIGHT: shift(1) -- today's row holds YESTERDAY's signal. Causal.
pnl_right = signal.shift(1) * returns

# WRONG: shift(-1) -- today's row holds TOMORROW's signal. Lookahead,
# and it runs without a single error or warning.
pnl_wrong = signal.shift(-1) * returns

print("causal Sharpe-like stat:   ", round(pnl_right.mean() / pnl_right.std(), 3))
print("lookahead Sharpe-like stat:", round(pnl_wrong.mean() / pnl_wrong.std(), 3))
# the lookahead version usually looks BETTER -- it's cheating, not skilled`,
    trap: `Trusting that a bug this small would surface as an error, a crash, or an obviously wrong number. A one-character sign flip on shift() produces a fully valid, correctly-shaped Series every time -- the only symptom is a backtest that performs implausibly well, which is easy to celebrate instead of investigate.`,
  },
  {
    id: "qr-backtest-20260826-active-return-active-risk",
    module: "backtest",
    title: "Benchmark-relative backtest: active return and active risk instead of absolute P&L",
    difficulty: "warmup",
    question: `Your long-only strategy backtest reports an absolute Sharpe of 0.9. Your mandate is actually to beat a sector benchmark, and the benchmark itself had a Sharpe of 1.1 over the same period purely from broad market moves. How should the backtest actually be evaluated, and what changes in how you compute it?`,
    thinking: `An absolute Sharpe on a long-only portfolio mixes two very different sources of return: the beta exposure to the benchmark you'd get for free just by holding the index, and whatever the strategy adds on top of that. Reporting absolute Sharpe against a mandate to beat a benchmark answers the wrong question -- a strategy can post a fine absolute Sharpe while being pure benchmark exposure with zero genuine skill. The right computation is active return (portfolio return minus benchmark return, period by period) and active risk, or tracking error (the standard deviation of that active return series); the ratio of the two gives an information ratio instead of a Sharpe ratio, isolating exactly what the strategy contributed beyond what free beta exposure to the benchmark would have delivered.`,
    answer: `Absolute Sharpe answers "was this portfolio's total return good relative to its own volatility," but the mandate is to beat a benchmark, so the right metric is the information ratio: compute active return as portfolio return minus benchmark return each period, then divide the active return's mean by its standard deviation (tracking error). This isolates the value added beyond what simply holding the benchmark would have given for free -- a portfolio can have a solid absolute Sharpe while contributing zero genuine skill if it's just riding benchmark beta, and evaluating it against the wrong yardstick would call that a success.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 500
bench_ret = pd.Series(rng.normal(0.0005, 0.01, n))
# strategy return = mostly benchmark beta plus a small genuine alpha
strat_ret = 0.9 * bench_ret + pd.Series(rng.normal(0.0001, 0.004, n))

abs_sharpe = strat_ret.mean() / strat_ret.std() * np.sqrt(252)
bench_sharpe = bench_ret.mean() / bench_ret.std() * np.sqrt(252)

active_ret = strat_ret - bench_ret
information_ratio = active_ret.mean() / active_ret.std() * np.sqrt(252)

print(f"strategy absolute Sharpe: {abs_sharpe:.2f}")
print(f"benchmark Sharpe:         {bench_sharpe:.2f}")
print(f"information ratio:        {information_ratio:.2f}")
# absolute Sharpe can look fine while the information ratio reveals
# there's little genuine skill beyond riding the benchmark's beta`,
    trap: `Reporting absolute Sharpe as the headline number for a benchmark-relative mandate because it's the more familiar metric -- a portfolio that's 90% correlated with its benchmark can post a respectable absolute Sharpe purely from beta while contributing almost nothing the mandate actually pays for, which the information ratio would immediately expose.`,
  },
  {
    id: "qr-backtest-20260827-round-lot-rounding",
    module: "backtest",
    title: "Rounding target weights to whole shares in a vectorized backtest",
    difficulty: "warmup",
    question: `Your vectorized backtest computes target weights as continuous floats and converts straight to notional dollars, implicitly assuming fractional shares. In live trading you can only send whole-share (or worse, round-lot) orders. How much does this matter, and how do you check?`,
    thinking: `Think about which names in the book are most exposed to this rounding gap. For a $50M book holding a $2000 stock, rounding a target position to the nearest whole share moves the actual weight by at most one share's worth of notional out of a much larger position -- negligible. For the same book holding a $9 stock at a small target weight, the position might target only a few dozen shares, where rounding to the nearest whole share can shift the position size by a percent or more, and the effect compounds across every small, low-priced name in a broad universe. The fix isn't to abandon the vectorized approach, it's to add a rounding step that mirrors what you'd actually send to the venue -- round target notional to whole shares (or the venue's round-lot size) per name, per date -- and measure the tracking error this introduces between the "ideal" continuous-weight backtest and the "realistic" rounded one. If that tracking error is small relative to the strategy's edge, it's safe to ignore going forward; if a meaningful chunk of the book is small-notional low-priced names, it can eat a real fraction of a marginal strategy's edge and needs to be modeled explicitly, not assumed away.`,
    answer: `For high-priced or large-notional positions the rounding gap is negligible -- a fraction of one share's dollar value. For low-priced stocks held at small target weights, rounding to whole shares can shift the actual position size by a percent or more, and this compounds across every small, cheap name in a broad universe. Check by rounding target notional to whole shares (or round lots) in the backtest and comparing tracking error against the unrounded, continuous-weight version -- if it's material relative to the strategy's edge, it needs to be modeled, not assumed away.`,
    python: `import pandas as pd
import numpy as np

prices = pd.Series([185.0, 9.20, 2400.0, 12.50], index=["A", "B", "C", "D"])
book_value = 1_000_000
target_weight = pd.Series([0.30, 0.05, 0.40, 0.05], index=prices.index)

# "ideal" continuous notional and implied fractional shares
target_notional = target_weight * book_value
ideal_shares = target_notional / prices

# realistic: round DOWN to whole shares -- what you can actually send
tradeable_shares = np.floor(ideal_shares)
tradeable_notional = tradeable_shares * prices

rounding_gap_pct = (tradeable_notional - target_notional) / target_notional * 100
print(pd.DataFrame({
    "ideal_shares": ideal_shares.round(2),
    "tradeable_shares": tradeable_shares,
    "rounding_gap_pct": rounding_gap_pct.round(2),
}))
# B (a $9.20 stock at 5% weight) shows a far larger rounding gap than
# C (a $2400 stock at 40% weight), even though B's target weight is smaller`,
    trap: `Only spot-checking rounding error on the book's largest, most liquid positions and concluding it's immaterial. The gap is concentrated exactly where you're least likely to look -- small-notional, low-priced names -- and averaging the rounding error across the whole book dilutes and hides a problem that's real for a specific subset of positions.`,
  },
  {
    id: "qr-backtest-20260828-dividend-reinvestment-timing",
    module: "backtest",
    title: "Ex-date reinvestment fiction: total-return prices vs cash you don't actually have yet",
    difficulty: "hard",
    question: `Your long-short backtest uses total-return-adjusted prices (dividends already baked into the adjustment factor) and runs P&L off day-over-day price changes as usual. A teammate points out this implicitly assumes dividends are reinvested on the ex-date, but real cash dividends aren't received and available to deploy until the pay date, sometimes 3-6 weeks later. Does this matter, and how do you fix it without abandoning total-return-adjusted prices?`,
    thinking: `Total-return adjustment mechanically assumes the dividend is reinvested into the same stock at the ex-date close, which is exactly right for measuring THAT STOCK'S OWN total return path -- that part isn't the issue. The issue is a portfolio-level cash simulation: between ex-date and pay-date the cash literally isn't in your account, isn't earning your portfolio's return, and for a long-short book isn't available to fund new positions or cover short-side financing -- so a backtest that lets that phantom cash immediately fund new trades is quietly crediting you with capital you don't have yet, a bias that's always in the optimistic direction and concentrated in high-dividend-yield names. The fix: keep total-return prices for the signal and return calculations (that part is standard and correct), but for a cash-accurate P&L simulation, track a separate dividend-receivable balance that only converts into deployable cash on the pay date, not the ex-date.`,
    answer: `It matters specifically for cash timing, not for the return series itself -- total-return-adjusted prices correctly measure a stock's own path assuming ex-date reinvestment, but a portfolio-level cash backtest that lets that phantom cash immediately fund new positions is crediting you with capital you don't actually have between ex-date and pay-date, a small but always-optimistic bias concentrated in high-yield names. Keep total-return prices for signal and return calculations, but for cash-accurate P&L, track a separate dividend-receivable balance that only becomes deployable capital on the pay date.`,
    python: `import pandas as pd

# dividend events: ex-date (return already reflects this) vs pay-date (cash arrives)
divs = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "ex_date": pd.to_datetime(["2026-08-10", "2026-08-12"]),
    "pay_date": pd.to_datetime(["2026-09-15", "2026-09-20"]),  # 5-6 weeks later
    "shares_held": [500, 300],
    "div_per_share": [0.25, 0.75],
})
divs["cash_amount"] = divs["shares_held"] * divs["div_per_share"]

def available_cash(sim_date: pd.Timestamp, divs: pd.DataFrame) -> float:
    # only pay-date dividends have actually settled into deployable cash
    settled = divs[divs["pay_date"] <= sim_date]
    return settled["cash_amount"].sum()

def receivable(sim_date: pd.Timestamp, divs: pd.DataFrame) -> float:
    # declared (ex-date passed) but not yet settled -- real, but not spendable
    pending = divs[(divs["ex_date"] <= sim_date) & (divs["pay_date"] > sim_date)]
    return pending["cash_amount"].sum()

check_date = pd.Timestamp("2026-08-25")  # after both ex-dates, before both pay-dates
print("deployable cash:", available_cash(check_date, divs))   # 0.0
print("receivable, not yet deployable:", receivable(check_date, divs))  # 350.0`,
    trap: `Assuming the bias nets out across a diversified long-short book because it hits both sides. It doesn't net out cleanly -- the book's dividend-yield tilt on the long side rarely mirrors the short side exactly, so a factor tilt toward high-yield longs specifically inflates backtest cash availability more than the equivalent effect on the shorts.`,
    followUp: `How does this same ex-date-vs-pay-date gap show up differently for a position where you're SHORT a stock that pays a dividend, where you as the short seller owe the dividend to the share lender rather than receive one?`,
  },
  {
    id: "qr-backtest-20260829-vwap-capacity",
    module: "backtest",
    title: "Assuming you can always fill at the historical VWAP, regardless of your own order size",
    difficulty: "core",
    question: `A backtest sizes every trade to fill at that day's realized VWAP, with no adjustment for order size. At small size this is a reasonable approximation. What goes wrong as the strategy scales up, and what's a simple fix that doesn't require a full market-impact model?`,
    thinking: `Historical VWAP is itself an average that already includes whatever OTHER participants traded that day -- it says nothing about what would have happened to the VWAP if your own order had also been part of that volume. At small size relative to the day's total volume this omission is negligible, but as position size grows, your own hypothetical participation would have been a meaningful fraction of that day's volume, and trading that much would have pushed the realized VWAP away from the number your backtest is using -- the backtest is quietly assuming zero self-impact at any size, which flatters exactly the strategies that need the most capital to matter. A cheap fix short of a full impact model is a participation-rate cap: refuse to fill more than some fraction (commonly 5-10%) of a day's actual historical volume, so the backtest at least surfaces where the strategy's target size becomes physically implausible instead of silently filling it all at a fictitious price.`,
    answer: `Historical VWAP already reflects everyone else's volume that day, not what the VWAP would have been if your own trade had also been part of it -- at small size that's a negligible omission, but as size grows, your own hypothetical participation would have moved the realized price, so the backtest is quietly assuming zero self-impact regardless of size. A simple fix without a full impact model is a participation-rate cap: refuse to fill more than roughly 5-10% of that day's actual volume, which surfaces the capacity limit as constrained fills instead of silently pricing an implausibly large trade at a fictitious VWAP.`,
    python: `import pandas as pd
import numpy as np

daily = pd.DataFrame({
    "date": pd.date_range("2026-08-24", periods=5),
    "vwap": [190.2, 191.5, 189.8, 192.1, 190.9],
    "volume": [55_000_000, 48_000_000, 60_000_000, 52_000_000, 57_000_000],
})
target_shares = pd.Series([2_000_000, 2_000_000, 2_000_000, 2_000_000, 2_000_000])

max_participation = 0.08  # cap at 8% of the day's actual traded volume
max_fillable = daily["volume"] * max_participation

filled_shares = np.minimum(target_shares, max_fillable)
capacity_constrained = filled_shares < target_shares

daily["filled_shares"] = filled_shares
daily["fully_filled"] = ~capacity_constrained
print(daily[["date", "volume", "filled_shares", "fully_filled"]])
# on the lower-volume days, the target size exceeds the participation cap --
# a naive backtest would have filled it all anyway at the historical VWAP`,
    trap: `Applying a participation cap to the TOTAL position but still marking every filled share at the unadjusted historical VWAP. That fixes the sizing but leaves the price assumption just as fictitious -- a real order that size would have moved the price even within the capped participation rate, so the P&L is still optimistic even after the fill quantity is made realistic.`,
    followUp: `The participation-rate cap starts binding on more than half of trading days once the strategy's target size grows past a certain point. What does that actually tell you about the strategy, beyond "it needs a market-impact model"?`,
  },
  {
    id: "qr-backtest-20260830-permutation-test",
    module: "backtest",
    title: "A permutation test for whether the backtest beats random chance",
    difficulty: "core",
    question: `Your signal-return pairing backtest shows a Sharpe of 1.1 over 5 years. Before trusting it, you want a test that doesn't rely on any normality or overlapping-returns assumption -- just a direct answer to "could a signal with zero real predictive power have produced this by chance, given how this exact strategy trades?" How do you build that test, and what exactly do you randomize?`,
    thinking: `The idea is to build an empirical null distribution by breaking the one thing that would make the signal genuinely predictive -- the correct pairing between a day's signal value and the FUTURE return it's supposed to predict -- while preserving everything else about the strategy's mechanics: its universe, its turnover pattern, its cost structure, the actual historical return series it traded against. The cleanest way is to randomly shuffle the mapping between signal dates and forward-return dates (not shuffle within a single series, which would destroy volatility clustering you want to keep in the null) many times, rerun the exact same weight-construction and cost logic on each shuffle, and record the resulting Sharpe each time. If the signal has zero real predictive content, the shuffled Sharpes should center near zero with spread purely from trading noise and cost timing; your empirical p-value is the fraction of shuffles whose Sharpe meets or beats your actual 1.1. This is strictly more honest than an analytic t-test because it needs no distributional assumption for the Sharpe estimator, and it automatically bakes in the REAL cost and turnover structure of your specific strategy into the null, rather than a generic formula's assumptions.`,
    answer: `Randomly shuffle the mapping between signal dates and the forward returns they're paired with -- not returns within a single series, which would destroy real volatility clustering -- while keeping the universe, weight construction, turnover, and cost logic exactly as in the real backtest, rerun many times, and record each shuffle's Sharpe. That builds an empirical null distribution for "what Sharpe does a signal with zero real predictive power produce under this exact strategy's mechanics," and your p-value is the fraction of shuffled Sharpes at or above your actual 1.1 -- a test that needs no normality or overlap assumption and bakes in your real cost structure for free.`,
    python: `import numpy as np
import pandas as pd

# sig, fwd_ret: aligned daily signal and forward-return Series, same index
rng = np.random.default_rng(0)
n_days = 1260
sig = pd.Series(rng.normal(size=n_days))
fwd_ret = 0.02 * sig.shift(1).fillna(0) + rng.normal(scale=0.01, size=n_days)  # real edge

def strategy_sharpe(signal: pd.Series, forward_ret: pd.Series) -> float:
    # same weight construction and cost logic every time -- only the
    # signal-to-return PAIRING changes between the real run and each shuffle
    weight = np.sign(signal).clip(-1, 1)
    turnover = weight.diff().abs().fillna(0)
    cost = turnover * 0.0005
    net = weight.shift(1).fillna(0) * forward_ret - cost
    return net.mean() / net.std() * np.sqrt(252)

real_sharpe = strategy_sharpe(sig, fwd_ret)

n_shuffles = 2000
null_sharpes = np.empty(n_shuffles)
for i in range(n_shuffles):
    # shuffle which FORWARD RETURN each day's signal is paired with -- this
    # severs any real predictive relationship while keeping each series'
    # own internal time-series structure (vol clustering) intact
    shuffled_ret = fwd_ret.sample(frac=1.0, random_state=i).reset_index(drop=True)
    shuffled_ret.index = fwd_ret.index
    null_sharpes[i] = strategy_sharpe(sig, shuffled_ret)

p_value = (null_sharpes >= real_sharpe).mean()
print(round(real_sharpe, 3), round(p_value, 4))`,
    trap: `Shuffling the SIGNAL series' own values across time (or the RETURN series' own values across time) instead of shuffling the pairing between them. That destroys each series' own autocorrelation and volatility clustering, producing an artificially clean, low-variance null distribution that makes even a mediocre real Sharpe look far more significant than it actually is.`,
    followUp: `The permutation test comes back with p-value 0.31 -- not significant -- even though the naive analytic Sharpe standard-error formula from earlier in this module said the strategy easily clears a t-stat of 2. Which result do you trust more, and what does the disagreement usually indicate? (Trust the permutation test -- the disagreement usually means the strategy's realized returns violate the analytic formula's assumptions, commonly through autocorrelation or fat tails the closed-form SE doesn't account for.)`,
  },
  {
    id: "qr-backtest-20260831-spread-cost-double-count",
    module: "backtest",
    title: "Double-counting the bid-ask spread: paying it as a cost AND in the execution price",
    difficulty: "hard",
    question: `Your vectorized backtest reconstructs execution prices as ask-when-buying and bid-when-selling, marks daily P&L off those prices, then separately subtracts a per-trade cost model that includes half the bid-ask spread. A teammate says this is double-counting the spread. Are they right?`,
    thinking: `It depends on where the spread already lives. Marking P&L at a neutral mid or close price and then subtracting a spread-based cost line as a separate item is the normal, correct layering -- the mark is honest and the cost model captures the slippage away from it. The bug is specifically when the return series itself already uses spread-crossing execution prices (buys at the ask, sells at the bid), because that price series has already paid half the spread on every trade, baked into the P&L. Subtracting a further half-spread cost line on top of that pays the same spread twice. The fix is to pick exactly one place the cost lives -- mid-price returns plus one explicit cost line, or spread-inclusive execution prices with no additional line -- and audit that the cost model and the price series aren't drawing from the same spread number.`,
    answer: `Yes, in the scenario described -- marking P&L at mid/close and separately subtracting a spread cost is normal layering, but here the execution prices already cross the spread (ask on buys, bid on sells) and a second spread cost is charged on top of that. The fix is to pick exactly one place the spread cost lives: mid-price returns plus one explicit cost line, or spread-inclusive execution prices with no additional line, never both drawing from the same spread number.`,
    python: `import pandas as pd
import numpy as np

mid = pd.Series([100.0, 100.5, 101.0, 100.2])
spread = pd.Series([0.02, 0.02, 0.02, 0.02])   # 2 cents wide, constant for simplicity
signal = pd.Series([1, 1, -1, 0])              # long, long, short, flat -- today's target
position = signal.shift().fillna(0)            # yesterday's target is today's held position
trades = signal.diff().fillna(signal.iloc[0]).ne(0)

# WRONG: execution prices already cross the spread (ask on buys, bid on
# sells), so the resulting P&L already paid the spread once...
exec_price = mid + np.where(position >= 0, spread / 2, -spread / 2)
pnl_from_exec_prices = position * exec_price.diff().fillna(0)
extra_spread_cost = trades.astype(float) * (spread / 2)   # ...then charged AGAIN
double_counted = pnl_from_exec_prices - extra_spread_cost

# RIGHT: pick one place the spread lives. Mark at mid, cost the spread once.
pnl_mid = position * mid.diff().fillna(0)
cost_once = trades.astype(float) * (spread / 2)
single_counted = pnl_mid - cost_once

print("double-counted total:", double_counted.sum())
print("single-counted total:", single_counted.sum())
# single_counted is the honest number -- double_counted pays the spread twice`,
    trap: `Reconstructing "realistic" spread-crossing execution prices to make the backtest feel more honest, then layering a standard half-spread transaction-cost charge on top out of habit. Paying the spread twice quietly halves apparent capacity and can kill a marginal strategy that was actually fine.`,
    followUp: `How would you unit test a backtest for this specific bug without re-deriving the whole P&L by hand? (Assert that the total cost line, expressed in basis points of notional traded, is roughly consistent with half the realized spread on its own -- if the effective realized spread implied by the P&L series is close to double that, the spread is baked into both the prices and the cost line.)`,
  },
  {
    id: "qr-backtest-20260901-financing-cost-levered-book",
    module: "backtest",
    title: "Modeling financing cost (repo/margin interest) on a levered long-short backtest",
    difficulty: "core",
    question: `Your long-short backtest runs at 150% gross exposure funded with leverage, and it reports Sharpe 2.5 counting only trading costs. What's missing, and how would you add it?`,
    thinking: `Trading costs (spread, commissions, impact) are the cost of getting IN and OUT of a position, but a levered book also pays to simply HOLD a position over time -- financing cost. Going long more than 100% of capital means borrowing cash to fund the extra longs, which accrues interest (roughly the risk-free/repo rate plus a spread) every day the position is held; going short means borrowing the SHARES you sold, and while short rebates can occasionally offset this, the general case is still a daily cost, often larger for hard-to-borrow names. Skipping this in a backtest doesn't just shave a little return off the top uniformly -- it disproportionately flatters strategies with high average leverage or long average holding periods, since financing cost accrues on notional times DAYS held, not on trades executed. A strategy trading a small book with fast turnover barely notices it; the same alpha wrapped in 150% gross exposure held for weeks looks meaningfully worse once it's included. The fix is to accrue a daily financing charge on notional exposure above what your own capital funds, using a realistic rate, and to make sure it is a genuine headwind, not just a cosmetic line item that never actually reduces the reported P&L.`,
    answer: `Missing is the daily cost of holding leveraged notional, not just trading it -- borrowing cash to fund longs beyond 100% of capital, and borrowing shares to fund shorts, both accrue interest roughly at a reference rate plus a spread, charged on notional times days held. It's easy to omit by accident since it's a holding cost, not a trading cost, and it disproportionately flatters strategies with high average leverage or long holding periods -- exactly the profile of a 150% gross book. Add it as a daily accrual on exposure beyond self-funded capital, using a realistic financing rate, and it should show up as a genuine drag on the reported Sharpe.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
dates = pd.bdate_range("2024-01-02", periods=252)
capital = 10_000_000.0

# simulate a 150% gross book: 100% long, 50% short, funded partly on margin
long_notional = pd.Series(1.0 * capital, index=dates)
short_notional = pd.Series(0.5 * capital, index=dates)
gross_pnl = pd.Series(rng.normal(0.0006, 0.01, len(dates)) * capital, index=dates)

# leverage beyond self-funded capital: only the long side exceeding 100%
# of capital and the full short notional need to be financed
borrowed_cash = (long_notional - capital).clip(lower=0)   # extra cash borrowed for longs
borrowed_shares_value = short_notional                     # value of shares borrowed to short

annual_financing_rate = 0.045   # repo/margin rate, not zero
daily_rate = annual_financing_rate / 252

financing_cost = (borrowed_cash + borrowed_shares_value) * daily_rate
trading_costs = 0.0005 * (long_notional.diff().abs().fillna(0) + short_notional.diff().abs().fillna(0))

net_pnl = gross_pnl - trading_costs - financing_cost
sharpe_no_financing = (gross_pnl - trading_costs).mean() / (gross_pnl - trading_costs).std() * np.sqrt(252)
sharpe_with_financing = net_pnl.mean() / net_pnl.std() * np.sqrt(252)

print("Sharpe excluding financing:", round(sharpe_no_financing, 2))
print("Sharpe including financing:", round(sharpe_with_financing, 2))
print("annual financing drag ($):", round(financing_cost.sum(), 0))`,
    trap: `Modeling financing cost as a flat annual haircut applied once to total return, rather than a daily accrual on actual exposure. A strategy that delevers during drawdowns pays much less financing than one that stays fully levered, and a flat haircut misses that -- it either overstates or understates the drag depending on how exposure actually varied.`,
  },
  {
    id: "qr-backtest-20260902-maker-taker-fees",
    module: "backtest",
    title: "Maker rebates vs taker fees: why one flat cost misprices a market-making backtest",
    difficulty: "core",
    question: `You're backtesting a market-making strategy that posts limit orders (maker) but sometimes crosses the spread to flatten inventory (taker). Your current backtest applies one flat bps cost to every fill. What's wrong with that for this strategy specifically?`,
    thinking: `Exchanges typically pay a REBATE to orders that add liquidity (resting limit orders that get filled passively, i.e. maker) and charge a FEE to orders that remove it (crossing the spread to fill immediately, i.e. taker) -- the two aren't just different magnitudes, they can have opposite sign, since a maker rebate is effectively a negative cost. For a market-making strategy, most fills are maker by design, with only defensive inventory-flattening trades crossing as taker, so this maker/taker split is not a rounding error -- it's frequently the same order of magnitude as the strategy's entire edge per trade. A single flat bps cost applied to every fill either eats real rebate income on the maker fills (making a viable strategy look unprofitable) or undercharges the taker fills (making an unviable one look fine). Getting a backtest's fee model right here can be the difference between the strategy being real or not.`,
    answer: `Classify each fill as maker (passively filled, earns a rebate -- effectively negative cost) or taker (crossed the spread, pays a fee), and apply the exchange's actual maker/taker economics per fill rather than one flat bps cost. For a market-making strategy this isn't a minor correction: the maker rebate and taker fee are often the same order of magnitude as the strategy's edge per trade, so a flat-cost backtest can make a real strategy look unprofitable or an unviable one look fine.`,
    python: `import pandas as pd

fills = pd.DataFrame({
    "side": ["buy", "sell", "buy", "sell"],
    "is_maker": [True, True, False, True],     # False = crossed the spread (taker)
    "price": [100.00, 100.05, 100.10, 100.02],
    "qty": [500, 500, 300, 400],
})

MAKER_REBATE_BPS = -0.20   # negative cost = the exchange pays you for adding liquidity
TAKER_FEE_BPS = 0.30       # the exchange charges you for removing liquidity

notional = fills["price"] * fills["qty"]
fee_bps = fills["is_maker"].map({True: MAKER_REBATE_BPS, False: TAKER_FEE_BPS})
fills["fee_dollars"] = notional * fee_bps / 10_000

print(fills)
print("total fees/(rebates):", round(fills["fee_dollars"].sum(), 2))

# a flat-cost backtest would have applied one bps number to every row above,
# either eating the real rebate income on the 3 maker fills or under-costing
# the 1 taker fill -- both distort the strategy's true edge per trade`,
    trap: `Applying one flat "round-trip cost in bps" number, calibrated from a directional strategy's taker-heavy fill mix, to a market-making backtest that's mostly maker fills. It silently erases the rebate income that's often central to why market-making is profitable at all, making a real strategy's backtested P&L look worse than what it would actually earn live.`,
  },
  {
    id: "qr-backtest-20260903-fx-hedge-carry-cost",
    module: "backtest",
    title: "Modeling FX hedging carry cost in an international long-short backtest",
    difficulty: "hard",
    question: `You're backtesting a long-short equity strategy that trades both US and Japanese names, hedging the JPY currency exposure back to USD on every position. Your backtest currently just uses USD-converted prices and ignores the hedge entirely. What's missing, and why can it change whether the strategy looks profitable?`,
    thinking: `Think about what an FX hedge -- typically a rolling forward contract -- actually costs beyond the currency conversion itself. A forward's price embeds the interest rate differential between the two currencies via covered interest rate parity, so hedging JPY exposure back to USD isn't free even if spot never moves; it costs (or earns) roughly the JPY-USD rate differential, annualized over the hedge's rolling period, and that differential has been a persistent, structurally negative carry for USD-based investors hedging JPY for most of the last decade given how much lower Japanese rates have been. A backtest that only marks positions in USD-converted prices captures the spot FX move but silently omits this rolling hedge cost entirely -- for a strategy running meaningful JPY exposure over many years, that omission compounds into a material, directionally consistent drag the price-based backtest never shows, meaning the backtest can look profitable purely because it's missing a real, structural cost the live book would actually pay on every roll.`,
    answer: `The backtest is missing the rolling cost of the FX hedge itself -- a forward contract's price embeds the interest rate differential between the two currencies via covered interest rate parity, so hedging JPY back to USD costs roughly that rate differential every roll period even if spot FX never moves. USD-converted prices alone capture the spot move but omit this carry entirely, and because the differential has been persistently negative for USD investors hedging JPY, an unadjusted backtest can look more profitable than the live, hedged book actually would be.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2020-01-01", periods=252, freq="B")
jpy_position_usd = pd.Series(1_000_000, index=dates)   # constant $1mm JPY exposure, hedged

# annualized short-term rate differential (JPY rate minus USD rate), typically
# negative for USD investors over most of the last decade -- this IS the hedge's cost
rate_differential_annualized = -0.045   # -4.5%/yr, illustrative but directionally realistic

daily_hedge_cost = jpy_position_usd * rate_differential_annualized / 252

rng = np.random.default_rng(0)
price_pnl = pd.Series(rng.normal(200, 3000, len(dates)))   # spot-driven P&L only
total_pnl_naive = price_pnl                             # what the flawed backtest reports
total_pnl_correct = price_pnl + daily_hedge_cost         # includes the real hedge carry

print("naive backtest annual P&L:", round(total_pnl_naive.sum(), 0))
print("hedge-cost-adjusted P&L:  ", round(total_pnl_correct.sum(), 0))
print("annual hedge drag:        ", round(daily_hedge_cost.sum(), 0))`,
    trap: `Assuming "hedged" means "costless" because the position's currency risk is neutralized. Neutralizing spot exposure is exactly what a forward hedge does, but the hedge itself isn't free -- it carries its own P&L driven by the rate differential, and omitting that from the backtest silently overstates the strategy's real, live economics for any book running a persistent hedged foreign exposure.`,
  },
  {
    id: "qr-backtest-20260904-sqrt-impact-model",
    module: "backtest",
    title: "Square-root market impact model: why slippage scales with sqrt of order size",
    difficulty: "core",
    question: `Your backtest currently charges a flat basis-point slippage cost per trade regardless of size. A colleague says that's wrong for anything beyond small orders -- real market impact scales roughly with the square root of order size relative to daily volume, not linearly. Why square root, and what does ignoring this do to a backtest that trades larger size than your historical fills reflect?`,
    thinking: `Market impact isn't linear in order size because a bigger order interacts with more of the order book and more counterparties over the time it takes to work, so the marginal cost per additional unit of size doesn't grow proportionally -- empirically, realized impact across asset classes tracks close to sqrt(order size / average daily volume), the well-known square-root law. A flat bps-per-trade assumption is only accurate for the size regime your historical average trade actually sat in. If the backtest later sizes positions well beyond that -- larger book, higher conviction, more AUM -- a flat cost model badly understates true execution cost at large size, since the sqrt curve rises faster than a flat rate captures once participation gets meaningful, even though it grows more slowly than a flat rate would at very small size.`,
    answer: `Real market impact tracks roughly sqrt(order size / ADV), not a flat rate, because a larger order consumes more of the order book but is also worked over more time and counterparties, so cost grows sublinearly in size. A flat bps cost is only calibrated to whatever size your historical trades happened to be; scale the strategy to larger clips and the flat model understates true slippage, overstating backtested net returns.`,
    python: `import numpy as np
import pandas as pd

adv = 5_000_000   # average daily volume, shares
order_sizes = np.array([5_000, 50_000, 250_000, 1_000_000])   # growing order sizes
participation = order_sizes / adv

flat_bps = 5   # the backtest's current flat assumption
flat_cost = flat_bps / 1e4 * order_sizes   # constant rate per share, regardless of size

# square-root impact model: coefficient k calibrated once from a realistic
# small-order fill, then scaled by sqrt of participation rate
k = 0.5   # empirical impact coefficient, asset-class dependent
sqrt_cost_bps = k * np.sqrt(participation) * 1e4
sqrt_cost = sqrt_cost_bps / 1e4 * order_sizes

comparison = pd.DataFrame({
    "order_size": order_sizes,
    "participation_pct": np.round(participation * 100, 2),
    "flat_cost": np.round(flat_cost, 0),
    "sqrt_cost": np.round(sqrt_cost, 0),
})
print(comparison)
# at 20% participation the sqrt model charges far more than the flat
# model ever would -- exactly the size regime a flat backtest gets wrong`,
    trap: `Calibrating the sqrt model's coefficient k using only your own historical fills, which were sized for a flat-cost-assumption strategy in the first place -- you need impact data (or a vendor TCA model) spanning the participation rates the strategy will actually trade at, not just the range it happened to trade at historically under a different cost assumption.`,
  },
  {
    id: "qr-backtest-20260905-slippage-sign-error",
    module: "backtest",
    title: "Spot the bug: crediting positive slippage on both legs of a round trip",
    difficulty: "warmup",
    question: `A backtest applies slippage by adjusting the fill price: buys fill at price * (1 + slip_bps/10000), sells fill at price * (1 - slip_bps/10000), meant to make every fill worse than the mid by slip_bps. On a long round trip (buy then later sell to close), the strategy's realized costs come out lower than expected. What's the bug?`,
    thinking: `Walk through what "worse fill" actually means on each side of the position, not just each side of the trade direction. A buy should fill at a worse (higher) price -- that part's right, price * (1 + slip) does that. But closing a long position is also a sell, and the formula above makes every sell fill at a worse (lower) price too -- which for a sell that's part of buying-then-later-selling-to-close IS correct, since a sell should also be penalized downward. So actually re-examine: the bug described happens when the sign convention gets applied by trade direction alone without checking whether it's opening or closing -- if somewhere in the code the "sell" case is only triggered for short-opening sells and a closing sell is mislabeled as reducing a buy (getting the buy's favorable-price formula by mistake), the round trip effectively gets a favorable price on the exit leg instead of a penalized one. The general lesson: verify cost sign conventions per leg by checking the P&L direction, not the code's trade-direction label, since "buy" and "sell" as order types don't always line up cleanly with "opening" and "closing" once you're outside a strictly single-direction backtest.`,
    answer: `The likely bug is that the closing leg of the round trip is getting the wrong sign applied -- somewhere the code keys the slippage formula off order side (buy/sell) rather off whether the trade is opening or closing a position, so a closing sell (which should still be penalized to a lower fill price) ends up incorrectly using the buy-side favorable formula, or vice versa on the exit of a short. Verify by checking that the *fill price versus mid* is worse in the position's own P&L direction on every single trade, not just checking the formula's sign in isolation.`,
    python: `import pandas as pd

def apply_slippage(mid: float, side: str, slip_bps: float) -> float:
    # side is the ORDER side, not "opening" or "closing" -- this is where
    # a mismatch between order side and position direction can sneak in
    if side == "buy":
        return mid * (1 + slip_bps / 10_000)
    else:
        return mid * (1 - slip_bps / 10_000)

trades = pd.DataFrame({
    "mid": [100.0, 105.0],
    "side": ["buy", "sell"],   # open long at 100, close long at 105
})
trades["fill"] = trades.apply(lambda r: apply_slippage(r["mid"], r["side"], slip_bps=5), axis=1)
print(trades)
# fill on buy: 100.05 (worse than mid, correct)
# fill on sell: 104.9475 (worse than mid, correct) -- this version is actually fine

# the bug shows up when trade construction elsewhere derives "side" from
# position delta instead of the actual order, and a closing trade on a SHORT
# (which is itself a BUY) gets treated as if it were opening a long --
# it still uses the "buy" formula, which happens to be correct there too,
# but only by accident of a long-only test case; audit both long and short
# round trips explicitly rather than assuming symmetry holds`,
    trap: `Testing the slippage function only on a single long round trip and declaring it correct -- the sign bug this question describes typically only surfaces on short round trips or on strategies that flip from long to short, where "closing" and "opening" don't map onto "sell" and "buy" the same way they do for a simple long-only test case.`,
  },
  {
    id: "qr-backtest-20260906-same-day-realized-vol-sizing",
    module: "backtest",
    title: "Sizing today's position off today's own realized volatility is lookahead",
    difficulty: "core",
    question: `A vol-targeting overlay sizes each day's position as target_vol / realized_vol, where realized_vol is computed from a rolling window that includes THAT SAME day's return. The backtest shows suspiciously smooth, well-controlled realized portfolio volatility. What's wrong with the vol estimate, and what should change?`,
    thinking: `Trace exactly what information the sizing decision needs, and when it's actually known. A position sized for day t must be decided using only information available before day t's return happens -- but a rolling volatility window that includes day t's own return isn't available until AFTER that return is already realized. So the backtest is quietly using the day's own outcome to decide the day's own risk-taking, which mechanically flatters realized portfolio vol: on days the realized return happens to be unusually large, the same-day vol estimate is also unusually large, so it retroactively "explains" the big move by having (fictitiously) sized down for it, making the reported vol control look far better than any live implementation could achieve. The fix is mechanically trivial but easy to miss conceptually: the vol estimate used for day t's sizing must be computed over a window ending at day t-1 -- shift the rolling vol forward by one day before applying it to today's position size, not just shift the resulting position.`,
    answer: `The rolling volatility window includes the same day's return it's being used to size a position for, which isn't available until after that return happens -- so the backtest sizes each day partly using that day's own outcome, mechanically smoothing reported realized vol in a way no live implementation could replicate. Fix by shifting the vol estimate itself one day forward before applying it: the window used to size day t's position must end at day t-1, using only volatility information genuinely available before that day's return occurs.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
returns = pd.Series(rng.normal(0, 0.01, 500))

target_vol = 0.10 / np.sqrt(252)   # daily target, annualized 10%

# WRONG: rolling window ends on day t itself -- day t's sizing decision is
# computed using day t's own not-yet-realized return
realized_vol_leaky = returns.rolling(20).std()
position_leaky = target_vol / realized_vol_leaky
pnl_leaky = position_leaky * returns   # shifting POSITION alone wouldn't fix a leaky VOL input

# RIGHT: shift the vol estimate itself by one day BEFORE sizing, so day t's
# position only ever uses volatility information from day t-1 and earlier
realized_vol_pit = returns.rolling(20).std().shift(1)
position_pit = target_vol / realized_vol_pit
pnl_pit = position_pit * returns

print("leaky vol-sized daily P&L std:", round(pnl_leaky.std(), 5))
print("PIT vol-sized daily P&L std:  ", round(pnl_pit.std(), 5))   # noticeably less "controlled"`,
    trap: `Fixing this by shifting the POSITION series by one day while leaving the volatility calculation itself unshifted. That still leaves the underlying vol estimate computed with same-day information baked in -- shifting the position just delays when the leaky number gets applied, it doesn't remove the leak from the number itself.`,
    followUp: `The strategy also has a separate signal that gets shifted correctly. Why can a backtest still look artificially smooth even after fixing the signal's own lookahead, if the vol-targeting overlay sits on top of it unfixed? (Vol targeting is a second, independent point where lookahead can enter -- a correctly-lagged alpha signal combined with a same-day vol estimate still produces a leaky POSITION SIZE, since sizing has its own information-timing requirement, separate from the signal that decides direction.)`,
  },
  {
    id: "qr-backtest-20260907-open-to-open-vs-close-to-close",
    module: "backtest",
    title: "Open-to-open vs close-to-close returns: which convention matches when your signal actually fires",
    difficulty: "warmup",
    question: `Your signal is computed from data available as of yesterday's close, and you plan to trade at today's open. A teammate's backtest computes daily returns as close-to-close (today's close over yesterday's close) and multiplies by the shifted signal. What's the mismatch, and how should the return series be built instead?`,
    thinking: `The backtest's return series needs to represent the return actually captured by the trade, given when the trade is assumed to execute -- not just "the standard daily return" grabbed out of habit. If the strategy trades at today's open (a common, realistic assumption for a signal computed off yesterday's close), the return it earns runs from today's open to tomorrow's open, capturing exactly the price movement that happens after the trade is actually on. A close-to-close return series instead captures yesterday's close to today's close, which includes the overnight gap BEFORE the trade executes at today's open, plus misses the tail of today's session AFTER the position is established relative to an open-to-open framing. Using close-to-close returns with a signal timed for an open execution silently attributes P&L from a period the position wasn't actually held for one leg and misses P&L from a period it was -- it's not necessarily catastrophically wrong in aggregate over many days (the errors partially net out over a long series) but it's an avoidable mismatch between the execution assumption and the P&L calculation that should just be fixed at the source: build the return series to match the assumed execution point.`,
    answer: `Close-to-close returns don't match an open-execution assumption -- they span yesterday's close to today's close, which includes the overnight gap before the trade executes and excludes part of the holding period after. Build the return series as open-to-open instead (today's open to tomorrow's open) so it captures exactly the price movement during the period the position is actually assumed to be held, matching the signal's own timing assumption rather than defaulting to whichever return convention is easiest to compute.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 6
dates = pd.date_range("2026-01-02", periods=n, freq="B")
opens = pd.Series(100 + rng.normal(0, 0.5, n).cumsum(), index=dates)
closes = opens + rng.normal(0, 0.3, n)   # some intraday drift each day, for illustration

signal = pd.Series([1, 1, -1, -1, 1, 1], index=dates)   # already lagged: known before today's open

# WRONG for an open-execution strategy: this return spans yesterday's close
# to today's close, not the open-to-open window the trade is actually held for
close_to_close_ret = closes.pct_change()
pnl_mismatched = signal * close_to_close_ret

# RIGHT: open-to-open return matches "enter at today's open, exit at tomorrow's open"
open_to_open_ret = opens.pct_change().shift(-1)   # today's open -> tomorrow's open, aligned to today's row
pnl_matched = signal * open_to_open_ret

print(pd.DataFrame({"close_to_close": close_to_close_ret, "open_to_open": open_to_open_ret}))`,
    trap: `Defaulting to close-to-close returns because it's the most common convention in tutorials and off-the-shelf data, without checking it against the strategy's own assumed execution point. The mismatch doesn't crash anything and doesn't always look dramatically wrong in a quick summary stat, which makes it easy to ship without noticing.`,
    followUp: `What if execution actually happens at VWAP over the first 30 minutes, not exactly at the open? (Same principle taken further -- the return series should be built from the assumed EXECUTION price series, not the open print itself, e.g. a vendor-provided 30-minute VWAP series if you have one, since "open" is itself just an approximation of the real fill price.)`,
  },
  {
    id: "qr-backtest-20260908-fractional-share-rounding",
    module: "backtest",
    title: "Whole-share rounding: the gap between simulated and tradable weights",
    difficulty: "hard",
    question: `Your vectorized backtest computes target weights as continuous fractions of a 10 million dollar book and multiplies directly by returns -- standard weight-space P&L. For a strategy trading mostly small-caps priced around 8 dollars a share with 1 percent average position size (100,000 dollars per name), how might the simulated return differ from what a real, whole-share-only portfolio would have earned, and how do you estimate the gap?`,
    thinking: `Weight-space backtesting implicitly assumes you can hold any fractional dollar amount of any stock, but real equity execution only lets you hold whole shares -- so a target of exactly 100,000 dollars in an 8 dollar stock rounds cleanly, but for a smaller book or a higher-priced stock the rounding error as a fraction of the target position can be meaningful: a 10,000 dollar target in a 340 dollar stock rounds to 29 shares, a real miss on that single name. The error is a form of quantization noise that is proportionally worse for smaller position sizes and higher-priced stocks, and it does not average out to zero in any useful sense, since a capital-constrained book systematically rounds DOWN more than up to avoid breaching limits -- a small, quiet cash drag a continuous-weight backtest never sees. Estimate it by converting dollar targets to actual share counts via floor division at each rebalance and comparing the realized weight to the target.`,
    answer: `Weight-space backtests assume infinitely divisible positions, but real portfolios trade whole shares, and rounding introduces a small but real error per position -- large relative to a small target on an expensive stock, negligible for a large target on a cheap one. It rarely averages to zero cleanly because a capital-constrained book systematically rounds down more than up, creating a quiet cash drag. Estimate the gap explicitly: convert dollar target weights to actual share counts via floor division at each rebalance, recompute the ACTUAL invested weight from the rounded share count and the stock's price, and compare the resulting simulated return to the continuous-weight version.`,
    python: `import numpy as np
import pandas as pd

aum = 10_000_000.0
target_weights = pd.Series([0.01, 0.01, 0.01], index=["CHEAP", "MID", "PRICEY"])
prices = pd.Series([8.0, 62.0, 340.0], index=["CHEAP", "MID", "PRICEY"])

target_dollars = target_weights * aum
whole_shares = np.floor(target_dollars / prices)          # can't buy fractional shares
actual_dollars = whole_shares * prices
actual_weights = actual_dollars / aum

rounding_error_bps = (actual_weights - target_weights) * 10000
print(pd.DataFrame({
    "target_dollars": target_dollars, "shares": whole_shares,
    "actual_dollars": actual_dollars, "error_bps": rounding_error_bps,
}))
# PRICEY: a 100,000 dollar target buys 294 shares = 99,960 dollars -- a small miss
# a much SMALLER book with the same % targets would show much larger misses

# the systematic drag: sum the shortfall across the whole book each day
total_shortfall = (target_dollars - actual_dollars).sum()
print("uninvested cash from rounding:", round(total_shortfall, 2))`,
    trap: `Assuming this only matters for tiny retail-sized books and can be ignored for a 10 million dollar-plus institutional strategy. The error scales with position size RELATIVE TO share price, not with book size alone -- a strategy with many small individual positions (a broad, equal-weighted small-cap book) can have meaningful aggregate rounding drag even at large AUM, while a concentrated large-cap book barely notices it at any size.`,
    followUp: `How would the rounding error change for a strategy that trades options contracts (which come in fixed lot sizes of 100 shares) instead of individual equity shares?`,
  },
  {
    id: "qr-backtest-20260909-split-position-bookkeeping",
    module: "backtest",
    title: "Applying a stock split to open positions and cash P&L inside a running backtest, not just the price series",
    difficulty: "hard",
    question: `Your price data is already split-adjusted, so you assume splits are a non-issue for your backtest. On the day of a real 2-for-1 split, your simulated portfolio's share count and market value both look wrong for one day. What did the split-adjustment of the PRICE series fail to account for?`,
    thinking: `Split-adjusting the historical PRICE series (dividing all pre-split prices by 2, so the series is continuous) is a completely separate problem from correctly bookkeeping an OPEN POSITION through the actual split event during a backtest's simulation loop. If your backtest holds 100 shares going into the split date and your price feed is pre-adjusted, the price on the split date already reflects the post-split level, but your simulated position still says 100 shares -- so the position's simulated market value silently halves overnight unless the backtest ALSO doubles the share count to 200 on that date, matching what actually happens to a real position through a split. This is a mechanics bug entirely inside the position-tracking code, invisible if you only sanity-check the price series (which is correct) rather than the simulated portfolio's value curve around split dates specifically.`,
    answer: `Split-adjusting the price series and correctly carrying an OPEN position through a live split event are two different jobs. The price series being pre-adjusted means historical prices are already comparable, but a position simulated as still holding the PRE-split share count on the split date shows a fake overnight loss when priced against the now-adjusted price. The backtest's position-tracking code must apply the same split ratio to the SHARE COUNT of any open position on the ex-date -- multiply shares by the ratio, no change to total market value or cash -- independently of how the price history itself was adjusted.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "date": pd.to_datetime(["2026-06-01", "2026-06-02", "2026-06-03"]),
    "shares": [100, 100, 100],          # BUG: unchanged through the split
    "price": [200.0, 100.0, 101.0],     # split-adjusted price series, 2-for-1 on 06-02
})

split_ex_date = pd.Timestamp("2026-06-02")
split_ratio = 2.0   # 2-for-1: shares multiply by 2

# apply the ratio to every OPEN position from the ex_date forward --
# a vectorized boolean mask, not a per-position loop
on_or_after = positions["date"] >= split_ex_date
positions["shares"] = positions["shares"].where(~on_or_after, positions["shares"] * split_ratio)

positions["market_value"] = positions["shares"] * positions["price"]
print(positions)
# market_value stays continuous across 06-01 -> 06-02, no fake overnight loss
# (multiple splits: apply the same masked update once per split event, in date order)`,
    trap: `Checking only that the PRICE series looks smooth and continuous around the split date and concluding the backtest "handles splits correctly." Price continuity is necessary but not sufficient -- the position and P&L bookkeeping is a separate code path that needs the same event applied to it, and a smooth price chart gives no signal that this second path is broken.`,
    followUp: `What about a cash dividend paid on the same date -- does simulating that correctly require touching the share count the same way, or something different?`,
  },
  {
    id: "qr-backtest-20260910-reconstitution-volume-spike",
    module: "backtest",
    title: "Index reconstitution day volume is not liquidity you can trade against",
    difficulty: "core",
    question: `Your capacity model estimates each stock's tradable size from its 21-day average daily volume (ADV). One name in your book got added to a major index last quarter, and its reported volume spiked to 5x normal for a single day -- the reconstitution effective date -- before falling back. Your rolling ADV window still has that day baked in, quietly propping up the name's estimated capacity. What is wrong with that volume, and how do you handle it?`,
    thinking: `Separate what reconstitution-day volume actually represents from what your capacity model assumes it represents. ADV as a capacity proxy assumes the volume reflects organic, repeatable two-sided trading you could tap into on an ordinary day -- but reconstitution-day volume is dominated by index funds and closet trackers all executing the SAME side of the trade at the SAME moment (buying, if the stock was just added), often concentrated in a single closing auction. That is not liquidity available to you; it is liquidity consumed BY a specific, one-time, non-repeating event, and if your strategy also wanted to trade that name around the same time, you would have been competing for the same auction volume, not benefiting from an unusually deep and patient market. A rolling ADV window that includes that day overstates ongoing tradability for as long as the spike sits inside the lookback, which for a 21-day window is about a month of artificially inflated capacity estimates on that name.`,
    answer: `Reconstitution-day volume is real but not organic -- it is index funds and trackers executing the same side of the trade simultaneously, often concentrated in one auction, and it does not represent liquidity that would actually be there for you on an ordinary trading attempt. Including it in a rolling ADV window overstates capacity for as long as the spike sits inside the lookback. Fix by flagging known reconstitution and rebalance-effective dates and excluding them from the ADV calculation, using a calendar of index-provider effective dates rather than trying to detect the spike statistically after the fact.`,
    python: `import pandas as pd
import numpy as np

volume = pd.Series(
    [2_000_000, 2_100_000, 1_950_000, 10_500_000, 2_050_000, 2_000_000],
    index=pd.date_range("2026-09-05", periods=6),
)
recon_dates = pd.to_datetime(["2026-09-08"])   # from the index provider's calendar

adv_naive = volume.rolling(5, min_periods=3).mean()

# exclude known reconstitution days from the ADV calculation entirely,
# rather than trying to detect the spike after the fact from the volume alone
clean_volume = volume.mask(volume.index.isin(recon_dates))
adv_clean = clean_volume.rolling(5, min_periods=3).mean()

print(adv_naive.round(0).tolist())
print(adv_clean.round(0).tolist())
# adv_clean stays flat through the window that used to contain the spike --
# the naive version props up implied capacity for the rest of the lookback`,
    trap: `Trying to catch reconstitution spikes with a generic statistical outlier filter on volume (e.g. flag days more than 4 standard deviations above the rolling mean) instead of an explicit calendar of known effective dates. A generic filter also catches genuine liquidity events -- an earnings surprise, a major news day -- that you may actually want counted, and it can miss reconstitution spikes that are large but not quite extreme enough to trip a generic threshold.`,
    followUp: `The same stock gets DELETED from the index two years later, and the deletion-day volume is dominated by trackers all selling at once. Does that day deserve the same treatment in your ADV calculation, or does a deletion carry different information about future liquidity than an addition does?`,
  },
  {
    id: "qr-backtest-20260911-short-rebate",
    module: "backtest",
    title: "The short-sale rebate: crediting interest on short-sale proceeds, not just charging the borrow fee",
    difficulty: "core",
    question: `Your long-short backtest charges a borrow fee (in bps per year) on every short position, which your PM says is correct but incomplete. What's missing, and why does leaving it out bias your Sharpe ratio specifically on the short book?`,
    thinking: `When you sell a stock short, you don't just borrow shares and owe a fee -- the broker sells the borrowed shares and the resulting cash proceeds earn interest, typically close to a benchmark short-term rate (like SOFR or the fed funds rate) minus a spread the broker keeps. That interest credit is the short REBATE, a real, material cash flow on any short book -- ignoring it isn't conservative, it's simply wrong, the same way ignoring dividends you owe on a short position would be wrong in the other direction. The rebate mostly offsets the borrow fee for easy-to-borrow names, where the spread the broker takes is thin, so the NET short financing cost is usually much smaller than the gross borrow fee alone suggests. Forgetting the rebate systematically understates the profitability of short positions, which for a market-neutral book quietly makes shorting look like a worse trade than it is and can bias signal or construction research toward the long side.`,
    answer: `Missing is the short rebate: the interest earned on the cash proceeds generated when your broker sells the borrowed shares, typically close to a reference short-term rate minus a spread the broker keeps. Charging the borrow fee without crediting the rebate overstates the net cost of shorting -- often substantially, since for easy-to-borrow names the rebate offsets most of the fee. That understates realized short-book Sharpe and can bias a long-short construction process toward under-weighting shorts relative to what they'd actually deliver net of true financing cost.`,
    python: `import pandas as pd

short_notional = pd.Series([5_000_000, 5_200_000, 4_800_000])  # daily short book value
borrow_fee_bps = 40      # annualized borrow cost, easy-to-borrow name
short_rate_bps = 525     # reference short-term rate (e.g. SOFR), annualized
broker_spread_bps = 25   # broker keeps this much of the reference rate

rebate_bps = short_rate_bps - broker_spread_bps    # what you actually earn back
net_financing_bps = borrow_fee_bps - rebate_bps    # negative: shorting nets a CREDIT here

daily_borrow_cost = short_notional * (borrow_fee_bps / 1e4) / 252
daily_rebate_income = short_notional * (rebate_bps / 1e4) / 252
daily_net_short_financing = daily_borrow_cost - daily_rebate_income

# a backtest that only subtracts daily_borrow_cost understates short P&L
# by the full daily_rebate_income every single day -- not a rounding error
print(net_financing_bps)                  # -460: net CREDIT, not a cost
print(daily_net_short_financing.sum())    # negative: shorting added cash here`,
    trap: `Assuming the rebate is small enough to ignore because "it's just interest." For an easy-to-borrow name in a normal-to-high rate environment, the rebate can be several times the size of the borrow fee itself, flipping the net financing effect from a cost to a credit -- exactly the opposite sign a naive "borrow fee only" backtest assumes for every single short position.`,
    followUp: `A hard-to-borrow name has a borrow fee of 800 bps, far above the reference rate. Does the rebate mechanic still apply the same way, and what does a negative net financing number look like for a stock like that compared to the easy-to-borrow case above?`,
  },
  {
    id: "qr-backtest-20260912-benchmark-lookahead-caps",
    module: "backtest",
    title: "Point-in-time benchmark weights for relative return",
    difficulty: "core",
    question: `Your backtest reports active return as portfolio return minus benchmark return, where the benchmark is reconstructed each day as cap-weighted using TODAY'S market caps applied across the whole history. What is wrong with that benchmark construction, and how does it bias your reported alpha?`,
    thinking: `A cap-weighted benchmark's whole identity is that its weights shift over time as constituent market caps change -- that IS the benchmark's return, and using today's caps to weight the WHOLE historical series is exactly analogous to the point-in-time universe problem: it bakes hindsight into the very yardstick you are measuring yourself against. Concretely, a stock that is a mega-cap today gets outsized benchmark weight applied even to years ago when it was actually a small position in the real index, so the benchmark's historical returns no longer match what a real cap-weighted index actually returned back then -- they reflect a fictional index that always overweighted today's winners. Since alpha is defined relative to the benchmark, distorting the benchmark distorts reported skill in a direction correlated with your own portfolio's style: a strategy that tends to buy the kind of stock that later becomes a mega-cap -- a growth or momentum tilt -- gets its true alpha UNDERSTATED, because the mis-benchmark inflates exactly where your own bets also concentrated; a strategy that avoids those names gets FLATTERED by the same bug. The fix is the same discipline as universe reconstruction: recompute benchmark weights from that date's actual historical market caps at every rebalance, from a genuine point-in-time constituents-and-caps file, never from a single current snapshot applied retroactively.`,
    answer: `A cap-weighted benchmark's defining feature is that its weights evolve with historical market caps -- applying today's caps to the whole history manufactures a fictional benchmark that always overweights today's winners, even in years when they were actually small names. Because reported alpha is portfolio minus benchmark, this distorts the yardstick in a direction correlated with your own strategy's style: a growth or momentum-tilted strategy gets its true alpha understated, since the mis-benchmark inflates exactly where your own bets also concentrate, while a strategy avoiding future winners gets flattered. Fix by reconstructing benchmark weights from genuine historical market caps at each date -- the same point-in-time discipline used for universe membership.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2016-01-01", periods=4, freq="YS")
tickers = ["MEGA", "STEADY", "SMALL"]

# MEGA's market cap grew 50x over the period; STEADY stayed flat;
# SMALL shrank. This is realistic drift, not an edge case.
mcap_hist = pd.DataFrame({
    "MEGA":   [2, 8, 30, 100],
    "STEADY": [20, 21, 19, 20],
    "SMALL":  [10, 6, 3, 2],
}, index=dates)

# WRONG: use TODAY's (last row's) caps to weight every historical date
today_caps = mcap_hist.iloc[-1]
bench_wrong = pd.DataFrame(
    [today_caps / today_caps.sum()] * len(dates), index=dates,
)
# MEGA gets ~82% benchmark weight even back in 2016, when it was tiny

# RIGHT: weight each date using THAT date's own market caps
bench_correct = mcap_hist.div(mcap_hist.sum(axis=1), axis=0)

print(bench_wrong["MEGA"].round(3).tolist())     # constant, hindsight-driven
print(bench_correct["MEGA"].round(3).tolist())   # correctly starts small, grows`,
    trap: `Assuming this bug is harmless because "the benchmark return itself looks about right on average over the full period." The averaged benchmark LEVEL can look plausible while the year-by-year and stock-by-stock composition is systematically wrong -- exactly what corrupts a relative-return or factor-attribution study without necessarily moving the multi-year cumulative total by much.`,
    followUp: `Real index providers announce reconstitution changes days before they take effect. If your point-in-time caps file is dated by announcement rather than effective date, does that create the same kind of lookahead this card describes, or a different, smaller one?`,
  },
  {
    id: "qr-backtest-20260913-stop-loss-gap-slippage",
    module: "backtest",
    title: "A vectorized backtest crediting a stop-loss fill at its exact trigger price through an overnight gap",
    difficulty: "hard",
    question: `Your backtest closes a position the instant its return since entry breaches a -5% stop-loss threshold, computed on daily closes, and books the exit fill at exactly that -5% price. A name gaps down 12% overnight on bad news between yesterday's close and today's open. What does your backtest quietly get wrong, and how should the fill be modeled instead?`,
    thinking: `Think about what a stop-loss order actually is mechanically: a trigger condition plus a market order sent once that trigger fires, and a market order fills at whatever price is actually AVAILABLE the moment it's sent, never at the nominal trigger level itself. When the breach happens through a smooth intraday move, the trigger price and the fill price are close, so the simplification is nearly harmless. But when the breach happens via an overnight gap, the stock never traded anywhere near -5% -- by the time the stop is technically "hit," the only price actually available is already down 12%. Booking the exit at the threshold price assumes liquidity that never existed at that level, and it systematically understates losses on exactly the large, discontinuous moves that stop-losses exist to protect against. The fix: compare the threshold to the actual next available price (the open); if the gap alone already breached the threshold, fill there instead of at the nominal level.`,
    answer: `A real stop-loss is a trigger plus a market order, and a market order fills at whatever price is actually available when it's sent, not at the trigger level -- so when the threshold is breached by an overnight gap rather than an intraday move through it, the honest fill is the next available price, today's open, already well past -5%. Booking the fill at exactly -5% assumes liquidity that never existed there and systematically understates losses on exactly the large, discontinuous moves stop-losses are meant to protect against. Model it by comparing the threshold to the actual open: if the open itself is already past the threshold, fill there instead of at the nominal level.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "prev_close": [100.0, 100.0],
    "open": [98.0, 88.0],     # first: normal morning; second: a 12% overnight gap
    "close": [93.0, 87.0],
})
threshold = -0.05   # -5% stop-loss

open_ret = df["open"] / df["prev_close"] - 1
close_ret = df["close"] / df["prev_close"] - 1

# WRONG: always books the exit at exactly the threshold level, as if
# the stock traded through -5% with continuous liquidity
naive_fill_ret = np.where(close_ret <= threshold, threshold, np.nan)

# RIGHT: if the gap ALREADY breached the threshold before the open, the
# order can only fill at the open (or worse) -- never at the nominal level
gapped_through = open_ret <= threshold
fill_ret = np.where(
    gapped_through, open_ret,                 # fill at the open, past -5%
    np.where(close_ret <= threshold, threshold, np.nan),
)

print(naive_fill_ret)   # [-0.05, -0.05]  -- ignores the gap entirely
print(fill_ret)         # [-0.05, -0.12]  -- second trade's real loss is far worse`,
    trap: `Fixing this only for stop-losses while leaving take-profit and limit exits on the same naive "fill at the nominal level" logic. A gap can just as easily jump PAST a take-profit level, and while that direction feels like a pleasant surprise rather than a hidden loss, treating it as an ordinary limit fill at the stated price is just as wrong -- it understates realized gains as asymmetrically as the stop-loss case understates losses.`,
    followUp: `The name also has a circuit-breaker halt shortly after the open, before your backtest's assumed fill would occur. Does the open-price fill assumption still hold, or do you now need to model the halt itself?`,
  },
  {
    id: "qr-backtest-20260914-flat-cost-vol-regime-mismatch",
    module: "backtest",
    title: "A flat basis-point cost assumption underestimates trading cost exactly when volatility spikes",
    difficulty: "core",
    question: `Your backtest charges a flat 5bps per trade, calibrated from average historical spreads during a calm period. The strategy trades more (higher turnover) during volatile regimes because your signal reacts to bigger price moves. What's wrong with carrying that same flat 5bps assumption through the volatile periods in your backtest, and how would you fix it?`,
    thinking: `Bid-ask spreads are not a fixed cost of doing business -- they widen mechanically when volatility rises, because market makers demand more compensation for inventory risk exactly when prices are moving faster and their quotes are more likely to be picked off before they can react. A flat bps assumption calibrated on calm-period spreads is really an average across regimes, silently applied as if it were a constant, which means it systematically UNDERSTATES true cost precisely during the high-vol, high-turnover periods -- the worst possible correlation, because that's exactly when your backtest is also generating the most trades to misprice. The fix is to make the cost model a function of a contemporaneous volatility (or spread) proxy rather than a single constant, so cost scales up automatically when the regime that's driving your turnover is also the regime that's widening real-world spreads.`,
    answer: `Spreads widen with volatility, so a flat bps cost calibrated on calm-period data understates true cost specifically during volatile, high-turnover periods -- which is exactly when your backtest is trading the most, compounding the error. Replace the flat constant with a cost that scales with a contemporaneous volatility or realized-spread proxy (cost_bps = base_bps times current_vol over calm_period_vol), so the model's cost assumption moves with the same regime that's driving turnover, instead of averaging over it.`,
    python: `import numpy as np
import pandas as pd

rets = pd.Series(np.concatenate([
    np.random.default_rng(0).normal(0, 0.006, 200),   # calm regime
    np.random.default_rng(1).normal(0, 0.020, 60),     # volatile regime
]))
realized_vol = rets.rolling(20).std()
calm_vol = realized_vol.iloc[:200].median()   # baseline calibrated in the calm period

base_bps = 5.0
# cost scales with how much CURRENT vol exceeds the calibration baseline,
# instead of staying flat straight through the volatile stretch
vol_scaled_cost_bps = base_bps * (realized_vol / calm_vol).clip(lower=1.0)

print("flat cost, whole sample:      ", base_bps)
print("vol-scaled cost, volatile end:", round(vol_scaled_cost_bps.iloc[-1], 1))`,
    trap: `Calibrating the flat bps assumption on the FULL backtest history, including the volatile stretch, and concluding it's "already averaged in." Averaging the volatile period's higher spreads into one flat number still misprices every individual trade -- costs are too high in the calm periods and too low in the volatile ones, and since turnover is concentrated in the volatile periods, the net bias in total P&L is still toward overstating net returns.`,
    followUp: `You don't have a clean realized-spread series, only price and volume. What's a defensible proxy for spread you could build from OHLCV data alone to drive the vol-scaled cost model?`,
  },
  {
    id: "qr-backtest-20260915-passive-fill-probability-model",
    module: "backtest",
    title: "Modeling fill probability for passive limit orders instead of assuming certain execution",
    difficulty: "hard",
    question: `You're backtesting a market-making-style strategy that posts passive limit orders at the best bid and ask rather than crossing the spread. Your vectorized backtest currently assumes every posted order fills whenever the market trades through that price level. Why is that assumption dangerous specifically for a passive strategy, and how would you model it more realistically?`,
    thinking: `For an aggressive (marketable) order, "the market traded through my price" really does mean you'd have filled -- you were demanding liquidity, and price crossing your limit is sufficient. For a PASSIVE order sitting in the book, you're supplying liquidity, and you only fill if you were far enough forward in the queue at that price level when the incoming volume arrived -- "price traded through my level" is necessary but nowhere near sufficient, since if you were queued behind other resting orders, the incoming marketable volume could exhaust before reaching you. Assuming certain fills whenever price touches your level systematically overstates a market-making strategy's realized fill rate, and because market-maker profit comes from earning the spread on realized fills while bearing adverse selection risk on the trades that DO happen, an inflated fill count both overstates revenue and understates the adverse-selection cost of the fills you'd realistically get -- you're more likely to fill exactly when the market is about to move against you. A more realistic model estimates queue position (time priority plus your size relative to resting size ahead of you) from order-book data, or applies a calibrated fill-probability curve as a function of trade-through volume relative to queue depth.`,
    answer: `For a resting passive order, the market trading through your price level is necessary but not sufficient for a fill -- you also need to have been far enough forward in the price-time queue, since incoming marketable volume can be exhausted by orders ahead of you. Assuming automatic fills whenever price touches your level overstates the strategy's fill rate and, because passive fills carry adverse selection (you're more likely to get filled right as the market's about to move against you), also understates that cost. A more realistic model tracks queue position from book data, or applies a probabilistic fill model as a function of trade-through volume versus depth ahead of your order.`,
    python: `import numpy as np
import pandas as pd

# one row per bar: volume that traded through your resting limit price,
# and the resting size queued AHEAD of your order at that price level
book = pd.DataFrame({
    "trade_through_volume": [50, 500, 1200, 20],
    "queue_ahead": [800, 800, 800, 800],   # size resting ahead of you, this bar
    "your_size": [100, 100, 100, 100],
})

# naive (WRONG) model: any trade-through at all -> certain fill
naive_filled = book["trade_through_volume"] > 0

# more realistic: you only fill the portion of trade-through volume that
# exceeds the queue ahead of you, capped at your own resting size
volume_reaching_you = (book["trade_through_volume"] - book["queue_ahead"]).clip(lower=0)
filled_qty = np.minimum(volume_reaching_you, book["your_size"])
fill_rate = filled_qty / book["your_size"]

print(naive_filled.tolist())        # [True, True, True, True] -- every bar "fills"
print(fill_rate.round(2).tolist())  # [0.0, 0.0, 0.5, 0.0] -- reality: mostly no fill`,
    trap: `Backtesting a passive strategy's P&L using the naive full-fill assumption and finding a great Sharpe, then being confused why live performance both fills far less often AND loses more per fill than backtested -- both symptoms trace back to the same missing queue-position model, since it simultaneously overstates fill count and ignores that the fills you do get are adversely selected.`,
    followUp: `Your queue-position model needs to know how much resting size was ahead of you, which requires L2/L3 order book data you may not have historically. What coarser proxies (quoted spread width, trade size relative to typical depth) could approximate fill probability without full book reconstruction?`,
  },
  {
    id: "qr-backtest-20260916-proxy-hedge-basis-risk",
    module: "backtest",
    title: "Hedging with a correlated proxy instrument introduces basis risk your backtest usually ignores",
    difficulty: "hard",
    question: `Your backtest hedges a basket of small illiquid regional bank stocks by shorting a large regional-bank ETF, sized so the ETF's dollar beta offsets the basket's. The backtested Sharpe looks excellent. What's the backtest likely missing that live trading would expose immediately?`,
    thinking: `A hedge sized purely on historical beta assumes the ETF and the basket move together with a STABLE relationship, but ask what that beta was actually estimated over: probably a calm-ish sample period where both the basket and the ETF respond similarly to sector-wide news. The gap is basis risk -- the ETF holds a different, larger set of regional banks with different weights, so idiosyncratic news hitting specifically your basket's names (a local credit event, a regional deposit run) moves your basket without moving the ETF at all, and the hedge does nothing for exactly the risk you most needed it to cover. A vectorized backtest computing "basket return minus beta times ETF return" every day, using the SAME historical beta throughout, silently assumes that relationship held at every single point in history, including exactly the stress days when it's most likely to have broken down -- which is precisely when a regional-bank-specific event would decouple your names from the broader ETF. The backtest's Sharpe looks great partly because calm-period basis risk is small and rare stress-period basis blowups may not even be in the sample.`,
    answer: `The backtest is implicitly assuming the hedge ratio is stable and that the ETF's return fully captures the basket's risk, when in reality the ETF holds different names in different weights -- idiosyncratic, basket-specific events (a regional credit scare) move your names without moving the ETF, leaving you unhedged exactly when you need protection most. This basis risk is usually small in calm samples and can be invisible in a backtest that doesn't include a real stress episode specific to your basket, which is exactly why the backtested Sharpe can look clean while live hedging performance disappoints.`,
    python: `import numpy as np
import pandas as pd

np.random.seed(0)
n = 500
sector_factor = np.random.normal(0, 0.01, n)          # common regional-bank sector move
basket_idio = np.random.normal(0, 0.006, n)           # basket-specific news
etf_idio = np.random.normal(0, 0.003, n)              # ETF's own idiosyncratic noise

basket_ret = 1.1 * sector_factor + basket_idio
etf_ret = 1.0 * sector_factor + etf_idio

# inject ONE basket-specific stress event the ETF barely feels (a local credit scare)
basket_ret[250] -= 0.08
etf_ret[250] -= 0.01   # ETF's 500+ holdings dilute this basket's idiosyncratic shock

hedge_beta = np.cov(basket_ret, etf_ret)[0, 1] / np.var(etf_ret)   # estimated on the full sample
hedged_pnl = basket_ret - hedge_beta * etf_ret

sharpe_full = hedged_pnl.mean() / hedged_pnl.std() * np.sqrt(252)
worst_day = hedged_pnl.min()
# the hedge looks fine on average, but the stress day shows up almost entirely
# in hedged_pnl -- the ETF hedge barely touched it, which is the basis risk
print(round(sharpe_full, 2), round(worst_day, 4), round(hedged_pnl[250], 4))`,
    trap: `Validating the hedge purely by checking that the FULL-SAMPLE correlation between basket and ETF returns is high. High average correlation is entirely consistent with large, rare basis blowups concentrated on exactly the idiosyncratic-event days that matter most for risk management -- an average statistic can look reassuring while hiding the tail behavior that actually determines whether the hedge does its job.`,
    followUp: `You could hedge with a basket of single-name regional bank stocks instead of the ETF, matched more closely to your actual holdings. What does that trade off against the ETF hedge in terms of liquidity, transaction cost, and how much basis risk it actually removes?`,
  },
  {
    id: "qr-backtest-20260917-halt-fill-assumption",
    module: "backtest",
    title: "A vectorized backtest that fills a limit order during a trading halt",
    difficulty: "warmup",
    question: `Your vectorized backtest checks, for each bar, whether a resting limit buy order's price is greater than or equal to that bar's low, and if so marks it filled at the limit price. On one date, a stock is halted mid-session for a pending news announcement, then reopens down 8%. Your backtest still shows a fill at the pre-halt limit price on that bar. What's wrong, and what would a real trader have experienced?`,
    thinking: `A daily OHLC bar's low and high span the ENTIRE session, including any halt in the middle of it, so a limit price that would only ever have been touched by the post-halt reopen print looks identical, from the bar's range alone, to a limit price that traded normally for six straight hours. The backtest can't distinguish "traded there all day" from "traded there for exactly one print, after gapping down 8% on reopen." A real trader's resting order would not fill during the halt itself, since no trades cross while a stock is halted, and if it fills at all once trading resumes, it very likely fills at the far worse reopen auction print, not at the original limit price the order was sitting at. The fix needs an explicit halt flag per bar or timestamp, and touch-detection during a halted-then-reopened period needs to check against the reopen print specifically, not the bar's raw low/high range.`,
    answer: `A daily OHLC bar's low and high span the entire session, including any halt, so a limit price that would only have been touched by the post-halt reopen print looks identical, from the bar's range alone, to one that traded there for the whole session. A real trader's order would not fill during the halt, and would likely fill at the far worse reopen auction price if it filled at all, not at the original limit price. Fix it with an explicit halt flag per timestamp, and check touch-detection during a halted period against the reopen print, not the bar's raw low/high.`,
    python: `import pandas as pd
import numpy as np

bars = pd.DataFrame({
    "date": ["2024-02-01"],
    "low": [94.00],     # the day's low range happens to include the pre-halt price
    "high": [102.00],
    "halted": [True],           # halted intraday
    "reopen_price": [92.50],    # the actual first post-halt print, below the old range
})
limit_price = 96.00   # a resting buy limit -- sits inside [low, high]

# WRONG: naive touch-detection only looks at the day's full range, blind to the halt
naive_filled = bars["low"] <= limit_price

# RIGHT: on a halted day, only the reopen print can fill the order, and only
# at the reopen price -- on a normal day, touch-detection works as usual
halted = bars["halted"]
reopen_touches = bars["reopen_price"] <= limit_price
normal_touches = bars["low"] <= limit_price

filled = np.where(halted, reopen_touches, normal_touches)
fill_price = np.where(halted & reopen_touches, bars["reopen_price"], np.nan)
fill_price = np.where(~halted & normal_touches, limit_price, fill_price)

print(naive_filled.iloc[0], filled[0], fill_price[0])
# naive says filled at 96.00; halt-aware says filled, but at 92.50 -- 3.5 points worse`,
    trap: `Treating a halt as just a data gap that needs the same handling as a stale-price or missing-row problem. A halt-then-reopen is worse than missing data because it produces a REAL, valid-looking bar whose range silently spans a discontinuous jump that ordinary touch-detection logic was never designed to see through.`,
    followUp: `How would you handle a limit SELL order sitting above the pre-halt price when the stock instead reopens UP after a positive-news halt -- does the same reopen-price logic still apply symmetrically?`,
  },
  {
    id: "qr-backtest-20260918-sqrt-impact-model",
    module: "backtest",
    title: "Square-root market impact model for scaling slippage with trade size",
    difficulty: "core",
    question: `Your backtest currently charges a flat basis-point cost per trade regardless of size. A colleague points out that a $50M order in a $200M ADV name should cost far more per share than a $500K order in the same name. How do you model that, and why square root specifically rather than a linear relationship with size?`,
    thinking: `Think about what large orders actually do to a price as they execute: they consume available liquidity at the best price, then walk the order book to worse prices, so a bigger order faces a WORSENING average execution price as it grows, not a constant one -- that alone tells you cost per share should be increasing in size, ruling out the current flat assumption. Now ask whether cost grows linearly or sub-linearly with size, and think about why the market absorbs a large order at all: as your order moves the price, it also starts attracting new counterparty liquidity and other participants adjust, partially offsetting the pressure -- this dampening effect is why empirically (and in the standard Almgren-Chriss-style framework) impact grows roughly with the SQUARE ROOT of participation rate (order size relative to average daily volume) rather than linearly. Square root means costs rise fast at first as you leave the realm of trivial size, but decelerate at large size relative to a naive linear extrapolation -- still expensive, just not catastrophically so per additional share.`,
    answer: `Model cost as proportional to the square root of participation rate: order size divided by average daily volume (ADV), typically cost_bps = k * sqrt(order_size / ADV) for some calibrated constant k. Linear cost-in-size would overstate large-order costs and understate the fact that even modest orders in illiquid names already face real impact; square root captures that impact grows with size but at a decelerating rate, consistent with the standard Almgren-Chriss-style market impact framework and with observed execution cost data.`,
    python: `import numpy as np
import pandas as pd

adv = 200_000_000    # average daily dollar volume for this name
k = 15                # calibrated impact coefficient in bps, per unit sqrt(participation)

orders = pd.Series([500_000, 5_000_000, 50_000_000], name="order_notional")
participation = orders / adv

# WRONG (current backtest): flat cost regardless of size or liquidity
flat_bps = pd.Series(5.0, index=orders.index)   # same 5bp no matter what

# RIGHT: square-root impact -- grows with size, decelerates at scale
sqrt_impact_bps = k * np.sqrt(participation)

print(pd.DataFrame({"order": orders, "flat_bps": flat_bps, "sqrt_impact_bps": sqrt_impact_bps}))
# the 50M order (25% of ADV) costs far more per share than the flat model assumed,
# while the 500K order (0.25% of ADV) costs less -- flat cost was wrong in BOTH directions`,
    trap: `Calibrating k once from a single liquid large-cap name and reusing it universally. Impact coefficients vary meaningfully by name liquidity, spread regime, and volatility -- applying a mega-cap-calibrated k to a small-cap backtest understates costs there badly, which is exactly the segment where a strategy's paper returns are most likely to evaporate in live trading.`,
    followUp: `Your backtest currently assumes each day's trade executes against that SAME day's ADV, computed with full hindsight over the whole day. What's the point-in-time problem with using full-day ADV to size a cost model for an order that trades during the day, and what would you use instead?`,
  },
  {
    id: "qr-backtest-20260919-cash-settlement-lag",
    module: "backtest",
    title: "Instant-settlement cash tracking hiding a phantom leverage breach",
    difficulty: "hard",
    question: `Your vectorized backtest tracks a single cash balance that updates instantly: sell a position, cash goes up that instant; buy a position, cash goes down that instant, all on the same bar. In a bad month it briefly shows negative cash even though the strategy is supposedly long-only and never uses leverage. What's unrealistic about the cash mechanics, and does it actually change the strategy's reported P&L?`,
    thinking: `Recall that real securities settle T+1 or T+2, not instantly: selling a position doesn't give you usable cash until settlement, so a same-day sell-then-buy sequence that looks cash-neutral in your instant-settlement simulation would, in a real account, briefly require financing or simply not be executable at all if the buy needs cash before the sell has settled. For a long-only, fully-invested strategy this is mostly a bookkeeping wrinkle -- the negative cash is an artifact of instant settlement mechanics, not a real leverage breach, and once you introduce a settlement lag it usually just shows up as a small uninvested cash buffer rather than changing the position P&L. Where it DOES change your reported number is if the backtest's P&L accounting lets that phantom negative cash sit there uncosted -- earning no financing charge and imposing no constraint -- when a real broker would either reject the trade, charge margin interest, or force a cash buffer, all small but real costs a same-day, instant-settlement simulation never pays.`,
    answer: `Real trades settle T+1 or T+2, so proceeds from a sale aren't actually usable cash on the same day, but a naive backtest that updates one cash balance instantly effectively assumes free same-day settlement. For a long-only strategy the resulting "negative cash" is usually a bookkeeping artifact rather than a real leverage breach, but it can still distort reported P&L if that phantom shortfall goes uncosted -- a live account would need a cash buffer or pay margin interest to bridge the gap, a cost the instant-settlement simulation never charges.`,
    python: `# simplified: one day's trades, instant-settlement cash tracking
cash = 100_000.0
sell_notional = 50_000
buy_notional = 70_000   # buying more than the same-day sale funds

# WRONG: instant settlement -- sale proceeds usable the SAME instant
cash_instant = cash + sell_notional - buy_notional   # = 80,000, no warning raised

# more realistic: sale proceeds aren't usable until settlement (T+1 here),
# so the SAME-DAY buy can only draw on cash that was already settled
settled_cash_available_today = cash               # yesterday's settled balance
shortfall = max(0.0, buy_notional - settled_cash_available_today)
# a real account either rejects the trade, uses margin (interest cost),
# or the buy waits a day -- none of which is "free" the way instant cash is

financing_cost_bps_per_day = 0.5   # illustrative overnight financing rate
financing_charge = shortfall * financing_cost_bps_per_day / 10_000`,
    trap: `Treating any negative cash observed in a long-only backtest as proof the strategy is secretly using leverage and needs a hard constraint added. Often it's purely a same-day settlement-timing artifact of the simulation's bookkeeping, and slapping on an artificial "cash must be non-negative every bar" constraint can distort the trade schedule to fix a problem that wouldn't exist with correct settlement-lag accounting in the first place.`,
    followUp: `You now add a proper T+1 settlement lag to the cash model. Does that change WHICH trades the backtest is able to execute on high-turnover days, and if a trade now gets delayed or blocked by insufficient settled cash, how should the backtest represent that instead of silently ignoring the constraint?`,
  },
  {
    id: "qr-backtest-20260920-borrow-cost",
    module: "backtest",
    title: "Adding short borrow cost to a backtest that only charges cost on turnover",
    difficulty: "core",
    question: `Your backtest charges transaction costs only on turnover -- the day-over-day change in weights, times a flat cost rate. A colleague points out that a persistently short position pays borrow fees every single day it's held, not just on the days you trade it. How does that change your P&L line, and what happens if you ignore it for a strategy that holds concentrated short positions for weeks?`,
    thinking: `Separate two genuinely different cost mechanisms instead of lumping them into one turnover-based line: trading cost (spread, impact, commissions) is paid once, on the dollars you actually buy or sell, so it's naturally a function of the CHANGE in weights. Borrow cost is a financing/rental fee paid continuously for as long as you HOLD a short, so it's a function of the short weight's LEVEL each day, not its change -- a short position that never trades still accrues borrow cost every session it's open, exactly like paying rent on a stock you've temporarily borrowed to sell. A turnover-only cost model charges that short exactly once, on the day it was opened, then silently treats every subsequent day of holding it as free, which specifically flatters strategies that build and hold concentrated shorts -- the exact profile most exposed to real borrow costs (small caps, high short-interest names), so the omission biases the backtest's best trade ideas upward the most.`,
    answer: `Trading cost is a function of the CHANGE in weights (paid once, when you trade); borrow cost is a function of the LEVEL of short weight held each day (paid every session, like rent, for as long as the short is open). A turnover-only cost model charges a short once on entry and then treats every day of holding it as free, which specifically inflates the P&L of concentrated, long-held shorts -- exactly the positions most likely to actually carry high real-world borrow fees.`,
    python: `import pandas as pd
import numpy as np

# trading cost: function of the CHANGE in weights, paid once per trade
turnover = weights.diff().abs().sum(axis=1)
trading_cost = turnover * COST_BPS / 1e4

# borrow cost: function of the LEVEL of short exposure held, paid every
# day it's open -- short-only weights, annualized rate converted to daily
short_weights = weights.clip(upper=0).abs()          # magnitude of shorts only
daily_borrow_rate = borrow_rate_annual / 252          # e.g. 0.03 for a hard-to-borrow name
borrow_cost = (short_weights * daily_borrow_rate).sum(axis=1)

gross_pnl = (weights.shift(1) * returns).sum(axis=1)
net_pnl = gross_pnl - trading_cost - borrow_cost

print("total trading cost:", trading_cost.sum().round(4))
print("total borrow cost:  ", borrow_cost.sum().round(4))
# for a strategy that holds concentrated shorts for weeks, borrow_cost
# often rivals or exceeds trading_cost -- and a turnover-only model misses it entirely`,
    trap: `Assuming a flat borrow rate (e.g. 30 bps a year) is close enough for every short. Real borrow rates range from near-zero for large liquid names to 20%+ annualized for hard-to-borrow small caps, and the names your signal most wants to short heavily are often disproportionately the expensive-to-borrow ones -- a flat-rate assumption biases exactly the trades the strategy relies on most.`,
    followUp: `Some names occasionally become impossible to borrow at all (a "no locate" situation) regardless of rate. How would you model that constraint in a vectorized backtest, where position sizing is computed for the whole panel at once rather than trade by trade?`,
  },
  {
    id: "qr-backtest-20260921-tick-size-rounding",
    module: "backtest",
    title: "Tick-size rounding: a vectorized backtest assuming continuous prices misprices penny-stock fills",
    difficulty: "core",
    question: `Your vectorized backtest computes target dollar positions and continuous fractional share counts for a universe that includes several sub-$2 stocks. On paper the strategy shows a healthy Sharpe, but you suspect the P&L is partly fictional for the cheap names. What's the mechanism, and how would you check it?`,
    thinking: `A vectorized backtest that lets share counts and prices be perfectly continuous implicitly assumes you can execute at an arbitrarily precise price, but real markets trade in fixed tick increments (often $0.01, sometimes coarser for very low-priced names), so on a $1.50 stock a one-cent tick is a 0.67% price move -- comparable in size to a whole day's expected return on many signals. If your backtest's fill price is the theoretical continuous price rather than the nearest actual tradeable tick, you're systematically crediting fills that don't exist between ticks, and for a mean-reversion or market-making style strategy that profits from small price moves, a meaningful chunk of the edge can be an artifact of trading inside a spread that was never actually quotable. The check is to round every simulated fill price to the instrument's real tick size (and re-run) before trusting the Sharpe, paying particular attention to how much the Sharpe degrades specifically among the low-priced names versus the high-priced ones.`,
    answer: `Continuous fill prices implicitly assume you can trade at any price, but real markets only quote at fixed tick increments -- a one-cent tick is a much bigger fraction of price on a $1.50 stock than on a $145 one, so a backtest crediting continuous fills is fabricating edge inside gaps that were never actually tradeable. Round every fill to the instrument's real tick size and re-run; if the Sharpe drops disproportionately among the low-priced names, that was tick-rounding noise, not signal.`,
    python: `import numpy as np
import pandas as pd

prices = pd.Series([1.503, 1.517, 1.489, 145.32, 145.61])   # mix of cheap and normal-priced
tick_size = 0.01

# continuous "backtest" price -- assumes any fractional cent is tradeable
continuous = prices

# realistic: round to the actual tick grid before computing any fill or P&L
realistic = (prices / tick_size).round() * tick_size

pct_diff = (continuous - realistic).abs() / continuous
print(pct_diff)
# the sub-$2 names show a materially larger relative rounding error
# than the $145 names -- exactly where the fake edge would concentrate

# rough sanity check: re-run the strategy's daily P&L using realistic
# fills only, and compare Sharpe against the continuous-price version
def sharpe(returns: pd.Series) -> float:
    return returns.mean() / returns.std() * np.sqrt(252)`,
    trap: `Testing tick-rounding sensitivity only in aggregate P&L rather than splitting by price level. A strategy can look robust on average while the entire apparent edge is concentrated in a handful of sub-$2 names whose "profitable" trades were never actually executable at the simulated prices.`,
    followUp: `Some exchanges use a coarser tick size for stocks under $1 rather than a single universal tick. How would you source and apply the right tick size per instrument rather than assuming one constant?`,
  },
  {
    id: "qr-backtest-20260923-stop-loss-using-own-bar-high-low",
    module: "backtest",
    title: "Look-ahead from checking a stop against the same bar's own high or low",
    difficulty: "hard",
    question: `Your vectorized daily backtest checks whether a stop-loss was hit by comparing the stop level to that same day's low: if low <= stop_price, you book an exit fill at the stop price on that day. What's the lookahead here, and why does it inflate the backtest's apparent performance?`,
    thinking: `The day's low is only known once the ENTIRE day has finished trading -- at the moment you'd actually need to decide "did my stop get hit," you only have prices up to right now, not the eventual low that only exists in hindsight. Using today's own low to trigger today's own exit silently assumes perfect knowledge of the full day's price path before it's occurred, which lets the backtest exit at exactly the best possible stop-triggering price with zero slippage and zero chance of missing the trigger -- something no live strategy can replicate, since a stop order in reality gets hit intraday, in real time, off whatever price actually crosses the level first, with real slippage past that level from order-book depth. This shows up as backtested max-adverse-excursion looking smaller than reality and stop-loss-based strategies looking artificially more effective than a live implementation of the identical rule.`,
    answer: `Using today's own low to decide whether today's stop was hit assumes knowledge of the full day's price path before it's finished -- a stop can only be evaluated against prices as they arrive, not the eventual extreme of the bar it triggers on. The fix is to check the stop against the PRIOR bar's close (or, better, simulate at intraday resolution) and book the fill on the bar strictly after the stop level was crossed, with a slippage assumption past the stop price rather than an exact fill at it -- otherwise the backtest gets a same-day, zero-slippage exit that a live stop order could never actually achieve.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "close": [100, 98, 94, 96, 99],
    "low":   [99, 96, 92, 95, 97],
})
stop_price = 95

# WRONG: checking today's own low against today's stop -- the low isn't
# known until the day is already over, so this is same-day lookahead
wrong_hit = bars["low"] <= stop_price
bars["wrong_exit_price"] = stop_price   # fills at the exact stop, no slippage

# BETTER: the decision to hold or exit can only use information available
# BEFORE today's bar closes -- evaluate against the PRIOR close, and only
# act on the bar strictly after the level was actually crossed
bars["prior_close"] = bars["close"].shift(1)
triggered = bars["prior_close"] <= stop_price
bars["realistic_exit_price"] = bars["close"].where(triggered)   # next bar's close, not the stop level exactly
print(bars)`,
    trap: `Treating "the stop was hit intraday, so exit at the stop price that same day" as harmless because it's "just a fill price detail." It's a full look-ahead into the bar's own future extreme, and it systematically understates both slippage and the chance that a fast intraday move blew through the stop level before any realistic order could fill.`,
    followUp: `You upgrade to intraday 1-minute bars to check stops more realistically. Does using that bar's own low still have the same lookahead problem at 1-minute resolution, just at a smaller scale, or does finer granularity actually solve it?`,
  },
  {
    id: "qr-backtest-20260924-partial-fill-exceeding-adv",
    module: "backtest",
    title: "Partial fills when order size exceeds available volume at the target price",
    difficulty: "hard",
    question: `Your vectorized backtest fills every order at the bar's VWAP regardless of order size, computed as target_shares * bar_vwap for cost. For a large-cap name this is fine, but for a small-cap position sized at 8% of a bar's total volume, live trading shows you never actually get fully filled within one bar. How do you adjust the backtest to reflect that, and what does it do to your realized entry price and timing?`,
    thinking: `Assuming full execution at the bar's VWAP silently assumes your own order is the bar's volume, or at least a negligible sliver of it -- once your order is a meaningful fraction of a bar's volume, you're competing with everyone else's flow for the same liquidity, and any real venue caps how much of a bar's volume a single participant can reasonably capture, a common rule of thumb being 10-20% participation. The practical model: cap the shares fillable in a given bar to participation_rate * bar_volume, fill that much, and carry the unfilled remainder forward to compete for fills in the next bar -- which means your effective entry price becomes a blend across bars, not the first bar's VWAP, and your realized entry timing slips relative to when the signal fired. This matters doubly for P&L: the average fill price changes, since you're now filling across several bars' worth of price movement, and the exposure ramp-up is slower, so any near-term move the signal was trying to capture partially happens before you're even fully positioned.`,
    answer: `Cap each bar's fill to a participation rate, e.g. 10-20%, of that bar's own volume, and carry any unfilled shares forward into subsequent bars rather than assuming instant full execution. This changes both the realized entry price, now a volume-weighted blend across however many bars it took to fill, and the timing of when the position is actually fully on, which matters for how much of the signal's near-term move you actually capture.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "vwap": [50.0, 50.4, 50.9, 51.2],
    "volume": [20000, 18000, 25000, 22000],
})
target_shares = 6000
participation_rate = 0.10   # cap fills to 10% of a bar's own volume

remaining = target_shares
fills = []
for _, bar in bars.iterrows():
    if remaining <= 0:
        break
    fillable = min(remaining, bar["volume"] * participation_rate)
    fills.append({"vwap": bar["vwap"], "shares": fillable})
    remaining -= fillable

fills_df = pd.DataFrame(fills)
avg_fill_price = (fills_df["vwap"] * fills_df["shares"]).sum() / fills_df["shares"].sum()
bars_to_fill = len(fills_df)

# compare to the naive assumption of full fill at bar 0's VWAP alone
print("naive single-bar price:", bars["vwap"].iloc[0])
print("participation-capped avg price:", round(avg_fill_price, 3), "over", bars_to_fill, "bars")
print("shares left unfilled:", remaining)`,
    trap: `Applying a participation cap only to entries and forgetting exits need the exact same treatment. A stop-loss or profit-take that assumes instant full exit on a small-cap position at size has exactly the same slippage problem in reverse, and skipping it there quietly makes the strategy's downside look better than it would actually be.`,
    followUp: `How would you size the participation-rate assumption itself -- a single fixed 10% for every name, or something calibrated per-name off historical ADV and the security's typical bid-ask spread?`,
  },
  {
    id: "qr-backtest-20260925-turnover-before-clipping",
    module: "backtest",
    title: "Computing turnover before position limits understates -- or overstates -- true trading",
    difficulty: "core",
    question: `Your backtest builds raw target weights, clips them to a 2% per-name position limit with the iterative clip-and-rescale from the portfolio module, THEN computes turnover as the day-over-day change in the RAW pre-clip weights for the cost line. Why is that turnover number wrong, and in which direction?`,
    thinking: `Start from what costs are actually charged on: what gets sent to a broker, which is the FINAL post-clip, post-rescale weight series -- the raw optimizer output never reaches the market at all. Turnover computed from the raw weights measures a hypothetical, unconstrained trading pattern that simply isn't what happens. Trace the mechanics of clip-and-rescale: a capped name's own day-to-day swings get truncated at the 2% ceiling on both the before and after side of a trade, which can DAMPEN its measured turnover relative to the raw signal. But the pro-rata step that hands a capped name's excess gross back to the uncapped names can simultaneously AMPLIFY turnover in those uncapped names, since they now absorb reallocated gross they wouldn't otherwise have traded. So the error isn't a clean one-directional bias to correct with a fudge factor -- it depends on which names are binding and how the rescale redistributes gross that day. The only real fix is mechanical: always diff the exact weight series that gets executed, after every constraint has been applied, never before.`,
    answer: `Costs must be charged on what is actually traded -- the FINAL post-clip, post-rescale weight series -- since the raw weights are an intermediate optimizer output never sent to a broker. Turnover from raw weights measures a hypothetical unconstrained pattern instead of the real one. The direction of the error isn't fixed: clipping can dampen a capped name's own turnover, while the pro-rata rescale can amplify turnover in uncapped names absorbing its excess gross. The fix is mechanical, not a correction factor: always diff the weight series that is actually executed, after every constraint.`,
    python: `import numpy as np
import pandas as pd

def clip_and_rescale(w: np.ndarray, cap: float, iters: int = 20) -> np.ndarray:
    w = w.copy()
    for _ in range(iters):
        clipped = np.clip(w, -cap, cap)
        excess = np.abs(w).sum() - np.abs(clipped).sum()
        if excess < 1e-12:
            return clipped
        free = np.abs(clipped) < cap
        if not free.any():
            return clipped
        scale = 1.0 + excess / np.abs(clipped[free]).sum()
        w = clipped
        w[free] *= scale
    return w

raw_day1 = np.array([0.030, -0.028, 0.010, -0.012])   # one name over cap each side
raw_day2 = np.array([0.031, -0.030, 0.005, -0.006])
cap = 0.02

final_day1 = clip_and_rescale(raw_day1, cap)
final_day2 = clip_and_rescale(raw_day2, cap)

# WRONG: turnover measured on the weights the optimizer produced, never traded
turn_raw = np.abs(raw_day2 - raw_day1).sum()

# RIGHT: turnover measured on the weights actually sent to the broker
turn_final = np.abs(final_day2 - final_day1).sum()

print(round(turn_raw, 4), round(turn_final, 4))
# the two numbers diverge whenever the cap binds -- and not in a fixed direction`,
    trap: `Computing turnover early in the pipeline "for convenience" because the constrained weights aren't available yet at that point in the code's execution order. This is a structural, ordering bug in the backtest pipeline itself rather than a formula bug, and it ships silently the moment someone refactors the constraint step to run later without also moving the turnover computation downstream of it.`,
    followUp: `If the position-limit constraint rarely binds -- on most days no name is even close to the 2% cap -- how would you quantify whether this bug is material enough to prioritize fixing over other backtest issues, rather than fixing it purely on principle?`,
  },
  {
    id: "qr-backtest-20260926-almgren-chriss",
    module: "backtest",
    title: "Almgren-Chriss: scheduling a large order against impact vs timing risk",
    difficulty: "hard",
    question: `You need to unwind a large position over the course of one trading day. Dumping it all at the open crushes the price -- market impact. Spreading it perfectly evenly across the day (a TWAP-style schedule) avoids that, but leaves you exposed to the price drifting against you for hours before you finish -- timing risk. How do you think about that tradeoff, and what shape does the resulting optimal trade schedule actually take?`,
    thinking: `Pin down the two costs precisely, because they push in opposite directions on the SAME lever, execution speed. Trading faster means larger clips per unit time, and market impact -- both the temporary price concession you pay to get filled and any lasting permanent impact -- grows with how aggressively you trade. Trading slower means a larger unexecuted remainder sits exposed for longer, and that remainder's value is a random walk you don't control, so timing risk (the variance of your final execution price) grows with how long you take. You cannot minimize both at once; the honest framing is picking a point on the efficiency frontier between expected cost and cost variance, weighted by your own risk aversion. Almgren-Chriss formalizes exactly this: minimize expected impact cost plus a risk-aversion-weighted penalty on the variance of the remaining position's exposure, using a linear temporary-impact model, and solve the resulting optimization in closed form. The qualitative shape is the part worth internalizing over the algebra: at zero risk aversion the solution degenerates to the naive uniform TWAP-like schedule (pure cost-minimization, no urgency to finish); as risk aversion rises, the optimal trajectory front-loads execution, trading more aggressively early and tapering off, because eliminating exposure sooner shrinks the variance penalty, paid for with more impact cost upfront. The trade rate the model derives literally traces a cosh-shaped curve controlled by a single "urgency" parameter blending volatility, size, and risk aversion.`,
    answer: `You cannot minimize both impact cost (worse the faster you trade) and timing risk (worse the longer you take) at once -- you are choosing a point on a cost-versus-risk frontier, set by your risk aversion. Almgren-Chriss formalizes this as minimizing expected impact cost plus a risk-aversion-weighted variance penalty on the unexecuted remainder, with a linear impact model, yielding a closed-form optimal trajectory. At zero risk aversion it collapses to the naive uniform TWAP schedule; as risk aversion increases, the optimal schedule front-loads execution -- trading faster early, tapering off -- trading more impact cost for less variance exposure, tracing a cosh-shaped trade-rate curve controlled by a single urgency parameter.`,
    python: `import numpy as np

def almgren_chriss_trajectory(total_shares: float, n_steps: int, kappa: float) -> np.ndarray:
    # kappa: the model's single "urgency" parameter, blending risk aversion,
    # volatility, and impact cost -- kappa -> 0 recovers uniform TWAP,
    # larger kappa front-loads the schedule more aggressively
    t = np.arange(n_steps + 1)
    if kappa < 1e-8:
        remaining = total_shares * (1 - t / n_steps)   # degenerate case: pure TWAP
    else:
        # closed-form optimal remaining-position trajectory (Almgren-Chriss)
        remaining = total_shares * np.sinh(kappa * (n_steps - t)) / np.sinh(kappa * n_steps)
    return remaining

n_steps = 10
low_urgency = almgren_chriss_trajectory(100_000, n_steps, kappa=0.05)
high_urgency = almgren_chriss_trajectory(100_000, n_steps, kappa=0.8)

print(np.round(np.diff(-low_urgency), 0))    # near-uniform clip sizes each step
print(np.round(np.diff(-high_urgency), 0))   # large early clips, tapering fast
# same total shares, same horizon -- higher risk aversion trades much more
# aggressively up front to shrink how long the position stays exposed`,
    trap: `Assuming a naive constant-participation-rate schedule (a fixed percent of ADV every period) is basically equivalent to the Almgren-Chriss optimum. It is only the optimum at one specific risk-aversion level where cost and variance happen to trade off evenly for that name's volatility and size -- it ignores that higher volatility or a position that's large relative to typical volume should make the optimal schedule front-load more, not stay at a flat participation rate regardless of conditions.`,
    followUp: `What happens to the optimal schedule as risk aversion goes to infinity versus zero? (Infinity collapses to immediate full liquidation -- accepting maximum impact to eliminate all variance instantly; zero recovers the uniform TWAP schedule -- pure cost-minimization with no urgency to reduce exposure time at all.)`,
  },
  {
    id: "qr-backtest-20260927-compounding-vs-fixed-notional-sizing",
    module: "backtest",
    title: "Sizing trades off compounding NAV vs a fixed initial notional",
    difficulty: "core",
    question: `Two vectorized backtests of the same signal and same weights differ only in one design choice: Backtest A recomputes dollar position sizes each day off the CURRENT, compounding portfolio NAV; Backtest B sizes every day's positions off the FIXED initial capital, and just lets P&L accumulate in a separate cash-like account. Over a five-year backtest with a strong uptrend, why do these two report meaningfully different Sharpe ratios for the identical signal?`,
    thinking: `Think about what each approach implicitly does to position size over time. Backtest A, compounding off current NAV, is reinvesting gains: after a good run its NAV is larger, so the SAME target weight (say 2% of NAV in a given name) now corresponds to a larger dollar position than it did on day one -- this is exactly how a real live book actually works, since you trade a percentage of what you currently have, not a percentage of what you started with. Backtest B keeps dollar sizing anchored to the original capital base the whole time, so as NAV notionally grows, the STRATEGY is effectively running at a shrinking fraction of true capital relative to what compounding would imply, or equivalently the reported returns are measured against a static denominator that increasingly understates what a live version of the strategy would actually be risking. The Sharpe divergence comes from a second-order effect: compounding P&L into future position sizes means a string of good returns increases exposure right as the strategy stays hot (and increases exposure into a drawdown too, which cuts both ways), changing the return SERIES shape itself, not just its scale -- which is precisely why the two backtests' volatility, and therefore Sharpe, diverge even though day-one weights and the day-one signal are identical.`,
    answer: `Compounding off current NAV means position sizes grow (or shrink) with accumulated P&L, so a target weight translates into a changing dollar amount over time -- exactly how a live book actually trades. Fixed-notional sizing keeps dollar positions anchored to day-one capital regardless of how P&L has accrued, which understates exposure after gains and overstates it (relatively) after losses. That changes the actual shape of the return series, not just its scale, so the two backtests' volatility and Sharpe diverge even with an identical signal and identical target weights -- always size off compounding NAV to match what a live implementation would do, unless you have a specific reason to hold notional fixed.`,
    python: `import pandas as pd
import numpy as np

# target_w: date x ticker DataFrame of target portfolio weights
#           (already computed from the signal, no lookahead).
# rets: date x ticker DataFrame of same-day realized returns.

initial_capital = 10_000_000.0

# --- Backtest A: compounding off current NAV ---
nav_a = pd.Series(index=rets.index, dtype=float)
nav = initial_capital
for i, date in enumerate(rets.index):
    dollar_positions = target_w.loc[date] * nav   # sized off CURRENT nav
    daily_pnl = (dollar_positions * rets.loc[date]).sum()
    nav += daily_pnl
    nav_a.loc[date] = nav
ret_a = nav_a.pct_change().dropna()

# --- Backtest B: fixed-notional sizing off day-one capital ---
dollar_positions_fixed = target_w * initial_capital   # never updates
daily_pnl_b = (dollar_positions_fixed * rets).sum(axis=1)
nav_b = initial_capital + daily_pnl_b.cumsum()
ret_b = nav_b.pct_change().dropna()

sharpe_a = ret_a.mean() / ret_a.std() * np.sqrt(252)
sharpe_b = ret_b.mean() / ret_b.std() * np.sqrt(252)
# In a strong uptrend, A's exposure grows into the good run
# (reinvesting gains), amplifying later returns relative to B,
# which keeps trading the same dollar size the whole five years
# regardless of how much capital has actually accumulated.`,
    trap: `Assuming fixed-notional sizing is the "conservative" or "safer" choice because it doesn't compound. In a drawdown, fixed notional means you keep trading the SAME dollar size against a shrinking capital base -- your effective leverage (dollar exposure over current NAV) is silently rising exactly when a real risk manager would want it falling, which is the opposite of conservative.`,
    followUp: `A colleague argues fixed-notional sizing is actually the more honest backtest because it isolates the signal's raw quality from any leverage/compounding effects. Is there a version of that argument that's actually correct? (Yes, for a specific narrow purpose: comparing RAW signal quality across many candidate signals where you want to hold capital base constant as a controlled variable -- but that is a research-diagnostic use case, not a capacity or Sharpe estimate meant to represent how the strategy would actually trade live.)`,
  },
  {
    id: "qr-backtest-20260928-same-day-volume-lookahead",
    module: "backtest",
    title: "Sizing today's trade off today's own volume",
    difficulty: "warmup",
    question: `Your vectorized backtest caps each day's trade size at 10% of that day's traded volume, to keep the simulation realistic about liquidity. The code does size_cap = 0.10 * volume.loc[today], computed and applied within the same day's loop iteration. What's the lookahead problem here, and how do you fix it?`,
    thinking: `Ask when a day's total volume is actually known -- it's an end-of-day number, the sum of every trade in the session, so it isn't available until the close, by which point you can no longer use it to decide how much to trade DURING that same session. Using today's own volume as today's liquidity cap silently assumes your simulated order somehow knew the full day's trading activity before or while it traded -- a live trader placing an order at 9:31am has no idea what today's total volume will turn out to be. This is a subtler lookahead than a price-based one because a volume cap feels like a risk control, not a signal, so it's easy not to think of it as lookahead at all -- but any same-day, end-of-day-only field used to gate a same-day decision has the identical structure as using today's close to decide today's trade.`,
    answer: `Total daily volume is only known at end of day, so capping today's trade size at a fraction of today's own volume assumes the order somehow saw the full day's trading activity in advance -- a lookahead, even though it's a liquidity/risk control rather than an alpha signal. Fix: cap today's trade against a prior, already-realized volume figure -- e.g. yesterday's volume, or a trailing average of the last N days -- never the current day's own total.`,
    python: `import pandas as pd

volume = pd.Series([1_000_000, 1_200_000, 900_000, 1_500_000],
                    index=pd.bdate_range("2026-09-22", periods=4))
target_trade = pd.Series([80_000, 150_000, 200_000, 90_000], index=volume.index)

# WRONG: today's own volume isn't known until the close -- using it to cap
# a trade placed DURING today assumes the order could see the future
wrong_cap = 0.10 * volume
wrong_trade = target_trade.clip(upper=wrong_cap)

# RIGHT: cap against a trailing, already-realized volume figure --
# shift(1) so today's decision only ever uses yesterday's known number
trailing_vol = volume.rolling(3, min_periods=1).mean().shift(1)
right_cap = 0.10 * trailing_vol
right_trade = target_trade.clip(upper=right_cap)
print(right_trade)
# first day is NaN-capped (no prior data yet) -- decide explicitly how
# to handle the warm-up period rather than letting it silently pass through`,
    trap: `Treating this as harmless because it's "just a risk control, not the signal." A lookahead in the execution/cost model inflates backtested capacity and understates costs exactly as much as a lookahead in the alpha itself -- the backtest looks tradeable at a size that, live, would have been liquidity-constrained.`,
    followUp: `Your live trading system does have access to real-time volume-so-far during the session (not the full-day total). Is using that intraday running volume in a backtest also a lookahead, or is it fair game -- and what changes about how you'd have to simulate it?`,
  },
  {
    id: "qr-backtest-20260929-auction-slippage-moc",
    module: "backtest",
    title: "Auction-only slippage: modeling market-on-close orders when there's no continuous order book to walk",
    difficulty: "core",
    question: `Your continuous-session backtest models slippage with a square-root market impact function calibrated on ADV and order size, walking a simulated order book. You now want to backtest a strategy that executes exclusively via market-on-close (MOC) orders at the closing auction. Why does the continuous-session impact model not transfer, and what should replace it?`,
    thinking: `The closing auction is a completely different microstructure event from continuous trading -- there's no order book to walk because it's a single-price call auction: every MOC/LOC order submitted before the cutoff gets crossed at one clearing price computed from the full order imbalance, not filled sequentially against resting liquidity at increasingly worse prices. A square-root impact model assumes your order consumes liquidity level by level, which is the wrong mental model entirely for an auction; the right one is that your order contributes to the imbalance, and the auction's realized slippage relative to a pre-auction reference price (like the last continuous trade) empirically scales with your participation rate in the total auction volume, not order size against ADV. You'd calibrate a separate empirical relationship (often still roughly sqrt-shaped, but in imbalance-participation space, not order-size-vs-ADV space) using historical auction volume and price-move data specific to that exchange's closing auction mechanics.`,
    answer: `The closing auction is a single-price call auction, not a continuous book, so a square-root impact model built on walking resting liquidity doesn't describe how an MOC order actually gets filled. Model auction slippage instead as a function of your order's participation rate in total closing-auction volume (not ADV), calibrated on historical auction imbalance and clearing-price data, since that's the mechanism actually driving how far your order moves the auction print.`,
    python: `import numpy as np

# calibrated separately from the continuous-session sqrt model --
# auction slippage as a function of participation in AUCTION volume,
# not order size vs full-day ADV
def moc_slippage_bps(order_shares: float, auction_volume: float,
                      k: float = 8.0) -> float:
    participation = order_shares / auction_volume
    # empirically closer to sqrt-in-participation for most liquid
    # names' closing auctions; k calibrated per venue
    return k * np.sqrt(participation) * 1e4

auction_volume = 1_200_000   # shares crossed at today's close, this name
order_shares = 30_000

slippage = moc_slippage_bps(order_shares, auction_volume)
# expressed in bps of the closing print, applied to the reference
# price (e.g. last continuous trade) to get your simulated fill price`,
    trap: `Reusing the continuous-session sqrt(order_size / ADV) impact function unchanged for MOC orders -- ADV includes the whole day's continuous volume, which has nothing to do with how much your order moves a single-price auction clearing against auction-specific imbalance.`,
    followUp: `What happens to your slippage model on a day with unusually large index-rebalance-driven auction volume? (Participation rate falls for a fixed order size since the denominator balloons, so the same order should show LOWER modeled slippage on those days -- worth checking your model actually produces that, since some naive implementations key off a stale average auction volume instead of the day's actual imbalance-driving volume.)`,
  },
  {
    id: "qr-backtest-20260930-daily-bars-intraday-signal",
    module: "backtest",
    title: "Backtesting an intraday-frequency signal against daily OHLC bars forces a biased fill assumption",
    difficulty: "core",
    question: `Your signal fires and can trigger a trade at any point during the trading day -- sometimes several times -- but your backtest only has daily OHLC bars to work with. You pick a fill convention (say, the day's proxy (O+H+L+C)/4) for every trade that day. What bias does this introduce, and what can and can't you actually validate with only daily bars?`,
    thinking: `Daily OHLC bars throw away the sequencing of what happened during the day -- you know the high and low both occurred, but not which came first, and you don't know the path the price took to reach them, so any fill convention you pick is a guess disguised as a number. Using (O+H+L+C)/4 for every fill is a smoother, less obviously wrong choice than always using the close, but it still can't distinguish a signal that legitimately fires near the day's low from one that fires near the day's high, and it averages away exactly the intraday timing precision your signal is supposed to be exploiting if it trades more than once a day. The honest conclusion is that a signal genuinely operating at intraday frequency cannot be properly backtested on daily bars at all -- what you CAN validate on daily bars is a coarser, once-a-day version of the same idea (fire at most once per day, fill at a fixed, defensible bar-relative price), while the true intraday-frequency claim needs intraday data before its backtested Sharpe means anything.`,
    answer: `Daily OHLC bars preserve the day's high and low but not their order or the path between them, so any fill price you pick for an intraday trade is an unverifiable assumption, not a measurement -- and if the signal can fire multiple times a day, daily bars can't even represent that at all. What you can validate on daily data is a coarser, at-most-once-per-day version of the strategy with an explicit, documented bar-relative fill convention; the genuinely intraday-frequency version of the strategy needs intraday bars or tick data before its backtested performance is trustworthy.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "open": [100.0, 102.0],
    "high": [103.5, 104.0],
    "low": [99.0, 101.5],
    "close": [102.5, 103.0],
}, index=pd.bdate_range("2026-05-04", periods=2))

# a common daily-bar fill proxy -- smoother than always using close,
# but still just a guess about WHERE in the day the fill happened
bars["fill_proxy"] = (bars["open"] + bars["high"] + bars["low"] + bars["close"]) / 4

# this proxy is IDENTICAL whether the signal supposedly fired near
# the day's low (a good fill) or near the day's high (a bad one) --
# daily bars can't distinguish those two very different outcomes

# what daily bars CAN honestly support: at most one fill per day,
# with a documented, conservative convention -- e.g. always the
# worse of open/close for the trade direction, not a hindsight-y average
def conservative_fill(row: pd.Series, direction: str) -> float:
    return row["open"] if direction == "buy" else row["close"]

# a strategy claiming multiple fills per day simply has no daily-bar
# analogue -- backtesting it on OHLC is testing a DIFFERENT strategy
# than the one the signal actually describes`,
    trap: `Backtesting a multi-trade-per-day strategy on daily bars by simply summing however many "trades" the logic generates that day, each filled at the same daily proxy price. That's not measuring the intraday strategy at all -- it's measuring a same-day-average approximation that erases the exact timing edge the strategy claims to have.`,
  },
  {
    id: "qr-backtest-20261001-linear-cost-model-nonlinear-impact",
    module: "backtest",
    title: "A flat bps-per-trade cost model misses that market impact scales nonlinearly with trade size relative to ADV",
    difficulty: "core",
    question: `Your backtest charges every trade a flat 5 basis points of transaction cost regardless of size. The strategy looks profitable at a $10M book. A PM asks what happens if you scale it to $500M. Why might a flat-bps cost model give a dangerously wrong answer to that question, and what should replace it?`,
    thinking: `A flat bps-per-trade cost is really modeling spread-crossing cost, which is roughly size-independent for small trades relative to the market's available liquidity -- but it has no mechanism to represent market impact, the cost of your own order moving the price against you as you consume available volume, which is the dominant cost once trade size becomes large relative to average daily volume (ADV). Empirically, impact grows roughly with the SQUARE ROOT of (trade size / ADV), not linearly and certainly not as a flat constant -- so doubling your trade size relative to ADV increases impact cost by roughly sqrt(2), not 2x and definitely not 0x (flat model's implicit assumption). A flat-bps model is a fine approximation at $10M if your per-name trade sizes stay a small fraction of ADV, but scaling the same strategy to $500M can push trade sizes into a regime where real impact cost is many multiples of the flat 5bps assumption -- the backtest would keep reporting the same unchanged profitability right up to the point where the live strategy's real costs eat the entire edge, because the cost model was never a function of size in the first place.`,
    answer: `A flat bps cost model only captures spread-crossing cost, which is roughly size-independent, but misses market impact entirely -- impact cost grows roughly with the square root of (trade size / ADV), so it scales up sharply as a strategy's trade sizes grow relative to available liquidity. A flat model stays flat under scaling, which makes a backtest systematically overstate profitability at larger AUM. Replace it with a square-root (or similarly calibrated) impact model keyed to trade size as a fraction of ADV, so the backtest's cost assumption actually responds to the size question the PM is asking.`,
    python: `import numpy as np

adv = 20_000_000   # average daily dollar volume for this name
spread_cost_bps = 5.0
impact_coefficient = 0.1  # calibrated constant, not universal -- fit per market

def flat_cost_bps(trade_size: float) -> float:
    return spread_cost_bps  # same answer at any size -- the bug

def sqrt_impact_cost_bps(trade_size: float) -> float:
    participation = trade_size / adv
    # square-root impact model: cost grows with sqrt of participation rate,
    # not linearly and not flat
    impact_bps = impact_coefficient * np.sqrt(participation) * 10_000
    return spread_cost_bps + impact_bps

for size in [200_000, 2_000_000, 20_000_000]:  # 1%, 10%, 100% of ADV
    print(size, round(flat_cost_bps(size), 1), round(sqrt_impact_cost_bps(size), 1))
# flat model: 5.0 bps at every size, no matter how large the trade
# sqrt-impact model: grows sharply as trade size approaches ADV --
# this is the number that should change the PM's scaling conversation`,
    trap: `Validating a cost model by checking it against realized costs at the CURRENT book size, then trusting it to extrapolate to a much larger hypothetical size. A flat-bps model can match realized costs perfectly at $10M (where impact genuinely is negligible) while being wildly wrong about what costs would be at $500M -- the calibration check and the question being asked are at two different scales.`,
    followUp: `If the strategy trades the same signal across 2,000 names instead of concentrating in 20, does that change how badly the flat-cost-model assumption breaks down at $500M? (Yes -- spreading the same AUM across far more names keeps each individual trade's ADV participation lower, so the sqrt-impact cost grows much more slowly; capacity isn't just a function of total AUM, it's a function of AUM divided across however many names the signal can actually trade.)`,
  },
  {
    id: "qr-backtest-20261002-adjusted-vs-raw-close-sizing",
    module: "backtest",
    title: "Mixing adjusted and raw close across a split creates a sizing discontinuity",
    difficulty: "core",
    question: `A teammate's vectorized backtest computes entry/exit signals off the split-and-dividend-ADJUSTED close series (so returns and momentum features stay clean across corporate actions), but sizes each day's position using shares = target_dollar_exposure / raw_close, pulled from a separate unadjusted price table. The backtest looks fine until a 2-for-1 split day, where position sizing and recorded cash P&L both go haywire for that name. What's wrong, and what's the fix?`,
    thinking: `The bug is a units mismatch hiding behind two columns that both look like "the price" but encode different things: the adjusted close has been mathematically rescaled backward through every historical split and dividend to make returns comparable across time, while the raw close is literally what traded that day. On a split day, the raw close itself discontinuously changes level (halves on a 2-for-1) with no change in real economic value, so a sizing formula built on it implies a share count that doubles overnight for no genuine exposure change, while the signal computed on the smooth adjusted series sees nothing unusual at all. The fix is to never mix the two series inconsistently across a split boundary: use adjusted prices for anything measuring returns (signal, feature, performance), and apply the split factor explicitly to EXISTING positions and cash at the moment it occurs, not just to the forward-looking price table, so the current share count and the chosen price series stay mutually consistent.`,
    answer: `Adjusted and raw close encode genuinely different things -- adjusted is rescaled backward through every split/dividend for comparable returns, raw is the literal traded price -- and mixing them across a split boundary creates a real discontinuity: the raw close itself jumps (halves on a 2-for-1), so a sizing formula built on it implies a share count that doubles overnight with no real change in exposure, while the signal on the smooth adjusted series sees nothing unusual. Fix: use adjusted prices for anything measuring returns/signals, and apply the split factor explicitly to existing positions and cash at the moment it occurs, so share count and the chosen price series stay mutually consistent across the split.`,
    python: `import pandas as pd

# day 9: 2-for-1 split. adjusted close is smooth across it (built for
# return continuity); raw close literally halves that day.
px = pd.DataFrame({
    "date":         pd.date_range("2026-04-01", periods=10, freq="B"),
    "close_raw":    [100, 101, 99, 102, 103, 101, 104, 105, 53, 54],  # halves day 9
    "close_adj":    [50.0, 50.5, 49.5, 51.0, 51.5, 50.5, 52.0, 52.5, 53.0, 54.0],
    "split_factor": [1] * 8 + [2] + [1],   # 2-for-1 applied on day 9
})

target_dollars = 10_000

# WRONG: raw-close sizing with no split adjustment applied to the
# EXISTING position -- share count discontinuously changes with
# no real exposure change
shares_naive = target_dollars / px["close_raw"]

# RIGHT: apply the split factor explicitly so share count and dollar
# exposure both move consistently across the split
cum_split = px["split_factor"][::-1].cumprod()[::-1]  # factor from here to split day
shares_split_consistent = (
    target_dollars / px["close_raw"] * cum_split / cum_split.iloc[0]
)
# exposure in dollars stays target_dollars throughout; the day-9 share
# count jump reflects the SAME economic position, not a sizing artifact`,
    trap: `Assuming "I used adjusted prices for the signal, so I'm fine" covers the whole backtest. Adjustment discipline has to apply end-to-end -- signal, sizing, and the position/cash ledger -- because a split genuinely changes raw share counts and raw prices even when it changes nothing about adjusted returns or real economic exposure.`,
    followUp: `The same backtest also records realized P&L as shares_held * (sell_price - buy_price) using raw prices throughout. Does that P&L calculation need any adjustment for a split that happens WHILE a position is open, even though you never changed the position? (Yes -- the pre-split buy_price and post-split sell_price are on different raw-price scales, so the P&L formula needs the share count and buy_price both rescaled by the split factor at the moment it occurs, or it will report a P&L that's off by roughly the split ratio.)`,
  },
  {
    id: "qr-backtest-20261003-point-in-time-universe-membership",
    module: "backtest",
    title: "Using today's index membership list inside a historical backtest loop",
    difficulty: "hard",
    question: `Your backtest loops over five years of history and, at each date, selects the "S&P 500 members" by querying a static CSV of the CURRENT 500 constituents, then computes cross-sectional ranks within that set. What's wrong with this, and what does it do to your results?`,
    thinking: `Index membership isn't fixed -- hundreds of names get added and removed from any major index over a multi-year window as companies grow, shrink, merge, or go bankrupt, and a static current-constituents file only describes the index on the day you downloaded it, not on any historical date your loop iterates over. Using it throughout the whole backtest commits two compounding errors: survivorship bias, because every name removed from the index over the period (often because it performed badly enough to be dropped) is invisible to the backtest for its ENTIRE history, not just after removal, quietly pre-filtering the universe toward winners; and a related lookahead, because names that joined the index later (often promoted after a period of strong performance) appear in cross-sectional ranks on dates before they even qualified, handing the ranking algorithm knowledge of future membership decisions. Both biases push backtested performance up, which is exactly why this mistake is dangerous -- it doesn't fail loudly, it just quietly makes every strategy look better than it would have been in real time.`,
    answer: `A static, current-day constituents list applied across historical dates creates both survivorship bias (names dropped from the index over the period vanish from the ENTIRE backtest, not just after removal, so chronic underperformers are invisible throughout) and a lookahead (names added later, often promoted BECAUSE of strong recent performance, appear in ranks on dates before they qualified). Both biases inflate backtested returns in the same direction. Fix: a point-in-time membership table -- effective date ranges for every addition and removal -- so each historical date's universe is reconstructed as it actually stood on that date.`,
    python: `import pandas as pd

# point-in-time membership: one row per (ticker, effective date range)
membership = pd.DataFrame({
    "ticker":     ["OLDCO", "NEWCO"],
    "start_date": pd.to_datetime(["2020-01-01", "2024-03-15"]),
    "end_date":   pd.to_datetime(["2022-06-30", pd.Timestamp.max]),
})
# OLDCO was removed mid-2022 (likely underperformance); NEWCO only joined in 2024

def universe_as_of(date: pd.Timestamp, membership: pd.DataFrame) -> list[str]:
    active = membership[
        (membership["start_date"] <= date) & (date <= membership["end_date"])
    ]
    return active["ticker"].tolist()

# WRONG: a single static CSV of today's constituents used for every date --
# would include NEWCO as far back as 2020 (lookahead) and never include
# OLDCO at all, even on dates when it was genuinely a member

# RIGHT: rebuild the universe for each historical date from the PIT table
for check_date in pd.to_datetime(["2021-06-01", "2023-01-01", "2024-06-01"]):
    print(check_date.date(), universe_as_of(check_date, membership))
# 2021-06-01: OLDCO only (NEWCO hadn't joined, correctly excluded)
# 2023-01-01: neither (OLDCO removed, NEWCO not yet added)
# 2024-06-01: NEWCO only (correctly reflects post-2024 membership)`,
    trap: `Believing the bias is small because index turnover looks like only a handful of names per year. Turnover compounds over a multi-year backtest window -- a five-year backtest using today's constituents can be missing dozens of historically-relevant names entirely, and every omission pushes performance in the SAME direction (toward survivors), so the errors don't average out, they accumulate.`,
    followUp: `You now have a correct point-in-time membership table, but your fundamentals data for a newly-added name only goes back to when the VENDOR started covering it, which is often later than the name's actual index-join date. What's the right way to handle a universe member with no usable data yet on a given historical date?`,
  },
  {
    id: "qr-backtest-20261004-hl-average-mark-price",
    module: "backtest",
    title: "Using (high+low)/2 instead of close for a daily-bar backtest's mark price",
    difficulty: "core",
    question: `A teammate's backtest marks open positions each day using (high + low) / 2 instead of the close, arguing it's "a more representative price for the day." What breaks when you compute both P&L and realized volatility off that mark instead of the close?`,
    thinking: `(high+low)/2 is a biased estimator of where the market actually settled, not just a noisier version of the close -- it systematically understates how far price actually moved on trending days, since a day that rallies hard into the close has a high near the close and a low near the open, so the midpoint sits well below where you'd actually be marked to market. It also has nothing to do with when your signal fires or when you'd realistically execute, since no one trades "the midpoint of the day's range" as an actual price. Realized volatility computed from period-over-period changes in this synthetic mark is also contaminated: it reflects a smoothed interior-of-range estimate rather than genuine close-to-close price changes, understating true volatility because the range midpoint damps out exactly the large, directional moves that drive real P&L swings. The close is what the market and your counterparties actually agree you're marked at; any other price is a choice you have to justify, not a free upgrade.`,
    answer: `(high+low)/2 is a biased, smoothed estimate of where the day settled -- it damps out exactly the large directional moves (trending days) that drive real P&L and real volatility, so both your simulated returns and your realized-vol estimate end up systematically understated relative to using the close, which is what you'd actually be marked at. Use the close for both P&L and vol unless you have a specific, justified reason (e.g. modeling intraday execution) to use something else, and even then keep P&L and the mark price internally consistent.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "high":  [102.0, 108.0, 103.0, 112.0],
    "low":   [99.0, 101.0, 98.0, 104.0],
    "close": [101.8, 107.5, 98.3, 111.6],   # trending days close near the extreme, not the midpoint
})

mid_mark = (bars["high"] + bars["low"]) / 2
close_mark = bars["close"]

mid_rets = mid_mark.pct_change().dropna()
close_rets = close_mark.pct_change().dropna()

print("mid-mark vol:  ", mid_rets.std())
print("close-mark vol:", close_rets.std())
# the midpoint mark understates vol -- it never captures how far the trending days actually ran
print("mid-mark cum return:  ", (1 + mid_rets).prod() - 1)
print("close-mark cum return:", (1 + close_rets).prod() - 1)`,
    trap: `Believing (high+low)/2 is "just a smoother version of close" and therefore conservative or harmless. It's not conservative in a consistent direction -- it specifically understates moves on the trending days that matter most for both strategy P&L and risk estimates, which is the opposite of a safe simplification.`,
  },
  {
    id: "qr-backtest-20261005-gross-dollar-flow-vs-net-share-delta-cost",
    module: "backtest",
    title: "A vectorized backtest double-charges commission when turnover is computed on gross dollar flow instead of net share delta",
    difficulty: "hard",
    question: `Your vectorized backtest computes trading cost each rebalance as a flat rate times the GROSS dollar value of all buys plus all sells that period. On a rebalance where you sell $10,000 of a name and simultaneously the signal says to buy $10,000 of the SAME name (say, your target weight for it didn't actually change, but your rebalancing code sells the old lot and buys a fresh one every period regardless), the cost model charges commission on $20,000 of gross flow. What's the actual bug, and how should cost be computed instead?`,
    thinking: `The question is what trade actually needs to happen, not what your code's mechanics happen to compute. If the target weight for a name is unchanged between two rebalances, the economically correct trade is zero shares -- there's no reason to ever touch that position, and a real trader wouldn't sell and immediately rebuy the identical lot and pay the spread and commission twice for no change in exposure. A rebalancing implementation that always liquidates and rebuilds every position from scratch each period, rather than computing the signed DELTA between today's target shares and yesterday's actual shares, manufactures phantom turnover and phantom cost that has nothing to do with the strategy's real trading needs. The fix is to always size the trade as target_shares minus current_shares (which can be zero, and nets long and short changes within the same name automatically), and charge cost only on the absolute value of that net delta, not on the gross sum of a liquidate-then-rebuild implementation.`,
    answer: `The bug is sizing every rebalance as "sell everything, then buy the new targets" instead of computing target_shares minus current_shares per name. When the target is unchanged, that delta is zero, so the correct trade -- and the correct cost -- is zero; a liquidate-and-rebuild implementation manufactures $20,000 of phantom gross flow and pays commission on it for no actual change in exposure. Fix: compute a signed per-name share delta between today's target and yesterday's actual position, and charge cost on the absolute value of that net delta, never on gross buy-plus-sell dollars from a naive full-rebuild loop.`,
    python: `import pandas as pd

target_shares_today = pd.Series({"AAPL": 200, "MSFT": -50})
actual_shares_yesterday = pd.Series({"AAPL": 200, "MSFT": -50})  # targets UNCHANGED
price = pd.Series({"AAPL": 180.0, "MSFT": 410.0})
commission_rate = 0.0005  # 5 bps

# WRONG: liquidate-and-rebuild charges commission on gross buy + sell dollars
gross_sell = (actual_shares_yesterday.abs() * price).sum()
gross_buy = (target_shares_today.abs() * price).sum()
wrong_cost = (gross_sell + gross_buy) * commission_rate
print(f"wrong (gross liquidate+rebuild) cost: {wrong_cost:,.2f}")

# RIGHT: trade only the signed delta between target and actual shares
share_delta = target_shares_today - actual_shares_yesterday
correct_cost = (share_delta.abs() * price).sum() * commission_rate
print(f"correct (net delta) cost:             {correct_cost:,.2f}")
# zero, because nothing actually needed to trade -- the targets didn't change`,
    trap: `Writing a backtest loop that conceptually "closes all positions, then opens the new target positions" each period because it's simpler to reason about in code, without checking that it also charges cost as if that liquidation genuinely happened. The P&L math can still come out directionally plausible, so the inflated cost often goes unnoticed until someone compares simulated turnover to a live desk's actual trade blotter.`,
    followUp: `If the target weight for a name DOES change sign (long to short) between rebalances, does the net-delta approach still produce the correct single trade size, or does crossing through zero need special handling?`,
  },
  {
    id: "qr-backtest-20261006-purged-embargoed-walk-forward-cv",
    module: "backtest",
    title: "Standard k-fold cross-validation leaks future information into a time-series strategy backtest",
    difficulty: "hard",
    question: `You're tuning a strategy's hyperparameters (say, a lookback window length) using standard scikit-learn k-fold cross-validation on daily data: shuffle, split into 5 folds, train on 4, validate on the 5th, rotate. The strategy looks great in cross-validation but underperforms badly out-of-sample live. What's wrong with applying standard k-fold to time-series data, and what should you use instead?`,
    thinking: `Standard k-fold's entire validity rests on an i.i.d. assumption: that shuffling observations into folds doesn't destroy any information the model relies on, which is true for genuinely independent rows but false for time series, where a FEATURE at time t (say, a rolling 20-day average) is explicitly built from a window that overlaps with NEARBY timestamps -- shuffle those nearby timestamps into different folds and your "test" fold's features can be computed partly from data points that are also sitting in the "train" fold, a direct information leak through feature construction alone, with no explicit future price ever touched. Purging removes any training observation whose feature-construction or label-realization window overlaps the validation window's time range, cutting that direct overlap. An embargo goes further: it also removes a short buffer of training observations immediately AFTER the validation window, because even non-overlapping serial correlation in returns (today's return predicting tomorrow's) lets information leak forward across the fold boundary even without literal feature overlap. Walk-forward validation (train only on data strictly BEFORE the validation window, rolling forward in time) combined with purging and an embargo is the actual time-series-safe analogue of k-fold.`,
    answer: `Standard k-fold shuffles observations into folds, assuming independence -- but a time-series feature built from a rolling window can overlap in time with nearby observations placed in a different fold, directly leaking information between train and validation sets even with no explicit future price ever used. Use walk-forward validation (train strictly on data before the validation window) combined with purging (dropping training observations whose feature or label windows overlap the validation range) and an embargo (dropping a short buffer right after the validation window too, since serial correlation can leak information across the boundary even without literal overlap).`,
    python: `import pandas as pd
import numpy as np

n = 1000
dates = pd.date_range("2024-01-01", periods=n, freq="B")
# a feature built from a 20-day rolling window genuinely overlaps NEARBY days
feature = pd.Series(np.random.default_rng(0).normal(0, 1, n), index=dates).rolling(20).mean()

def purged_embargoed_split(dates: pd.DatetimeIndex, val_start: int, val_end: int,
                            window: int = 20, embargo: int = 5) -> tuple:
    # purge: drop training rows whose own rolling window reaches INTO the val range
    purge_start = max(0, val_start - window)
    # embargo: also drop a short buffer right AFTER the val range
    embargo_end = min(len(dates), val_end + embargo)
    train_idx = list(range(0, purge_start)) + list(range(embargo_end, len(dates)))
    val_idx = list(range(val_start, val_end))
    return train_idx, val_idx

train_idx, val_idx = purged_embargoed_split(dates, val_start=400, val_end=500)
print(f"train rows: {len(train_idx)}, val rows: {len(val_idx)}, "
      f"gap before val: {400 - max(i for i in train_idx if i < 400)}")
# standard k-fold would instead place rows 380-420 on EITHER side of the fold
# boundary at random, letting the rolling-window feature leak across it`,
    trap: `Assuming the leak only matters if you literally compute a feature using tomorrow's price. A purely backward-looking rolling feature still leaks under random k-fold shuffling, because "backward-looking from day t" and "inside the validation fold" can both be true for days near a fold boundary once folds are assigned without respecting time order.`,
    followUp: `How large should the embargo buffer be, and what property of the strategy's return series (not just the feature window length) should drive that choice?`,
  },
  {
    id: "qr-backtest-20261007-forced-short-recall-buyin",
    module: "backtest",
    title: "A broker recalls your borrow: modeling a forced buy-in mid-backtest",
    difficulty: "hard",
    question: `Your long-short backtest assumes any short position can be held as long as the signal wants, paying a constant borrow fee. In reality, a lender can recall shares at any time, forcing you to buy back the position within a day or two regardless of price -- sometimes during a squeeze, at a very adverse price. How do you add that risk to a vectorized backtest, and why does ignoring it bias your Sharpe?`,
    thinking: `A flat borrow fee misses that recall isn't just a cost, it's a TIMING constraint you don't control -- and it's correlated with the worst moments: hard-to-borrow names get recalled hardest exactly during squeezes, when covering is most expensive, so the forced exit and the adverse price move aren't independent. A constant-fee model bakes in an average cost but erases that tail correlation, understating risk precisely where robustness matters most. To simulate it without building a full microsimulation, model recall as a stochastic event whose probability rises with how hard-to-borrow the name is and how far it's recently squeezed, and on a recall day force a buy-in at an adverse price (that day's high, or VWAP plus an impact penalty) rather than your normal close-to-close mark. The goal isn't precision, it's making the tail asymmetry visible instead of assuming every short is infinitely patient capital.`,
    answer: `A flat borrow fee treats recall as a smooth average cost, but real recall risk is a timing constraint correlated with the worst moments -- hard-to-borrow names get recalled hardest during squeezes, exactly when covering is most expensive, so the forced exit and the adverse price move aren't independent. Simulate it by making recall a stochastic event whose probability rises with borrow difficulty and recent squeeze pressure, and force a buy-in at an adverse price (the day's high or VWAP plus impact) on a recall day rather than the normal close. Ignoring it understates tail risk and inflates Sharpe by erasing exactly the correlated-loss scenario shorts are most exposed to.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 500
close = pd.Series(100 + np.cumsum(rng.normal(scale=1.0, size=n)))
borrow_fee_bps = pd.Series(np.clip(50 + rng.normal(scale=20, size=n).cumsum() * 0.1, 10, 800))
day_high = close + np.abs(rng.normal(scale=1.5, size=n))   # adverse intraday print

# recall probability rises with how hard-to-borrow the name currently is --
# the stochastic analog of "lenders pull supply when it's scarce"
recall_prob = np.clip(borrow_fee_bps / 2000, 0, 0.02)   # tune to real HTB data
recalled = pd.Series(rng.random(n) < recall_prob, index=close.index)

# once recalled, force a buy-in at an ADVERSE price (the day's high, not close)
forced_exit_day = recalled[recalled].index.min()
if pd.notna(forced_exit_day):
    exit_price = day_high.loc[forced_exit_day]      # adverse mark, not close
    print(f"forced buy-in on day {forced_exit_day} at {exit_price:.2f}")
    # downstream P&L should mark the short closed at exit_price from here on,
    # not continue compounding paper P&L off the close as if nothing happened`,
    trap: `Modeling borrow cost as a bps-per-day fee and calling the short-cost treatment "done." That captures the average economics of holding a hard-to-borrow short but completely misses the asymmetric tail event -- being forced out at the worst possible moment -- which is usually the actual reason a short book blows up, not the accumulated fee.`,
    followUp: `How would you tell, from historical borrow-fee and price data alone (without actual recall records), whether a given hard-to-borrow episode in your backtest period likely included real recall events, so you could calibrate the recall-probability function instead of guessing it?`,
  },
  {
    id: "qr-backtest-20261008-circular-volume-impact-sizing",
    module: "backtest",
    title: "Sizing a trade off today's volume to estimate today's own impact cost",
    difficulty: "hard",
    question: `Your vectorized backtest estimates each day's market impact with impact = k * sqrt(trade_size / today_volume), then sizes today's trade as a fraction of today_volume to keep impact bounded -- using the SAME day's realized volume for both. What's circular about this, and how does it bias the cost estimate?`,
    thinking: `Trade size as a fraction of a day's volume and that day's realized volume are not independent in reality -- your own trading is a component of total volume, so using the full realized volume (which already includes whatever you traded) as the denominator in your own impact formula means a BIGGER trade mechanically inflates its own denominator, making itself look like a smaller fraction of volume than it truly represents relative to the volume that would have existed without you. This understates impact cost precisely for the largest, most impact-prone trades -- exactly backwards from where the estimate most needs to be conservative. The clean fix is sizing against volume that's either (a) a trailing average excluding today, or (b) today's volume net of your own estimated contribution, so the sizing decision and the cost estimate aren't both drawing from a number your own trade is secretly inflating.`,
    answer: `Today's realized volume already includes whatever you yourself traded that day, so using it as the denominator in your own trade's impact formula means a bigger trade inflates the very denominator used to judge how large it was -- understating impact cost exactly for the trades large enough to matter most. Size against a trailing average volume that excludes today (or net out your own estimated contribution from today's realized volume) so the sizing and cost-estimation inputs aren't partly caused by the trade they're measuring.`,
    python: `import numpy as np

k = 0.1
true_background_volume = 1_000_000   # volume that would exist without your trading
your_trade_size = 300_000             # a large trade relative to background volume

# WRONG: "today's volume" in the backtest already includes your own trade
contaminated_volume = true_background_volume + your_trade_size
impact_contaminated = k * np.sqrt(your_trade_size / contaminated_volume)

# RIGHT: impact against the volume that would exist WITHOUT your trade
impact_correct = k * np.sqrt(your_trade_size / true_background_volume)

print(f"contaminated-volume impact estimate: {impact_contaminated:.4f}")
print(f"background-volume impact estimate:   {impact_correct:.4f}")
# the contaminated version understates impact -- worse the larger the trade,
# since your_trade_size is a bigger share of the denominator it itself inflated

# fix in practice: size against a TRAILING average that excludes today
trailing_volume = np.array([950_000, 1_020_000, 980_000, 1_010_000])   # last 4 days, no lookahead
avg_trailing_volume = trailing_volume.mean()
impact_trailing = k * np.sqrt(your_trade_size / avg_trailing_volume)
print(f"trailing-volume impact estimate:     {impact_trailing:.4f}")`,
    trap: `Treating "I used real historical volume data, not a synthetic number" as proof the impact model is lookahead-free and unbiased. Using the right column (realized volume) in the wrong way (same-day, self-inclusive) still produces a systematic bias, just a subtler one than an outright future-peeking bug.`,
    followUp: `If you instead sized trades as a fraction of ADV (average daily volume over a trailing window) computed correctly with no lookahead, is there still a smaller-scale version of this same circularity if your strategy trades the SAME names every day and your own historical trading is already baked into that trailing average?`,
  },
  {
    id: "qr-backtest-20261009-final-day-open-position-truncation",
    module: "backtest",
    title: "A backtest that stops accruing P&L the day a position is opened, instead of the day it's closed, silently truncates the last trade",
    difficulty: "warmup",
    question: `Your vectorized backtest runs from 2020-01-01 to 2026-10-09. You compute daily P&L as position.shift(1) * daily_return and sum it over the whole date range. A position opened on the very last day in the range, 2026-10-09, contributes exactly zero P&L to the backtest no matter how it performed. Is that a bug?`,
    thinking: `It's not a bug in the shift logic itself -- it's a structural, unavoidable edge effect of ending the simulation on a finite date, and recognizing it as an edge effect rather than a bug is the actual skill being tested. position.shift(1) * return on day t gives you the return EARNED by yesterday's position over today, so the return on the day a position opens, by construction, belongs to TOMORROW -- a position opened on the last day of the backtest window has no "tomorrow" inside the sample to attribute a return to, so it necessarily shows zero contribution, correctly. The real risk isn't that this day is wrong, it's forgetting that it's there: if your strategy systematically opens new positions right at the end of the window, the reported total P&L silently excludes whatever those final positions would have earned, understating true strategy performance in a way that looks like a conservative, trustworthy number rather than a truncation artifact. The fix isn't a code change -- it's reporting that the backtest's effective evaluated period for P&L purposes is one day shorter than its stated date range, and either extending the window past the last meaningful entry or explicitly footnoting the truncated day.`,
    answer: `Not a bug -- it's an unavoidable edge effect of ending the simulation on a finite date. shift(1) * return attributes today's return to YESTERDAY's position, so a position opened on the very last day has no following day inside the sample to earn a return from, and necessarily shows zero. The real risk is forgetting this exists: if the strategy tends to open positions right near the backtest's end date, the reported total P&L silently excludes what those late positions would have earned, understating performance while looking like a clean, conservative number. State explicitly that the evaluated P&L window is effectively one day shorter than the stated date range.`,
    python: `import pandas as pd

dates = pd.date_range("2026-10-01", "2026-10-09", freq="D")
returns = pd.Series([0.01, -0.005, 0.02, 0.0, 0.015, -0.01, 0.005, 0.008, 0.012], index=dates)

position = pd.Series(0.0, index=dates)
position.loc["2026-10-05":] = 1.0   # opens on Oct 5, still open on the LAST day, Oct 9

daily_pnl = position.shift(1).fillna(0) * returns
print(daily_pnl)
# Oct 9's return (0.012) is never captured as PnL within this window --
# it would show up on Oct 10, which doesn't exist in the sample

print("total PnL over the stated window:", daily_pnl.sum())
print("return the open position has ALREADY accrued but the backtest cannot show:",
      returns.loc["2026-10-09"])`,
    trap: `"Fixing" this by using position (unshifted) instead of position.shift(1) so the last day shows SOME number. That reintroduces same-bar lookahead for every other day in the backtest just to make the final day look less empty -- trading a real, pervasive bug for cosmetic coverage of one edge case that was never actually wrong.`,
    followUp: `How would you report this if a stakeholder specifically wants to know "what is this strategy worth right now, today," given that today's own return is structurally unobservable in a shift(1)-based backtest?`,
  },
  {
    id: "qr-backtest-20261010-pyramiding-uncapped-exposure",
    module: "backtest",
    title: "Pyramiding: letting repeated signals silently stack exposure past any intended cap",
    difficulty: "hard",
    question: `Your backtest generates a daily buy/sell signal per name, and the position-update rule is simply "if signal is buy, increase position by a fixed increment; if sell, decrease by the same increment," with no check against a maximum. On a strong trending stock the signal stays "buy" for 40 straight days. What happens to that position, and why might the backtest's reported Sharpe be misleadingly good?`,
    thinking: `Trace the mechanics literally: each day the signal is buy, the position grows by one more increment on top of whatever it already was -- there's no ceiling, so a stock whose signal happens to stay buy for weeks accumulates a position size determined purely by signal persistence, not by any deliberate risk decision. This is pyramiding, and it's a classic way for a backtest to covertly take a huge, concentrated bet on exactly the names that trend the hardest and longest -- which, by construction, are the backtest's best performers over that same window. The Sharpe looks good partly because the strategy got enormously overweight precisely the winners, which is survivorship-flavored lookahead dressed up as a sizing rule: nothing in the signal logic knew those names would keep trending, but the uncapped accumulation rule let the backtest behave as if position size were a free, consequence-free dial. In live trading this uncapped growth would blow through risk limits long before day 40.`,
    answer: `Without a cap, the position on a persistently-buy-signaled name grows every day it stays buy, so the largest positions in the backtest end up concentrated in whichever names happened to trend longest -- which, over that same backtested window, are disproportionately the biggest winners. That inflates the reported Sharpe by implicitly overweighting hindsight-favorable names through an uncapped sizing mechanic, not genuine skill. Fix: enforce an explicit maximum position size, or a target-weight rule the signal nudges toward rather than increments indefinitely, so position size reflects a risk decision instead of however many consecutive days the signal happened to agree with itself.`,
    python: `import numpy as np

n_days = 40
signal = np.ones(n_days)   # "buy" every single day -- a persistent trend

increment = 0.05   # each buy day adds 5% more position, uncapped

# uncapped: position just accumulates for as long as the signal agrees with itself
uncapped_position = np.cumsum(signal * increment)

# capped: the same rule, but clipped to a maximum intended exposure
max_position = 1.0
capped_position = np.clip(uncapped_position, -max_position, max_position)

print("uncapped position after 40 buy days:", round(uncapped_position[-1], 2))
# 2.0 -- 200% of the intended book size, built up purely from signal persistence
print("capped position after 40 buy days:  ", round(capped_position[-1], 2))
# 1.0 -- the risk decision the uncapped version never made`,
    trap: `Checking the backtest's average position size and seeing a reasonable number, while a handful of extreme positions -- the pyramided trending names -- dominate the actual P&L and risk. An average that looks fine can hide a tail that doesn't.`,
    followUp: `You add a hard cap on position size. The backtest's Sharpe drops noticeably. Is that evidence the strategy was never that good, or could the cap itself be introducing a new timing distortion from forced selling or buying right at the cap?`,
  },
  {
    id: "qr-backtest-20261011-vectorized-stoploss-intrabar-path",
    module: "backtest",
    title: "A vectorized backtest can't see the intrabar price path, so a stop-loss rule systematically misprices its own fills",
    difficulty: "hard",
    question: `You add a 5% stop-loss to a vectorized daily backtest: close the position if today's CLOSE is down more than 5% from entry. A colleague says this understates how a real stop-loss would behave. What's missing, and does switching from using the close to using the day's low fix it?`,
    thinking: `A real stop order is a continuous-monitoring rule -- it triggers the instant price crosses the threshold intrabar and fills near that threshold, regardless of where the bar eventually closes. A daily vectorized backtest only has open, high, low, close per bar, and checking the CLOSE against the stop threshold means a stock that plunged 8% intrabar and then recovered to close down only 3% never triggers the stop at all, even though a real stop-loss would have fired hours earlier near the 5% level. Switching the trigger check to the day's LOW is a real improvement -- it at least detects that the threshold WAS crossed intrabar -- but it still doesn't fix the FILL price: using the day's low or close as the fill for a stop that actually would have executed near the 5% threshold either over- or under-states the realized loss, since low and the actual stop-trigger price are two different numbers that only coincide by coincidence. The more honest approximation triggers on low crossing the threshold AND fills at the threshold price itself, while acknowledging real-market slippage past the stop in a fast tape is a residual gap no OHLC-only backtest can close.`,
    answer: `A vectorized backtest only sees OHLC per bar, not the continuous path, so checking the stop against the CLOSE misses any case where price crossed the threshold intrabar and recovered by end of day -- the backtest simply never fires a stop that would have fired in reality. Switching the trigger check to the day's LOW fixes detection, but not the fill price: filling at the low or the close instead of at the actual stop-trigger price still misprices the realized loss. The more honest approximation triggers on low crossing the threshold and fills AT the threshold price itself, while acknowledging that real-market slippage past the stop is a residual gap no OHLC-only backtest can close.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "open": [100.0], "high": [101.0], "low": [91.5], "close": [97.0],
})
entry_price = 100.0
stop_pct = 0.05
stop_price = entry_price * (1 - stop_pct)   # 95.0

# WRONG: checking only the close -- this bar closed at 97, ABOVE the stop,
# so a close-only check thinks the stop never triggered
triggered_on_close = bars["close"] < stop_price
print("triggered using close:", triggered_on_close.item())   # False -- misses it

# BETTER: the day's low (91.5) shows the threshold WAS crossed intrabar
triggered_on_low = bars["low"] < stop_price
print("triggered using low:  ", triggered_on_low.item())   # True

# fill price: use the stop price itself as the approximation, not
# the bar's low (91.5, overstates the loss) or close (97, understates it)
fill_price = stop_price if triggered_on_low.item() else bars["close"].item()
realized_pnl_pct = fill_price / entry_price - 1
print("approximate realized P&L:", round(realized_pnl_pct, 4))   # -0.05, not -0.03 or -0.085`,
    trap: `"Fixing" the detection gap by switching the trigger check to the low, but leaving the FILL price computation still reading from close (a common partial fix, since the entry/exit P&L line of code elsewhere in the backtest is left untouched). That quietly reports a profit or loss smaller in magnitude than what the stop-loss rule was actually designed to cap, defeating the point of modeling the stop at all.`,
    followUp: `If you have intraday minute-bar data available instead of just daily OHLC, does switching the whole backtest to that resolution fully solve this, or does the same low-vs-trigger-price gap just shrink rather than vanish?`,
  },
  {
    id: "qr-backtest-20261012-trade-order-reshuffling-sequence-test",
    module: "backtest",
    title: "Reshuffling trade SEQUENCE (not returns) to test for lucky-early-compounding fragility",
    difficulty: "core",
    question: `Your backtest's annualized return looks great, but you suspect the result is driven by a lucky handful of early trades compounding into a big base rather than genuine, repeatable skill. A permutation test on shuffled RETURNS already confirmed the strategy beats random chance. What's a DIFFERENT robustness check that specifically targets your "lucky early compounding" worry, and why doesn't the returns-shuffle already cover it?`,
    thinking: `Shuffling the RETURN SERIES tests something narrower than it sounds: it asks whether the SET of returns you generated is unusual versus a random draw from the same distribution, but it keeps the compounding math identical regardless of order -- for a fixed set of percentage returns, final compounded wealth doesn't actually depend on the order they occurred in, since multiplication commutes, so a plain returns shuffle structurally cannot surface an order-dependence problem at all. What actually depends on ORDER is anything that sizes positions off a RUNNING quantity -- today's NAV, a trailing vol estimate, a drawdown-triggered de-risking rule. The right check is to hold the SET of trades fixed but reshuffle the SEQUENCE they occur in, re-running the NAV-dependent position-sizing logic forward through each reordering, and look at the spread of outcomes: if performance is highly sensitive to exactly WHEN the early winners landed relative to the sizing rule, that's the "lucky compounding" fragility your returns-shuffle structurally couldn't see.`,
    answer: `A returns shuffle can't see this: for a fixed set of percentage returns, compounded final wealth is the same regardless of order, since multiplication commutes, so it structurally cannot detect order-dependence. What actually depends on order is anything sized off a running quantity, like today's NAV. Reshuffle the SEQUENCE of trades, keeping the same set, and rerun the NAV-dependent sizing logic forward through each ordering; a wide spread of outcomes across reorderings means the result leans on lucky early compounding, not repeatable skill.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
trade_returns = np.array([0.08, -0.03, 0.05, 0.10, -0.04, 0.02, -0.01, 0.06])

def compound_with_nav_sizing(returns_in_order, size_fraction=0.5):
    nav = 1.0
    for r in returns_in_order:
        nav *= 1 + size_fraction * r   # position sized off TODAY's running NAV
    return nav

original_order = compound_with_nav_sizing(trade_returns)

# reshuffle the SEQUENCE, not the set -- same trades, different order,
# then rerun the NAV-dependent sizing logic through each ordering
outcomes = [
    compound_with_nav_sizing(rng.permutation(trade_returns))
    for _ in range(2000)
]
print(original_order, np.percentile(outcomes, [5, 50, 95]))
# a wide spread here (vs a tight one) means the result is order-fragile`,
    trap: `Treating a passed returns-shuffle permutation test as having already stress-tested path dependency. It only tests whether the DISTRIBUTION of returns beats chance -- any strategy with constant, NAV-independent position sizing is mathematically order-invariant under compounding, so that test is blind to exactly the fragility a sequence-reshuffle is built to catch.`,
    followUp: `If the sequence-reshuffle shows high sensitivity to order, is that necessarily a flaw in the strategy, or could it be an honest, known property of compounding that any real NAV-sized strategy shares?`,
  },
  {
    id: "qr-backtest-20261013-bad-ohlc-print-stop-trigger",
    module: "backtest",
    title: "A single bad high/low print in OHLC data can trigger a backtested stop that never actually happened",
    difficulty: "core",
    question: `Your vectorized backtest checks, for every bar, whether that day's low price touched your stop-loss level, and exits if so. On one specific date your strategy shows a stop-out that hugely hurts performance, but when you look at the actual exchange tape for that day, price never traded anywhere near your stop level. What's the likely explanation, and how do you guard against it?`,
    thinking: `A single corrupted low (or high) print -- a fat-finger trade, a reporting glitch from one low-liquidity venue feeding into a consolidated feed, or a decimal-point error upstream -- only has to be wrong for ONE bar to trigger a stop-check that compares against it, and a vectorized backtest checking low <= stop_level has no way to distinguish a real touch from a data error unless you've specifically guarded against it. This is a sharper version of the general outlier-detection problem, because here a bad print doesn't just distort a return calculation, it changes a BINARY decision (exit or don't) that then cascades into every subsequent day's P&L. The fix is the same philosophy as general tick-cleaning -- flag high/low values that are implausible relative to that bar's own open/close and relative to recent bars' ranges -- but applied specifically to whatever price your stop-trigger logic reads, not just to the close price your return calculation uses, since those are often cleaned separately and a feed can clean one while leaving the other untouched.`,
    answer: `A single bad high or low print -- a fat-finger trade or feed glitch -- is enough to trigger a mechanical low-vs-stop-level check, even though real price never traded there, and it does real damage because it flips a binary exit decision rather than just skewing a return number. Guard against it by validating the specific high/low series your stop logic reads (not just the close you use for returns) against that bar's own open/close range and recent bars' typical range, flagging or clipping implausible prints before they ever reach the stop-check.`,
    python: `import pandas as pd
import numpy as np

bars = pd.DataFrame({
    "open": [100.0, 99.5, 98.8, 99.0],
    "high": [100.5, 99.8, 99.1, 99.4],
    "low": [99.2, 99.1, 45.0, 98.6],   # one bad fat-finger low print on day 3
    "close": [99.8, 99.0, 98.9, 99.1],
})
stop_level = 90.0

naive_stop_hit = bars["low"] <= stop_level
print(naive_stop_hit.tolist())  # flags day 3 -- but real price never traded near 45.0

# sanity-check low against that bar's own open/close range before trusting it as a stop trigger
typical_range = (bars["high"] - bars["low"]).rolling(3, min_periods=1).median()
plausible_floor = bars[["open", "close"]].min(axis=1) - 3 * typical_range
clean_low = bars["low"].where(bars["low"] >= plausible_floor, bars[["open", "close"]].min(axis=1))
safe_stop_hit = clean_low <= stop_level
print(safe_stop_hit.tolist())  # day 3's implausible low no longer fires the stop`,
    trap: `Cleaning your close-price series for outliers (since that feeds returns) while leaving the high/low columns untouched, on the assumption that only close matters. Any stop, limit-fill, or intrabar-range logic reads high/low directly, so an uncleaned bad print there corrupts the backtest's trading decisions even on a dataset whose returns look perfectly clean.`,
    followUp: `How would you distinguish this fat-finger scenario from a genuine, very real flash-crash low that you specifically do NOT want to filter out?`,
  },
  {
    id: "qr-backtest-20261014-rebalance-gap-risk",
    module: "backtest",
    title: "Rebalance gap risk: sizing off yesterday's close, executing at a gapped-open price",
    difficulty: "hard",
    question: `Your daily rebalance computes target weights using yesterday's close, and your vectorized backtest fills the resulting trades at today's open. On a day with significant overnight news, a name gaps 8% at the open before you trade it. What's actually wrong with crediting the fill at that day's open price, and how would you model the gap risk a vectorized backtest usually hides?`,
    thinking: `Filling "at today's open" is standard and fine as a mechanical assumption, but the subtle problem is what it implies about RISK, not just execution price: your target weight was computed as if yesterday's close were still the current price, and the gap means you're sizing a NEW position using stale information about its risk, while the position you're ABOUT to exit already moved 8% in your favor or against you before you had any chance to react. A vectorized backtest that only checks open-vs-close P&L sees this as "one trade at one price" and never represents the fact that a real desk watching that gap intraday might have adjusted size, pulled an order, or at minimum needs a wider risk buffer on gap-prone names. The fix isn't to "fill at a better price" -- it's to separately track and report the overnight gap component of P&L (close-to-open) against the intraday component (open-to-close) so you can see how much of your return and your risk is coming from exposure you held through a gap you couldn't trade around, not from your actual intraday trading skill.`,
    answer: `The execution price isn't the real problem -- filling at the open is a standard, defensible assumption. The real issue is that your target weight was sized off yesterday's close, so you're entering a brand-new position already 8% away from the price your risk sizing assumed, with zero ability to react to that gap before the trade executes. Fix it by decomposing P&L into an overnight (close-to-open) component and an intraday (open-to-close) component separately, so you can see how much of your return and risk came from gap exposure you were simply holding through, not from any trading decision.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
n = 500
close = 50 * np.cumprod(1 + rng.normal(0, 0.01, n))
# model an overnight gap as its own shock, separate from the intraday move
overnight_gap = rng.normal(0, 0.015, n)
open_px = close * (1 + overnight_gap)
intraday_ret = rng.normal(0, 0.008, n)
next_close = open_px * (1 + intraday_ret)

weight = pd.Series(rng.choice([-1, 1], n) * 0.1)  # target weight set off yesterday's close

# decompose: overnight P&L (exposure held through the gap, no ability to react)
# vs intraday P&L (exposure actually traded and managed during the session)
overnight_pnl = weight.shift(1).fillna(0) * overnight_gap
intraday_pnl = weight * intraday_ret

total_pnl = overnight_pnl + intraday_pnl
print("overnight share of P&L variance:", overnight_pnl.var() / total_pnl.var())
# if this ratio is large, most of your risk is gap exposure you can't trade around,
# not skill expressed through the intraday trading the strategy is actually meant to do`,
    trap: `Treating "filled at the open" as if it fully accounts for gap risk because the backtest technically uses a real, tradeable price. The fill price being realistic doesn't mean the RISK was realistic -- your position sizing still assumed yesterday's close as the reference price, so the gap exposure was real and uncontrolled even though the fill itself was clean.`,
    followUp: `A single name in your universe gaps violently (a buyout announcement) once a quarter. Does decomposing P&L into overnight vs intraday components, averaged over the whole backtest, actually reveal that kind of rare, large, single-name event, or does it get diluted away in the average?`,
  },
  {
    id: "qr-backtest-20261015-block-bootstrap-synthetic-paths",
    module: "backtest",
    title: "Stress-testing with block-bootstrapped synthetic price paths",
    difficulty: "core",
    question: `Your backtest looks great on the one historical price path you have. How do you test whether that result is robust rather than a strategy that happens to work on this particular sequence of historical returns -- using only the data you already have, with no new data?`,
    thinking: `The one historical path is a single draw from whatever process actually generated it, and a strategy can overfit to the specific sequence of ups and downs it happened to contain. A block bootstrap resamples contiguous CHUNKS of the historical daily-return series (not individual days) to build many alternate synthetic paths that preserve the real autocorrelation and volatility-clustering structure of the data, then re-runs the exact same strategy logic on each synthetic path. Looking at the distribution of Sharpe (or drawdown) across hundreds of synthetic paths, rather than trusting the single realized number, tells you whether the real backtest's result sits comfortably inside that distribution or out on its tail -- a result near the tail of its own bootstrap distribution is a strategy that got lucky on history's one actual path, not one with a robust edge. The block length matters: too short and you destroy the dependence structure you were trying to preserve, same failure mode as shuffling individual days.`,
    answer: `Resample contiguous blocks (not individual days) of the historical return series to build many synthetic alternate price paths that preserve real autocorrelation and vol clustering, then re-run the strategy on each one. Compare the real backtest's Sharpe to the resulting distribution: if it sits comfortably in the middle, the result isn't an artifact of the one historical path; if it's out on the tail of its own bootstrap distribution, the backtest got lucky on history's specific sequence rather than finding a robust edge.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
daily_rets = pd.Series(rng.normal(0.0003, 0.012, 1000))   # stand-in for your actual return series

def block_bootstrap_path(returns: pd.Series, block_len: int, rng: np.random.Generator) -> pd.Series:
    n = len(returns)
    n_blocks = int(np.ceil(n / block_len))
    starts = rng.integers(0, n - block_len, size=n_blocks)   # pick random block START points
    blocks = [returns.iloc[s:s + block_len].values for s in starts]
    path = np.concatenate(blocks)[:n]    # each block keeps its internal day-to-day dependence intact
    return pd.Series(path)

def strategy_sharpe(returns: pd.Series) -> float:
    # stand-in: swap in your actual signal + cost model here
    return returns.mean() / returns.std() * np.sqrt(252)

real_sharpe = strategy_sharpe(daily_rets)
synthetic_sharpes = [
    strategy_sharpe(block_bootstrap_path(daily_rets, block_len=20, rng=rng))
    for _ in range(500)
]

print(real_sharpe, np.percentile(synthetic_sharpes, [5, 50, 95]))
# if the real Sharpe sits near the middle of the synthetic distribution, the
# result doesn't depend on some lucky feature specific to the one historical path`,
    trap: `Bootstrapping by resampling individual DAYS independently instead of blocks. Shuffling single days destroys the autocorrelation and volatility clustering actually present in the data, understating how likely a bad stretch really is and distorting how robust a momentum-sensitive strategy looks, depending on which structure it happens to rely on.`,
    followUp: `What goes wrong if your block length is much SHORTER than the strategy's own signal horizon -- say, 5-day blocks on a 60-day momentum signal?`,
  },
  {
    id: "qr-backtest-20261016-dollar-vs-share-sizing-leverage-drift",
    module: "backtest",
    title: "Sizing positions by a fixed share count vs target dollar exposure silently changes a backtest's realized leverage as prices move",
    difficulty: "core",
    question: `Your vectorized backtest sizes each position ONCE at entry: a fixed share count chosen so the position is exactly $10,000 notional that day, then holds that share count unchanged until exit. Over a multi-month hold where the price doubles, what happens to that position's actual dollar exposure and the book's realized leverage, and why might that silently invalidate a backtest that claims to target 1x gross exposure?`,
    thinking: `With a fixed share count, dollar exposure at any later date is just shares times that day's price -- so as price doubles, exposure doubles right along with it, with no trade, rebalance, or log line marking the change. A position sized to be 10% of a $100k book at entry can quietly become close to 20% of the book's CURRENT value by the time it doubles, purely from price drift, never from any sizing decision the backtest explicitly made. A backtest that reports "target 1x gross, equal-weighted" is therefore secretly running a buy-and-hold, UN-rebalanced leverage profile that nobody modeled on purpose. This isn't a framework bug -- it's a modeling choice (static share count vs. continuously rebalanced target weight) that has to be made explicit, because the two choices produce materially different P&L paths, and critically, different OPERATIONAL requirements the live strategy would actually need to satisfy.`,
    answer: `Dollar exposure grows with price since the share count never changes, so a position that starts at 10% of the book can silently become 20%+ of it as price doubles, with no rebalancing trade ever recorded in the backtest. A strategy reporting "target 1x gross exposure" can therefore drift well away from that target without the equity curve showing any obvious seam. This isn't a bug -- it's an implicit modeling choice (static shares vs. continuously rebalanced target weight) that must be made explicit, and it usually has to match whatever the live strategy will actually do operationally.`,
    python: `import numpy as np
import pandas as pd

n_days = 120
price = 100 * (1.006 ** np.arange(n_days))   # price roughly doubles over the hold
book_value = 100_000

# fixed-share sizing: shares set ONCE at entry, never adjusted
entry_shares = (0.10 * book_value) / price[0]
fixed_share_exposure = entry_shares * price

# target-weight sizing: shares re-derived EVERY day to hold a constant 10% weight
rebalanced_exposure = 0.10 * book_value * np.ones(n_days)   # by construction, stays flat

df = pd.DataFrame({
    "day": np.arange(n_days),
    "fixed_share_exposure_pct": fixed_share_exposure / book_value * 100,
    "rebalanced_exposure_pct": rebalanced_exposure / book_value * 100,
})
print(df.iloc[[0, 60, -1]])
# fixed-share exposure drifts from 10% toward ~20% as price doubles;
# the rebalanced version stays pinned at 10% by construction -- same price path,
# two very different realized-leverage stories from the same backtest "logic"`,
    trap: `Reading "target 1x gross exposure" in a strategy's backtest spec and assuming the vectorized implementation enforces that continuously, when in fact it only set sizes once at entry -- the stated target and the realized exposure path can diverge for the entire length of every hold.`,
    followUp: `If you switch to continuous target-weight rebalancing to fix this, what NEW cost does the backtest now need to model that the static buy-and-hold version didn't have to account for at all?`,
  },
  {
    id: "qr-backtest-20261017-full-sample-normalization-leak",
    module: "backtest",
    title: "Standardizing a feature using the FULL-SAMPLE mean and std leaks the whole backtest's future into every single day",
    difficulty: "core",
    question: `A teammate z-scores a feature once, using feature.mean() and feature.std() computed over the ENTIRE backtest history, then runs the backtest. The backtest looks great. What's wrong with how that feature was built, and why does it specifically inflate performance rather than just being "slightly off"?`,
    thinking: `Z-scoring with the full-sample mean and standard deviation means that every single day's standardized value -- including day 1 -- is computed using statistics that incorporate every day up through the END of the backtest, years in the future relative to day 1. That's a direct lookahead: on day 1 of a real live deployment, you simply could not have known the mean and std of returns that hadn't happened yet. This isn't a subtle, small bias -- it specifically helps the backtest most around regime changes and extreme-tail periods, because the full-sample stats already "know" in advance how extreme the tails eventually get, letting the standardized feature calibrate itself to a future regime shift before that shift has happened. The correct approach is an EXPANDING (or rolling) window: at each date t, compute mean and std using only data up to and including t, so day 1's feature only ever sees day 1's information. The practical cost is that the feature is noisier and less well-calibrated early in the sample, when the expanding window is small -- but that noise is REAL, it's what you'd actually face live, and removing it artificially is exactly the bug.`,
    answer: `Full-sample normalization uses every day's data, including years in the future relative to the day being standardized, which is a direct lookahead -- you could never have known the full-sample mean and std on day 1 of a live deployment. It specifically inflates performance around regime changes and tail events, because the full-sample stats already "know" how extreme things eventually get. Fix it with an expanding (or trailing rolling) window so each day's z-score uses only data available up to that day, accepting that the feature will be noisier early on when the window is small.`,
    python: `import pandas as pd
import numpy as np

returns = pd.Series(np.random.default_rng(3).normal(0, 0.01, 1000))

# WRONG: full-sample stats are computed once using the entire series,
# so even row 0's z-score "knows" about row 999's value
leaky_zscore = (returns - returns.mean()) / returns.std()

# CORRECT: expanding window -- at each t, use only data up to and including t
expanding_mean = returns.expanding(min_periods=20).mean()
expanding_std = returns.expanding(min_periods=20).std()
honest_zscore = (returns - expanding_mean) / expanding_std
# the first 19 rows are NaN (not enough history yet) -- that's a real constraint,
# not a bug to paper over by borrowing statistics from the full sample`,
    trap: `Full-sample normalization is an easy accident because it reads like completely ordinary preprocessing -- feature = (feature - feature.mean()) / feature.std() -- with nothing in the syntax itself hinting that .mean() over the whole column reaches into the future relative to most of the rows it's applied to.`,
    followUp: `Switching from full-sample to an expanding window changes your Sharpe ratio from 2.1 to 1.3. Is that drop itself evidence the original backtest was wrong, or could an expanding window introduce its own distortion that also needs checking?`,
  },
  {
    id: "qr-backtest-20261018-futures-overnight-session-boundary",
    module: "backtest",
    title: "Futures overnight electronic session boundaries mismatching a signal computed on calendar-day bars",
    difficulty: "core",
    question: `Your equities backtest signal fires at midnight UTC, calendar-day aligned, and it works fine. You add a futures overlay (say, E-mini S&P) to the same backtest using the same midnight-aligned daily bars, and the futures leg's P&L looks subtly wrong around overnight moves. What's different about how a futures "trading day" is defined, and what breaks?`,
    thinking: `Equity markets have one clean session per calendar day (open to close, with the exchange simply closed overnight). Futures markets trade nearly 24 hours a day on electronic platforms, and exchanges define a futures "trading day" or "session" by a specific cutoff time that is NOT midnight -- CME's standard convention rolls the session around 5pm Central Time, so an overnight session beginning in the evening is grouped into the NEXT trading day's volume and OHLC bar, not the calendar day it physically occurred on. If your data vendor's daily bar for "March 3rd" is actually built on CME's 5pm-to-5pm session convention, but your signal and backtest loop treat that same bar as if it spans calendar midnight-to-midnight, you'll pair the wrong chunk of overnight price action with the wrong signal date -- an overnight move CME attributes to "Thursday's session" might get compared against your midnight-aligned "Wednesday" signal, or vice versa. This is the same root bug category as a timezone mismatch, but it isn't a timezone problem at all -- UTC offsets are irrelevant here; it's that "what calendar date does this bar belong to" is itself a session-definition choice the exchange makes, independent of clock time zones.`,
    answer: `CME-style futures sessions don't reset at midnight -- they roll over around 5pm Central, so a vendor's "daily bar for date D" already attributes several overnight hours to the NEXT session's date, not the calendar date they physically occurred in. Treating that bar as calendar midnight-to-midnight aligned, the way an equity daily bar legitimately is, misdates overnight futures moves relative to a midnight-aligned signal. The fix is confirming your futures data's actual session-boundary convention and aligning signal dates to IT, not to calendar midnight.`,
    python: `import pandas as pd

# a CME-style session: the bar labeled "2026-03-04" actually spans
# 2026-03-03 17:00 Central through 2026-03-04 16:00 Central, NOT midnight to midnight
futures_bars = pd.DataFrame({
    "session_date": pd.to_datetime(["2026-03-03", "2026-03-04"]),
    "session_start": pd.to_datetime(["2026-03-02 17:00", "2026-03-03 17:00"]),
    "session_end": pd.to_datetime(["2026-03-03 16:00", "2026-03-04 16:00"]),
    "close": [5120.0, 5135.5],
})

# a midnight-aligned equity signal date of 2026-03-03 overlaps only the LAST
# hour of the "2026-03-03" futures session, not the roughly 16 overnight hours
# that session also contains from the PRIOR calendar day -- the two "March 3rd"
# labels do not refer to the same window of real time at all
equity_signal_date = pd.Timestamp("2026-03-03")
matching_session = futures_bars[futures_bars["session_date"] == equity_signal_date]
print(matching_session[["session_start", "session_end"]])`,
    trap: `Assuming "daily bar" means the same thing across asset classes just because both vendors' files have one row per calendar date label -- the LABEL matching doesn't mean the underlying time window matches, and futures session conventions are exchange-specific, not a timezone fact you can look up once and reuse everywhere.`,
    followUp: `Your futures contract also has a quarterly roll (one contract expiring, the next becoming front-month). How does session-boundary misalignment interact with picking the wrong day to roll from one contract to the next?`,
  },
  {
    id: "qr-backtest-20261019-sqrt-impact-vs-flat-bps-cost-model",
    module: "backtest",
    title: "Square-root market impact vs a flat bps cost assumption at larger order sizes",
    difficulty: "hard",
    question: `Your backtest charges a flat 5 bps transaction cost on every trade regardless of size, and shows a strategy comfortably profitable at the position sizes you're planning to run live. A colleague warns the backtest is going to be too optimistic specifically at larger sizes. What's wrong with a flat-bps cost assumption, and what does a more realistic cost model look like?`,
    thinking: `A flat bps cost assumes transaction cost scales LINEARLY with trade size -- trade twice as many shares, pay exactly twice the cost -- which is roughly true for small orders relative to a name's typical daily volume, but breaks down for larger orders, where you consume more of the available liquidity at the best price and have to walk the order book, pushing your own average fill price away from where you started. The empirically-grounded alternative used across the industry is a square-root market impact model: cost scales roughly with the SQUARE ROOT of (order size / average daily volume), not linearly -- a 4x bigger order costs about 2x more per share, not 4x, but still meaningfully more per share than a small order, which a flat-bps model completely misses. A backtest charging flat bps at every size looks equally profitable whether you trade 1% of ADV or 20% of ADV, even though the real execution cost curve is strictly convex in size -- so a flat-bps backtest is specifically most wrong exactly where you're planning to actually trade: at meaningful size relative to the name's liquidity.`,
    answer: `Flat bps assumes cost scales linearly with trade size, which holds only for small orders relative to average daily volume; at larger sizes you consume more of the available liquidity and walk the book, so cost grows faster than linearly. The standard fix is a square-root market impact model, where cost scales with the square root of (order size / ADV) -- a 4x bigger order costs about 2x more per share, not 4x, but still strictly more per share than a small one. A flat-bps backtest looks equally profitable at 1% or 20% of ADV, which is specifically wrong at the larger sizes you're planning to actually trade.`,
    python: `import numpy as np

def flat_bps_cost(trade_value: np.ndarray, bps: float = 5.0) -> np.ndarray:
    return trade_value * (bps / 1e4)

def sqrt_impact_cost(shares: np.ndarray, adv: np.ndarray, price: np.ndarray,
                      impact_coef: float = 0.6) -> np.ndarray:
    # cost per share scales with sqrt(participation rate), not linearly with size
    participation = shares / adv
    cost_per_share_bps = impact_coef * np.sqrt(participation) * 1e4
    return shares * price * (cost_per_share_bps / 1e4)

shares = np.array([1_000, 10_000, 100_000])   # same name, growing order size
adv = np.full(3, 2_000_000.0)                  # 2M shares/day average volume
price = np.full(3, 50.0)

flat = flat_bps_cost(shares * price)
sqrt_model = sqrt_impact_cost(shares, adv, price)

print(flat)        # scales exactly linearly: 25, 250, 2500
print(sqrt_model)  # grows faster than linearly as participation rises`,
    trap: `Calibrating impact_coef once on a liquid, large-cap name and reusing the same coefficient across the whole universe -- market impact coefficients vary meaningfully by name liquidity and need their own calibration per liquidity bucket, not a single constant applied everywhere.`,
    followUp: `Your strategy trades the same signal across 500 names with very different average daily volumes. Does a single flat bps assumption misprice costs uniformly across that universe, or does it understate costs more for some names than others?`,
  },
  {
    id: "qr-backtest-20261020-mid-price-fills-understate-cost",
    module: "backtest",
    title: "Filling trades at the bid-ask midpoint silently understates cost even before any market-impact model",
    difficulty: "warmup",
    question: `Your backtest fills every trade at that bar's midpoint between bid and ask, reasoning that this is a fair, unbiased estimate of where you'd actually trade. A colleague says this alone, even before adding any market-impact model, already makes the backtest too optimistic. Why?`,
    thinking: `The midpoint between bid and ask is the price at which a trade could happen only if you were a passive liquidity provider getting picked off from both sides on average -- it's not a price available to someone who needs to actually transact NOW. A real market buy order crosses the spread and pays at least the ask; a real sell crosses and receives at best the bid. Filling at the mid silently assumes you capture half the bid-ask spread for free on every single trade, a real, systematic cost that exists even for a tiny order that moves nothing. This is easy to miss specifically because it doesn't look like a "missing cost model" the way skipping commissions obviously would -- the backtest has a price for every fill, it's just on the wrong side of the spread. The fix is filling buys at the ask and sells at the bid as the floor, before any size-dependent impact model gets added on top.`,
    answer: `The bid-ask midpoint is only a price a passive liquidity provider earns on average, never a price available to someone crossing the spread to trade immediately -- a market buy pays at least the ask, a market sell receives at best the bid. Filling at mid silently assumes you capture half the spread for free on every trade, a real systematic cost that exists even with zero market impact. It's easy to miss because the backtest has a plausible-looking fill price for every trade -- it's simply on the wrong side of the spread. Fix: fill buys at the ask and sells at the bid as the baseline cost, before layering any size-dependent impact model on top.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "bid": [100.00, 100.05, 99.98],
    "ask": [100.04, 100.09, 100.02],
})
bars["mid"] = (bars["bid"] + bars["ask"]) / 2

# WRONG: filling every trade at mid assumes you capture half the spread for
# free, on both buys AND sells, which is never actually available to a
# liquidity TAKER who needs the trade to happen now
buy_fill_mid = bars["mid"]

# CORRECT baseline: cross the spread -- buys pay the ask, sells receive the bid
buy_fill_real = bars["ask"]
sell_fill_real = bars["bid"]

spread_cost_per_share = buy_fill_real - buy_fill_mid
print(spread_cost_per_share)
# half the bid-ask spread, on every single trade -- a real cost the mid-price
# backtest never charges, with zero market impact involved at all`,
    trap: `Treating "I don't have a sophisticated market-impact model yet, so my backtest is at least conservative in the meantime" as true by default -- filling at mid is actually the opposite of conservative; it's already overstating performance before any impact model is even added.`,
    followUp: `For a very liquid, tight-spread name the mid-vs-touch gap is tiny; for an illiquid small-cap it can be a large fraction of expected profit per trade. Does that mean this specific cost matters more or less for a strategy's overall backtest-vs-live accuracy as it trades less liquid names?`,
  },
  {
    id: "qr-backtest-20261021-same-day-order-sequencing-margin",
    module: "backtest",
    title: "A vectorized backtest that doesn't sequence same-day buys and sells can show a phantom margin breach that would never happen live",
    difficulty: "hard",
    question: `Your backtest generates target weights each day and computes trades as the difference from yesterday's weights, applying all of them simultaneously via vectorized P&L. On days with both buys and sells, your logged "intraday peak gross exposure" sometimes exceeds your stated margin limit, even though the END-of-day weights are well within limits. Is that a real risk your live execution would also hit, or an artifact?`,
    thinking: `A vectorized, simultaneous-application backtest has no notion of ORDER within a day -- it just nets yesterday's weights against today's target in one step, so it can't distinguish "sell first, freeing up buying power, then buy" from "buy first, needing more buying power than you'll actually have until the sells also settle" from "both truly at once." Live, a disciplined execution sequence (or at minimum a broker's real-time margin check) would naturally sequence sells ahead of buys when raising cash is the point, or would reject an order that would breach the limit even transiently. The backtest's simultaneous-netting shortcut doesn't model that transient state at all: a "peak" computed mid-step in an un-ordered calculation isn't sampled at any timestamp that ever existed. The right question isn't whether the backtest shows a breach, it's whether YOUR ACTUAL execution sequence, in the order orders would really be submitted, would ever create one -- which means modeling sequencing explicitly, not trusting a number computed from an un-ordered net.`,
    answer: `It's an artifact, not a real risk, as long as live execution would sequence sells ahead of buys or the broker enforces per-order margin checks. A vectorized backtest nets yesterday's and today's weights in one simultaneous step with no notion of order, so a logged "intraday peak" computed from that net is a number that never corresponds to an actual point in time. Model the sequencing explicitly -- sells before buys -- if you want a margin check that reflects what would actually happen live.`,
    python: `import pandas as pd

yesterday = pd.Series({"AAA": 0.20, "BBB": -0.10, "CCC": 0.05})
today_target = pd.Series({"AAA": 0.05, "BBB": -0.25, "CCC": 0.20})

trades = today_target - yesterday   # sell AAA, sell more BBB, buy CCC

# naive "simultaneous net" view -- no concept of order at all
naive_peak_gross = (yesterday.abs() + trades.abs()).sum()
print("naive (meaningless) peak gross:", round(naive_peak_gross, 2))

# sequenced view: sells execute first, freeing capacity, THEN buys use it
sells = trades[trades < 0]
buys = trades[trades > 0]
after_sells = yesterday + sells.reindex(yesterday.index, fill_value=0)
after_buys = after_sells + buys.reindex(yesterday.index, fill_value=0)

print("gross after sells:", round(after_sells.abs().sum(), 2))
print("gross after buys: ", round(after_buys.abs().sum(), 2))
# the sequenced peak never exceeds the max of the two real snapshots that
# would actually occur -- the naive number overstates a risk that never existed`,
    trap: `Treating a simultaneous-netting backtest's intermediate numbers as if they were sampled at a real point in time -- anything computed "mid-step" in an un-ordered vectorized calculation doesn't correspond to a timestamp that ever existed, so it isn't evidence of a real intraday risk.`,
    followUp: `What if your rebalance genuinely does sometimes require buying BEFORE you have the cash from a sell that hasn't settled -- because of real T+1 or T+2 settlement lag, not execution sequencing choices? Does sells-first sequencing fix that, or is it a separate problem your backtest also needs to model?`,
  },
  {
    id: "qr-backtest-20261022-queue-position-fill-assumption",
    module: "backtest",
    title: "A vectorized backtest assumes any resting limit order at the best price gets filled -- ignoring queue position",
    difficulty: "hard",
    question: `Your backtest places a passive limit order at the best bid every time your signal says to buy, and assumes it fills whenever the market trades at that price afterward. Live, the same strategy fills far less often than the backtest predicts. What assumption is the backtest making that live trading doesn't grant you for free?`,
    thinking: `Being resting at the best price is necessary for a passive fill but nowhere close to sufficient -- exchanges match orders in price-time priority, so when a trade occurs at that price level, everyone who was already resting there ahead of you in the queue gets filled first, and you only get filled once enough volume trades through to work past your queue position. A backtest that just checks "did price touch my limit price" is implicitly assuming you were first in line every single time, which is the best possible case, not a typical one. This bias is systematically worse for a strategy that trades on the same signal many other participants can also see (everyone's limit order shows up at the best price at roughly the same moment, so you're fighting over the front of a crowded queue), and it's worst of all at a price level that only trades a thin amount before moving away, since your fill probability for a given queue position scales with how much volume actually clears at that price while you're resting there. The fix at the backtest level is some fill-probability model -- scaling your assumed fill rate by trade volume at that price level relative to a typical queue depth, or more precisely modeling your position in queue from order arrival time -- rather than a binary "price touched my limit, so I'm filled."`,
    answer: `Resting at the best price is necessary but not sufficient for a passive fill -- exchanges fill in price-time priority, so anyone already in the queue ahead of you gets matched first, and your fill depends on enough volume trading through to clear your queue position. A backtest that treats "price touched my limit" as an automatic fill is implicitly assuming you were always first in line, which systematically overstates fill rates, especially on signals other participants can also see and act on at the same moment.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1000

# volume that trades at the limit price after the order is placed, each period
volume_at_price = rng.exponential(scale=500, size=n)
# a rough stand-in for how much resting size was already ahead of you in queue
assumed_queue_ahead = rng.uniform(0, 1000, size=n)

# naive backtest: price touched the limit at all -> treated as a certain fill
naive_fill_rate = (volume_at_price > 0).mean()

# queue-aware: you only fill once volume traded exceeds what was ahead of you
queue_aware_fills = volume_at_price > assumed_queue_ahead
queue_aware_fill_rate = queue_aware_fills.mean()

print(round(naive_fill_rate, 3))        # near 1.0 -- "basically always fills"
print(round(queue_aware_fill_rate, 3))  # far lower -- matches the live shortfall`,
    trap: `Patching the gap with a single flat "fill probability" constant applied uniformly to every limit order -- real queue position depends on how crowded that specific price level is at that specific moment, which varies enormously by name, time of day, and how many other participants are chasing the same signal; a single constant just replaces one wrong assumption with a differently wrong one.`,
    followUp: `If you switch the strategy to join the queue earlier -- placing the limit order the moment the signal fires rather than waiting for price to first reach that level -- does that structurally improve your queue position, or does it just change which price level you're queued at?`,
  },
  {
    id: "qr-backtest-20261023-averaging-returns-vs-combining-dollar-pnl",
    module: "backtest",
    title: "Averaging two sub-strategies' daily percent returns isn't the same as combining their dollar P&L and dividing by total capital -- once capital allocation varies, the two diverge",
    difficulty: "warmup",
    question: `You run two sub-strategies, each with its own daily return series. A teammate proposes combining them into one portfolio return series with (return_A + return_B) / 2 every day. Another teammate insists you should instead sum daily dollar P&L across both and divide by total capital employed. When do these two approaches give the same answer, and when do they diverge?`,
    thinking: `The two methods are mathematically identical only in one specific case: both strategies hold equal, constant capital every single day, so a plain average of percent returns IS automatically capital-weighted. The moment either strategy's capital allocation changes day to day -- one scales up after a good month, one sits partly in cash, one gets more risk budget than the other -- a naive 50/50 return average silently assumes equal weighting that no longer reflects the actual dollars at risk, producing a combined series that doesn't correspond to any real P&L the firm could have actually earned running both together. The robust order of operations is always: combine DOLLAR P&L first (which is genuinely additive, unlike percent returns), THEN divide by the actual total capital deployed that day to get a combined percent return as the very last step, not the first.`,
    answer: `Averaging percent returns and combining dollar P&L agree only when both sub-strategies hold equal, constant capital every day -- in that one case a plain average IS the capital-weighted average. Once either strategy's capital allocation varies over time, the naive average silently assumes a weighting that no longer matches reality, and the two methods diverge. Dollar P&L is the quantity that's actually additive; always sum dollar P&L across sub-strategies first, then divide by the true total capital deployed that day to get the combined return, rather than averaging percent returns as the first step.`,
    python: `import pandas as pd

dates = pd.date_range("2026-10-01", periods=4, freq="B")

ret_a = pd.Series([0.02, -0.01, 0.015, 0.00], index=dates)
ret_b = pd.Series([-0.01, 0.03, -0.02, 0.01], index=dates)

# capital deployed by each sub-strategy varies day to day -- NOT 50/50 and NOT constant
cap_a = pd.Series([1_000_000, 1_000_000, 1_500_000, 1_500_000], index=dates)
cap_b = pd.Series([3_000_000, 3_000_000, 1_000_000, 1_000_000], index=dates)

naive_combined_return = (ret_a + ret_b) / 2   # ignores capital weights entirely

pnl_a = ret_a * cap_a
pnl_b = ret_b * cap_b
total_pnl = pnl_a + pnl_b
total_capital = cap_a + cap_b
correct_combined_return = total_pnl / total_capital   # genuinely capital-weighted

print(naive_combined_return.round(4).tolist())
print(correct_combined_return.round(4).tolist())
# the two series disagree on every day where cap_a and cap_b aren't in a 1:1 ratio`,
    trap: `Assuming percent returns "just add" or "just average" because that matches the intuitive mental model from a single strategy's own time series -- percent return is a per-dollar-normalized ratio, not a conserved quantity, and only dollar P&L is actually additive across different capital bases.`,
    followUp: `If one sub-strategy is leveraged -- the capital it deploys in the market exceeds the actual cash or margin posted against it -- which capital figure belongs in the denominator of the combined return: capital deployed, capital posted, or something else entirely?`,
  },
  {
    id: "qr-backtest-20261024-earnings-day-realized-vol-sizing-lookahead",
    module: "backtest",
    title: "Sizing an earnings-day volatility trade off that same day's REALIZED move is a lookahead -- the move isn't known until after the session closes",
    difficulty: "hard",
    question: `A backtest sizes an earnings-day straddle position as a function of how large the stock's move ended up being that day -- bigger realized move, bigger position -- and shows a suspiciously great Sharpe. What's wrong with the sizing logic?`,
    thinking: `Position size has to be a decision made with only PAST information, and "how big did today's move end up being" is only knowable once today is already over -- using it to size today's OWN trade is mathematically no different from any other same-bar lookahead, just dressed up in volatility language instead of return language. The backtest is implicitly letting the strategy peek at the outcome it's trying to size for, which inflates Sharpe exactly the way any lookahead does: by occasionally sizing up right before the big moves it "knew" were coming and sizing down right before the quiet ones. The fix is to size off information available strictly BEFORE the session starts -- the options market's own implied volatility for that expiry, or a model of historical earnings-day move magnitude for that name -- never off any realized quantity computed from the same session the trade is placed in.`,
    answer: `Sizing today's trade off today's own realized move is a same-bar lookahead with volatility language instead of return language -- the move's magnitude is only known after the session ends, so a backtest using it to size that session's position is covertly letting the strategy see the outcome before placing the bet, which inflates the measured Sharpe. Size instead off pre-trade information: the options market's implied volatility for that expiry, or a historical model of that name's typical earnings-day move, fixed before the session opens.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 500
realized_move = rng.normal(0, 0.04, n)          # the day's ACTUAL move, only known after close
implied_vol_pretrade = np.abs(realized_move) * 0.9 + rng.normal(0, 0.005, n)  # known BEFORE open

# WRONG: sizing scales with the realized move itself -- a lookahead
size_wrong = np.abs(realized_move)
pnl_wrong = size_wrong * np.abs(realized_move)   # position correlates with the outcome by construction
print(round(np.mean(pnl_wrong) / np.std(pnl_wrong) * np.sqrt(252), 2))   # unrealistically high Sharpe

# RIGHT: sizing uses only pre-trade implied vol, known before the session's own move happens
size_right = implied_vol_pretrade
pnl_right = size_right * realized_move * np.sign(rng.normal(0, 1, n))   # no outcome peeking
print(round(np.mean(pnl_right) / np.std(pnl_right) * np.sqrt(252), 2))  # a believable Sharpe, no leak`,
    trap: `Reasoning that volatility isn't a "price" or a "return" so the usual shift(1) discipline doesn't obviously apply -- any quantity that literally cannot be computed until after the session closes is future information, whatever units it's expressed in.`,
    followUp: `If the strategy instead sizes off YESTERDAY's realized move (not today's), is that automatically clean, or does using a single day's trailing realized vol as a proxy for today's implied vol introduce a different, smaller bias of its own?`,
  },
  {
    id: "qr-backtest-20261025-first-row-nan-from-pct-change",
    module: "backtest",
    title: "The leading NaN from pct_change() at the start of a backtest panel: drop it or fill it with zero?",
    difficulty: "warmup",
    question: `You compute daily returns with pct_change() on a price panel and feed it straight into a vectorized backtest. The very first row of your P&L series comes out as NaN, and a teammate suggests just filling it with fillna(0) so the sum() doesn't propagate NaN through later aggregation. Is that the right fix?`,
    thinking: `pct_change() on the very first row has no prior price to compare against, so NaN there is not missing data in the sense of a vendor gap -- it is structurally correct, since there IS no return for a day with no preceding price in the panel. fillna(0) would silently assert that the strategy earned exactly zero return on day one, which is a specific, wrong claim rather than an honest "undefined." The right fix is almost always to simply DROP that first row (or the first N rows, if several symbols have different start dates) before computing cumulative P&L, rather than inventing a return value for a day the strategy was never actually exposed to the market during.`,
    answer: `No -- the NaN on day one isn't a data gap, it's structurally correct: there's no prior price to compute a return against, so there IS no return that day. fillna(0) replaces "undefined" with a specific, false claim that the strategy earned exactly zero that day, which quietly understates volatility and can shift metrics like Sharpe. Drop the leading NaN row(s) before computing cumulative P&L instead of filling them.`,
    python: `import pandas as pd
import numpy as np

prices = pd.DataFrame({
    "AAPL": [227.0, 229.5, 228.0],
    "NFLX": [np.nan, 410.0, 415.0],   # this name only starts trading on day 2
})

returns = prices.pct_change()
print(returns)
#        AAPL      NFLX
# 0       NaN       NaN
# 1  0.011013       NaN   <- NFLX's own leading NaN, for the same structural reason
# 2 -0.006536  0.012195

# WRONG: fillna(0) asserts a FALSE zero return for days the strategy had no price yet
wrong_pnl = returns.fillna(0).mean(axis=1)
print(wrong_pnl.tolist())   # day 0 shows up as a real 0.0% return, not "no data"

# RIGHT: drop rows where every name still lacks a valid return -- don't manufacture a
# return value for a day the strategy wasn't actually exposed to the market
right_pnl = returns.dropna(how="all").mean(axis=1, skipna=True)
print(right_pnl.tolist())`,
    trap: `Reaching for fillna(0) as a generic "make the NaNs go away" habit without asking whether zero is actually the economically correct value for that NaN -- it's correct for a day the position was flat with no exposure, and actively wrong for a day the return is simply undefined.`,
    followUp: `If a name joins the universe mid-backtest (an IPO), should its pre-listing rows be dropped from the panel entirely, or kept as NaN and excluded from the per-day aggregation -- and does that choice affect how you compute portfolio-level turnover on the day it first enters?`,
  },
  {
    id: "qr-backtest-20261026-cost-model-lookahead",
    module: "backtest",
    title: "A same-day end-of-day average spread is a cost-side lookahead, not just a signal-side one",
    difficulty: "hard",
    question: `Your vectorized backtest computes today's trade cost as half of today's closing bid-ask spread times trade size. A teammate points out the spread column in your data was actually computed as an end-of-day AVERAGE spread observed over the full trading session. What's wrong with using it as today's cost estimate, and does it matter?`,
    thinking: `The usual lookahead bug people check for is about the signal or the price -- did you trade on information you wouldn't have had yet. This is the same category of bug hiding on the cost side, which gets checked far less often. An end-of-day average spread is computed using the entire day's trading, including the afternoon, which means it is only fully known after the close -- if your trade is assumed to execute intraday, you are pricing its cost using information from later in that same session, including the close itself. The size of the error depends on how much the spread varies intraday: a name with a stable, tight spread all day barely cares; a name whose spread blows out only in the final minutes will have its true execution cost badly understated by the full-day average, especially for a strategy whose trading activity clusters right when spreads are at their worst. Cost-side lookahead doesn't just make the backtest a little optimistic the way signal lookahead does -- it can make an orthogonally-timed execution strategy look fine purely because the bug conveniently averages away the exact intraday period where it would have mattered.`,
    answer: `Using the full-day average spread as your cost estimate is itself a lookahead, just on the cost side instead of the signal side: that average isn't fully known until the session closes, so a trade assumed to execute earlier in the day is priced using cost information from later in that same day. It matters most for names or strategies whose trading activity clusters at times when the spread is wide, where a smoothed full-day average will understate the true cost paid at execution. Use a spread estimate that was actually available at your assumed execution time -- e.g. the prior day's average, or an intraday snapshot at the specific execution timestamp -- not a same-day aggregate.`,
    python: `import pandas as pd
import numpy as np

dates = pd.bdate_range("2024-01-01", periods=10)
rng = np.random.default_rng(1)
# full-day average spread, only knowable after the session closes
eod_avg_spread_bps = pd.Series(rng.uniform(5, 15, len(dates)), index=dates)
trade_notional = pd.Series(rng.uniform(1e5, 5e5, len(dates)), index=dates)

# WRONG: pricing today's assumed-at-the-open trade with a spread estimate
# that wasn't actually complete until today's close
cost_wrong = trade_notional * (eod_avg_spread_bps / 1e4) / 2

# RIGHT: price today's trade with the PRIOR day's spread estimate -- information
# that was genuinely available before today's trade was ever placed
cost_right = trade_notional * (eod_avg_spread_bps.shift(1) / 1e4) / 2
print(cost_wrong.sum(), cost_right.sum())
print(cost_right.isna().sum(), "warm-up day with no prior spread estimate yet")`,
    trap: `Treating a cost lookahead as a smaller sin than a signal lookahead because it only affects the backtest's cost line, not its alpha line -- a biased cost estimate can flip which of two strategies LOOKS more profitable net of costs, which is exactly the number a backtest exists to get right.`,
    followUp: `If your execution actually happens throughout the day on a schedule, is using even yesterday's spread estimate still defensible, or does the averaging mismatch need a finer intraday cost model?`,
  },
  {
    id: "qr-backtest-20261027-volatility-drag-cagr-vs-arithmetic-mean",
    module: "backtest",
    title: "Chaining daily returns multiplicatively for CAGR vs averaging them arithmetically: why the arithmetic mean overstates true compounded growth",
    difficulty: "warmup",
    question: `A strategy's daily returns average +0.05% with a standard deviation of 1.5%. A junior analyst multiplies 0.05% by 252 and reports an annualized return of 12.6%. What's wrong with that, and what should the actual annualized return look like?`,
    thinking: `Returns compound multiplicatively -- total growth is the product of (1+r_t) across days, not the sum -- so the true annualized growth rate is a geometric mean, and the geometric mean of any series with nonzero variance is strictly less than its arithmetic mean by Jensen's inequality. The gap, sometimes called volatility drag, is well approximated by half the variance of the return series: geometric is about arithmetic minus variance/2. The junior analyst's shortcut ignores this entirely and always overstates the true compounded annual growth rate, and the overstatement gets worse the more volatile the strategy is -- two strategies with identical average daily returns but different volatility will compound to very different actual terminal wealth.`,
    answer: `Returns compound multiplicatively, so annualizing requires a geometric mean, not the arithmetic mean times 252. The geometric mean is always below the arithmetic mean whenever returns have variance -- the gap, called volatility drag, is approximately half the annualized variance. Here daily variance is 0.015 squared, annualized to about 5.7%, so the drag is roughly 2.8 percentage points: true CAGR is closer to 9.8%, not the naive 12.6%. The higher the strategy's volatility, the bigger this gap gets, even with the same average daily return.`,
    python: `import numpy as np

mean_daily, std_daily, n_days = 0.0005, 0.015, 252

# WRONG: treats daily returns as additive -- ignores compounding entirely
naive_annualized = mean_daily * n_days
print(round(naive_annualized, 4))  # 0.126 -- overstates true growth

# RIGHT: simulate many daily-return paths and compound them MULTIPLICATIVELY,
# then look at the actual distribution of annualized (geometric) growth
rng = np.random.default_rng(0)
paths = rng.normal(mean_daily, std_daily, size=(20000, n_days))
terminal_wealth = np.prod(1 + paths, axis=1)
cagr = terminal_wealth - 1   # one year of compounding, so no extra exponent needed
print(round(cagr.mean(), 4))  # noticeably below the naive 0.126

# the analytic approximation confirms it without simulation:
approx_cagr = mean_daily * n_days - 0.5 * (std_daily ** 2) * n_days
print(round(approx_cagr, 4))  # ~0.098 -- matches the simulated mean closely`,
    trap: `Reporting an annualized return by scaling the arithmetic daily mean linearly -- it's the most common way a backtest's headline return number ends up systematically too rosy, and it gets worse exactly for the higher-volatility strategies where getting this right matters most.`,
    followUp: `If two strategies have the same CAGR but very different volatility, which one actually compounded a higher TOTAL arithmetic sum of daily returns, and why doesn't that matter to an investor?`,
  },
  {
    id: "qr-backtest-20261028-sizing-off-equity-with-unrealized-pnl-reflexivity",
    module: "backtest",
    title:
      "Sizing positions off current account equity (including unrealized P&L) makes a backtest compound its own wins and losses into future bet size -- realistic for a live fund, but easy to get backwards when comparing two backtests",
    difficulty: "hard",
    question: `Two versions of the same vol-targeting backtest produce different Sharpe ratios on identical signals and identical price data. One sizes every day's trade off a FIXED initial capital base; the other sizes off CURRENT equity, which includes whatever unrealized gains or losses have accumulated so far. Why do these diverge, and which one actually matches how a real fund operates?`,
    thinking: `Sizing off current (mark-to-market) equity means the strategy is implicitly compounding: after a run of gains, equity is higher, so the same target volatility translates into a LARGER dollar position next period, which amplifies further gains (and, symmetrically, further losses after a drawdown) -- this reflexivity of equity-based sizing is exactly how a real fund's NAV actually works, since you genuinely do have more (or less) capital to deploy after gains (or losses). Sizing off a fixed initial capital base instead keeps bet size constant in dollar terms throughout the backtest regardless of path -- simpler, and it strips out the compounding feedback loop entirely, but it no longer matches how an actual trading account behaves, and in particular it will UNDERSTATE both the upside of a winning stretch and the downside of a losing one relative to live compounding reality. Neither is "wrong" in isolation, but they answer different questions: equity-based sizing estimates what the strategy would have actually delivered as a compounding P&L stream (the number that matters for reporting live-comparable performance), while fixed-capital sizing isolates the SIGNAL's quality independent of the path-dependent compounding effect (useful for comparing signal variants on a level playing field, since one variant getting luckier early and therefore sizing bigger later isn't actually about signal quality). Mixing the two mental models -- reporting a fixed-capital Sharpe but implying it represents compounding live returns -- is the actual bug.`,
    answer: `They diverge because equity-based sizing creates a feedback loop: a gain increases equity, which increases the next period's dollar position size at the same target vol, amplifying subsequent gains (and symmetrically, losses), while fixed-capital sizing holds dollar bet size constant regardless of path and has no such compounding. Equity-based sizing is the one that matches how a real fund actually operates, since live capital genuinely changes with P&L. Fixed-capital sizing is still useful, but for a different purpose: isolating signal quality from path-dependent compounding when comparing two signal variants, not for estimating realistic live performance.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
daily_returns_of_signal = pd.Series(rng.normal(0.0004, 0.01, 500))
target_vol_dollars_at_start = 100.0
initial_capital = 10_000.0

# FIXED-CAPITAL sizing: dollar position size never changes, so each day's P&L
# is just that day's return times the SAME fixed dollar amount every time
fixed_pnl = daily_returns_of_signal * target_vol_dollars_at_start
fixed_equity = initial_capital + fixed_pnl.cumsum()

# EQUITY-BASED sizing: today's position size scales with YESTERDAY's equity --
# this is the feedback loop. a gain yesterday means a bigger bet today.
equity = [initial_capital]
for r in daily_returns_of_signal:
    position_size = target_vol_dollars_at_start * (equity[-1] / initial_capital)
    equity.append(equity[-1] + r * position_size)
equity_based = pd.Series(equity[1:])

print(round(fixed_equity.iloc[-1], 0), round(equity_based.iloc[-1], 0))
# the two diverge further apart the longer the run, purely from the sizing
# mechanism -- on IDENTICAL underlying signal returns`,
    trap: `Reporting an equity-compounded backtest Sharpe as if it measures pure signal quality when comparing two different signal variants -- a variant that happened to get lucky early sizes up and compounds further gains, making it look better for reasons that have nothing to do with which signal is actually more predictive.`,
    followUp: `If the equity-based version hits a severe early drawdown, its dollar bet size shrinks for the rest of the backtest -- does that make its reported Sharpe over the full period more or less comparable to a strategy that never had an early drawdown at all?`,
  },
  {
    id: "qr-backtest-20261029-omitting-regulatory-transaction-fees",
    module: "backtest",
    title:
      "A bps-of-notional cost model that forgets small fixed regulatory fees (SEC Section 31 fee, FINRA TAF) understates costs most at high turnover, exactly where the omission matters most",
    difficulty: "warmup",
    question: `Your backtest charges 2 bps of notional per trade to approximate commissions and spread, calibrated against your broker's statement. Live trading comes in a few bps worse per round-trip than the backtest predicted, and the gap is worse for your highest-turnover names. What's a commonly-missed cost category, and why does it hit high-turnover names hardest?`,
    thinking: `Beyond commission and spread, US equity trading carries small regulatory pass-through fees that are easy to leave out of a simple cost model because they're individually tiny: the SEC Section 31 fee (charged on sells, a few dollars per million dollars of notional) and FINRA's Trading Activity Fee, or TAF (charged per share on sells, also tiny per share). Neither scales cleanly with the same bps-of-notional basis the rest of your cost model assumes, and both apply per trade regardless of how small that trade is -- so they behave more like a small near-fixed cost per round-trip than a clean bps rate. Because they're charged per trade or per share rather than scaling down with trade size, a strategy that round-trips the same dollar amount through MANY small trades (high turnover) pays this near-fixed fee many more times than a strategy holding the same capital in fewer, larger trades. The aggregate drag from these fees therefore scales roughly with TURNOVER, not with total capital -- exactly why a flat bps approximation calibrated at one turnover level understates cost specifically on your highest-turnover names once turnover rises above that calibration level.`,
    answer: `The regulatory pass-through fees (SEC Section 31 fee on sells, FINRA's Trading Activity Fee on sells) are individually tiny and easy to leave out of a simple bps-of-notional model, but they're charged per trade or per share rather than scaling cleanly with a bps rate, so they behave like a small near-fixed cost per round-trip. Their aggregate drag scales with how many times you trade -- with turnover -- not with total capital, so a flat bps model calibrated at one turnover level understates cost specifically on your highest-turnover names once turnover rises above that calibration level.`,
    python: `sec_fee_per_million_notional = 8.00    # SEC Section 31 fee, sells only, dollars per $1M notional (illustrative rate)
finra_taf_per_share = 0.000166          # FINRA TAF, sells only, dollars per share (illustrative rate)

def regulatory_fee(notional: float, shares: int, side: str) -> float:
    if side != "sell":
        return 0.0   # both fees apply only to the sell leg of a round-trip
    return (notional / 1_000_000) * sec_fee_per_million_notional + shares * finra_taf_per_share

# a strategy that round-trips $1M of capital through 1 big trade vs 20 small ones
one_big_trade = regulatory_fee(notional=1_000_000, shares=10_000, side="sell")
twenty_small_trades = sum(
    regulatory_fee(notional=50_000, shares=500, side="sell") for _ in range(20)
)

print(round(one_big_trade, 2), round(twenty_small_trades, 2))
# the 20-small-trade version pays roughly the same SEC fee (scales with total
# notional) but a much larger aggregate TAF, since TAF is per-share and per-trade,
# not proportional to how the same total notional got sliced up`,
    trap: `Assuming a bps-of-notional cost model calibrated against a recent broker statement will keep tracking live costs accurately if the strategy's turnover changes -- a model fit at one turnover level silently breaks its own calibration once turnover moves, because these fees don't scale the same way commission/spread does.`,
    followUp: `If your broker's statement bundles all fees into one blended "all-in cost per share" number, how would you separate out the turnover-scaling regulatory-fee component from the notional-scaling commission/spread component using just the trade-level data you already have?`,
  },
  {
    id: "qr-backtest-20261030-stale-constant-risk-free-rate-sharpe",
    module: "backtest",
    title:
      "Hardcoding one risk-free rate constant across a 10-year backtest biases Sharpe differently in 2008-2015 than in 2022-2024",
    difficulty: "core",
    question: `Your backtest spans 2015 through 2025 and computes Sharpe as (mean excess return) / (vol), using a hardcoded risk_free_rate = 0.02 for every single day. Rates were near zero for most of that window and above 5% by the end. What exactly is wrong with the resulting Sharpe series, and is the bias the same sign throughout?`,
    thinking: `Sharpe is built on EXCESS return specifically because it's meant to measure compensation for risk beyond what you'd get doing nothing -- so the risk-free input isn't a formality, it directly shifts the numerator every period. A single constant can't be right everywhere in a decade that included near-zero rates and a rate-hiking cycle to 5%+: during 2015-2021 when actual short rates sat near 0-1%, using 0.02 UNDERSTATES your true excess return and therefore understates Sharpe a little in that stretch; during 2022-2024 when actual short rates ran 4-5%+, that same 0.02 constant OVERSTATES excess return and Sharpe in that stretch, because you're not actually subtracting enough of what a risk-free T-bill would have paid. So the bias isn't just present, it flips sign across the sample -- which is worse than a uniform bias, because it specifically distorts any time-varying comparison, like claiming performance "held up better" in the high-rate period than it actually did net of what cash alone was earning by then. The fix is mechanical: pull an actual time-varying risk-free series (3-month T-bill, e.g. FRED's DGS3MO or DTB3) matched to each date, not a single remembered number.`,
    answer: `A constant risk-free rate can't match a decade that moved from near-zero to 5%+, so the bias isn't just present, it flips sign: Sharpe is understated in the near-zero-rate years (you're subtracting too much) and overstated in the high-rate years (you're subtracting too little), making the strategy look relatively stronger in the recent high-rate period than it truly was net of what cash was actually paying by then. Fix by joining an actual time-varying risk-free series (e.g., 3-month T-bill) onto each date rather than hardcoding one number across the whole backtest.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2015-01-01", "2025-01-01", freq="YE")
true_rf = pd.Series([0.001, 0.004, 0.009, 0.019, 0.015, 0.0005, 0.0003, 0.002, 0.03, 0.048], index=dates)
strategy_return = pd.Series(np.full(len(dates), 0.06), index=dates)  # flat 6%/yr for illustration

constant_rf = 0.02
sharpe_wrong = (strategy_return - constant_rf) / strategy_return.std()
sharpe_right = (strategy_return - true_rf) / strategy_return.std()

compare = pd.DataFrame({"wrong": sharpe_wrong, "right": sharpe_right})
print(compare)
# wrong UNDERSTATES excess return in low-rate years (true_rf < 0.02)
# and OVERSTATES it once true_rf exceeds 0.02 near the end -- bias flips sign`,
    trap: `Treating the risk-free rate as a rounding-error-sized input not worth the plumbing to make time-varying, because "it's usually small relative to strategy returns" -- that's true in any single year, but across a decade spanning near-zero to 5%+ rates, the ERROR from using a constant is itself large enough to meaningfully distort year-over-year Sharpe comparisons.`,
    followUp: `If your strategy trades monthly and you only have an annual risk-free rate series, how would you convert it to a per-period rate for the Sharpe calculation -- simple division by 12, or a compounding conversion, and does the choice actually matter at these magnitudes?`,
  },
  {
    id: "qr-backtest-20261031-shared-rng-seed-conflates-signal-and-cost-randomness",
    module: "backtest",
    title: "Using one shared random seed for synthetic signal noise and a stochastic cost model makes it impossible to tell which one drove a result",
    difficulty: "core",
    question: `You're stress-testing a strategy by adding simulated noise to a synthetic signal AND running a stochastic fill/slippage model in the same backtest, both drawing from np.random.default_rng(42). A colleague says this setup can't actually isolate how much of your Sharpe degradation comes from signal noise versus execution cost randomness. Why not, and how would you fix it?`,
    thinking: `Using the same RNG stream for two conceptually independent sources of randomness means every draw the signal-noise generator makes also advances the state that the cost model is about to consume next (or vice versa, depending on call order), so changing one component's noise parameters changes which random numbers the OTHER component happens to draw too -- the two are coupled through shared state, not independent in the statistical sense you actually want when trying to attribute a result to one cause or the other. This defeats the entire point of a controlled stress test: if you dial up signal noise and the Sharpe drops, you can't know whether that's because signal noise genuinely hurts, or because dialing it up changed how many draws were consumed before the cost model's turn, shifting ITS realized draws to a different, unluckier stretch of the same underlying stream purely as a side effect. The fix is trivial once named: give each independent randomness source its OWN seeded RNG instance, so changing one component's parameters never perturbs the other's draws at all.`,
    answer: `A shared RNG stream couples the two sources of randomness through state, not just through outcomes -- consuming a draw for signal noise shifts which draws the cost model gets next, so changing one component's settings can change the other's realized randomness purely as a side effect of call order, not because of any real interaction. That makes it impossible to attribute a Sharpe change to one cause versus the other. The fix is giving each independent randomness source its own separately seeded RNG instance, so varying one component's parameters never perturbs the other's draws.`,
    python: `import numpy as np

# BAD: one shared RNG feeds both signal noise and cost-model randomness
shared_rng = np.random.default_rng(42)
signal_noise = shared_rng.normal(0, 0.01, 5)      # consumes draws 1-5 from the stream
cost_draws = shared_rng.uniform(0, 1, 5)          # consumes draws 6-10 -- depends on signal_noise's size!

# change signal noise to use 6 draws instead of 5, and EVERY cost draw shifts, with no real link between them
shared_rng2 = np.random.default_rng(42)
signal_noise_v2 = shared_rng2.normal(0, 0.01, 6)  # one extra draw
cost_draws_v2 = shared_rng2.uniform(0, 1, 5)       # now pulls different numbers than cost_draws did
print(np.array_equal(cost_draws, cost_draws_v2))  # False -- a change to signal noise silently moved cost draws

# GOOD: separately seeded RNGs -- changing one source never touches the other's draws
signal_rng = np.random.default_rng(42)
cost_rng = np.random.default_rng(43)
signal_noise_fixed = signal_rng.normal(0, 0.01, 6)
cost_draws_fixed = cost_rng.uniform(0, 1, 5)
cost_draws_fixed_v2 = np.random.default_rng(43).uniform(0, 1, 5)
print(np.array_equal(cost_draws_fixed, cost_draws_fixed_v2))  # True -- unaffected by the signal change`,
    trap: `Assuming a fixed seed is enough for reproducibility and controlled comparison -- a fixed seed makes a SINGLE run reproducible, but a SHARED seed across unrelated randomness sources makes cross-run comparisons invalid whenever the call pattern changes at all.`,
    followUp: `If you need the overall stress test to still be fully reproducible end to end, how would you seed each component's RNG so the whole experiment is both reproducible AND has independent randomness sources?`,
  },
  {
    id: "qr-backtest-20261101-mtm-vs-realized-pnl-reconciliation",
    module: "backtest",
    title: "Mark-to-market P&L in a vectorized backtest vs realized lot-based P&L in the live book",
    difficulty: "core",
    question: `Your vectorized backtest computes daily P&L as yesterday's position times today's price change, summed across the book -- the standard approach. When you go live, the accounting system's reported daily P&L doesn't match your backtest's historical number for the same trades, even on days with no new signal and no bug you can find. Where might a real, structural mismatch come from, and is it actually a bug?`,
    thinking: `These are two different, both-correct ways of measuring "how did we do today," and conflating them is the actual bug, not either number individually. Your backtest's weight-times-return formula is pure mark-to-market: it answers "what is today's change in value of what we're currently holding," with no concept of which specific lot was bought when or at what price. A real accounting system also tracks REALIZED P&L, which only crystallizes when a position is actually closed, computed against a specific cost basis (FIFO, LIFO, or specific-lot, chosen by the account) -- so on a day you partially trim a position, the accounting system splits that day's economics into a realized piece (locked in against whichever lot's cost basis the method picks) and an unrealized piece, while your backtest just sees one blended mark-to-market number. The two agree over a position's full life but can differ day by day, and diverge further if the live book's lot-selection method doesn't match any assumption baked into your backtest, which usually has none at all since pure MTM accounting doesn't need to know about lots.`,
    answer: `Mark-to-market (weight times price change, what the backtest computes) and realized P&L (crystallized against a specific cost-basis lot when a position actually closes) are both legitimate but answer different questions, and can differ day-to-day even though they agree over a position's full life. The live accounting system's realized P&L depends on its lot-selection method (FIFO, LIFO, specific-lot), which the backtest's pure MTM formula has no concept of at all -- that's a reconciliation nuance to understand, not a bug to chase down and "fix."`,
    python: `import pandas as pd

# two lots bought on different days at different prices, one partial sale
lots = pd.DataFrame({
    "lot_id": ["L1", "L2"],
    "shares": [100, 100],
    "cost_basis": [50.0, 55.0],
})
prices = {"2024-01-15": 58.0, "2024-01-16": 59.0}

# backtest's MTM P&L on Jan 16: yesterday's TOTAL position times today's price change --
# no notion of which lot this belongs to, just the blended book
mtm_pnl_jan16 = 200 * (prices["2024-01-16"] - prices["2024-01-15"])
print(mtm_pnl_jan16)   # 200.0 -- one clean number, no lots involved

# live book sells 100 shares (half the position) on Jan 16 at 59 -- FIFO realizes against L1
realized_pnl = 100 * (59.0 - lots.loc[0, "cost_basis"])            # FIFO picks the OLDEST lot
unrealized_pnl_remaining = 100 * (59.0 - lots.loc[1, "cost_basis"])  # L2 still open
print(realized_pnl, unrealized_pnl_remaining)   # 900.0 realized, 400.0 still unrealized on L2
# the SUM (1300) differs from one day's mtm_pnl_jan16 by construction -- different questions`,
    trap: `Treating a mismatch between backtest MTM and live realized P&L as evidence of a bug in either system, and burning review time trying to force them to tie out day-by-day instead of checking whether you're comparing the right pair of numbers over the right window.`,
    followUp: `If you wanted your backtest to reproduce the live accounting system's exact realized-P&L timing, what lot-tracking state would you need to add that a pure weight-times-return formula doesn't carry at all?`,
  },
  {
    id: "qr-backtest-20261102-sizing-against-same-day-full-volume",
    module: "backtest",
    title: "Sizing a fill against today's FULL daily volume as a participation cap is a point-in-time violation, not just an approximation",
    difficulty: "warmup",
    question: `Your backtest caps each day's simulated fill at 10% of that day's total volume, a standard participation-rate constraint meant to keep fills realistic. The volume number you use is the day's final, full-session volume. What's wrong with using that number to decide how much of an order could have filled starting at, say, 10am that same day?`,
    thinking: `The full day's volume doesn't exist yet at 10am -- it's only known for certain after the session closes, so capping an order's fill at 10% of a number you couldn't have had in hand at the time you're claiming to trade is a genuine point-in-time violation, not merely an approximation error, even though it feels like a reasonable liquidity proxy rather than an explicit price or fundamental lookahead. The effect is usually optimistic: on a day where volume happens to be unusually high because of news that occurred intraday after your hypothetical 10am trade, your backtest lets that day's trade size scale up to 10% of a volume figure inflated by information from later the same day, overstating how much you actually could have safely gotten filled at the time. The fix mirrors every other PIT fix: use only volume information actually available at the time of the simulated trade, like trailing average daily volume or volume observed so far within that session, never the full, final tally of the day the trade occurs on.`,
    answer: `Full-day volume isn't known until the session closes, so using it to cap a fill earlier that same day feeds the backtest a number it couldn't have had yet -- a real point-in-time violation, not a harmless approximation. It tends to bias fills optimistically on days where volume spikes later from news the simulated trade couldn't have seen. Fix by capping participation against trailing average daily volume (e.g. 20-day ADV) or against volume actually observed so far in that session, never the full final-day total.`,
    python: `import pandas as pd

# a day where volume spikes AFTER a 10am trade, driven by intraday news
trailing_20d_adv = 1_000_000
full_day_volume = 4_500_000   # inflated by an afternoon news event
order_size = 300_000

# WRONG: capping against the full day's volume uses information not yet known at 10am
participation_cap_wrong = 0.10 * full_day_volume
fill_wrong = min(order_size, participation_cap_wrong)
print(fill_wrong)   # 300,000 -- fully filled, using a volume figure from later that same day

# RIGHT: cap against trailing average volume, known before the trade happens
participation_cap_right = 0.10 * trailing_20d_adv
fill_right = min(order_size, participation_cap_right)
print(fill_right)   # 100,000 -- a much more honest estimate of what was actually fillable at 10am`,
    trap: `Treating this as a minor smoothing choice ("full-day volume vs trailing average, both are just proxies for liquidity") rather than a strict information-timing violation -- the direction of the bias is systematic, optimistic on exactly the days liquidity assumptions matter most, not random noise that washes out.`,
    followUp: `If you switch to capping against volume observed so far in the session (a running intraday total) instead of a trailing multi-day average, does that fully fix the PIT violation, or does it introduce a different bias on the first few minutes of trading each day?`,
  },
  {
    id: "qr-backtest-20261103-continuous-futures-roll-return-gap",
    module: "backtest",
    title:
      "Computing daily returns straight across a naive stitched continuous futures series injects a fake one-day return on every roll date unless the series is back-adjusted for the roll gap",
    difficulty: "hard",
    question: `You build a "continuous" futures price series by simply concatenating the front-month contract's prices up to its roll date, then switching to the next contract's prices from that date forward -- no adjustment, just a straight splice. On each roll date, pct_change() shows an anomalously large return that has nothing to do with the market actually moving. What's happening, and how do you fix the series?`,
    thinking: `Two different futures contracts (the expiring front month and the new front month) are, at any given moment, two genuinely different instruments with their own prices, and they're very rarely priced exactly equal to each other on the roll date -- the gap between them reflects things like cost-of-carry, interest rates, and storage costs for the time remaining until each contract's own expiry, not a market move in the underlying. A naive splice computes a return as (new contract's price / old contract's price) minus one right at the seam, which measures the INTER-CONTRACT price gap, not any actual economic return an investor rolling their position would have realized -- someone who actually rolled captured the new contract's subsequent moves, not a free gain or loss equal to the gap itself. The standard fix is back-adjusting the entire pre-roll portion of the series by the gap at each roll date (either additively or by a ratio, called the Panama/ratio-adjustment method), shifting the old segment up or down so the series is continuous in LEVEL at the seam, preserving the true day-to-day returns on both sides without ever showing a fake jump.`,
    answer: `Two different contracts rarely trade at exactly the same price, so a naive splice's return at the roll date is really the gap between the expiring and new contract's prices (driven by cost-of-carry, not a market move) -- not a return anyone rolling their position would have actually realized. Fix by back-adjusting the series: shift the entire pre-roll segment up or down (additively, or by a ratio -- the Panama method) by exactly the gap size at each roll date, so the series is continuous in level across every seam and daily returns on both sides stay genuine.`,
    python: `import numpy as np

# front contract trades up to the roll date, then the series splices to the new contract
front_month = np.array([100.0, 101.0, 102.0])          # last 3 days before roll
next_month = np.array([99.0, 100.2, 101.5, 102.0])     # new contract from roll date onward (overlap day 0)

# WRONG: naive splice -- the seam's "return" is really just the inter-contract gap
naive_series = np.concatenate([front_month, next_month[1:]])   # 100,101,102,100.2,101.5,102
naive_returns = np.diff(naive_series) / naive_series[:-1]
print(np.round(naive_returns, 4))   # a large fake negative return right at the splice

# RIGHT: back-adjust the pre-roll segment by the gap observed on the overlap day
roll_gap_ratio = next_month[0] / front_month[-1]          # 99.0 / 102.0
adjusted_front = front_month * roll_gap_ratio              # shift old segment to match new level
adjusted_series = np.concatenate([adjusted_front, next_month[1:]])
adjusted_returns = np.diff(adjusted_series) / adjusted_series[:-1]
print(np.round(adjusted_returns, 4))   # continuous, no fake jump at the seam`,
    trap: `Checking the stitched series by eye and seeing it "looks continuous" in level right after the splice, without actually running pct_change() across the seam -- a single bad day is easy to miss visually on a multi-year chart but devastating to any return-based statistic computed over the series.`,
    followUp: `If you back-adjust the ENTIRE historical series every time a new roll happens (as the standard Panama method does), does that change price levels from years ago retroactively, and is that a problem for any downstream consumer that cached an earlier version of the series?`,
  },
  {
    id: "qr-backtest-20261104-double-counted-dividends",
    module: "backtest",
    title: "Double-counting dividends: reinvesting cash AND using total-return prices",
    difficulty: "core",
    question: `Your backtest holds a long position and, on each ex-dividend date, (1) credits the position's cash account with dividend_per_share times shares_held, simulating reinvestment, and separately (2) marks the position's value using a "total-return" price series that the data vendor already adjusts upward to reflect reinvested dividends. A teammate notices the backtest's realized return is suspiciously higher than a simple buy-and-hold check on the raw split-adjusted price series would suggest. What's the bug?`,
    thinking: `A total-return price series has ALREADY baked the economic effect of every historical dividend into the price level itself -- that's the entire point of the series, it answers "what would this one share be worth today if every dividend had been reinvested back into the stock at the time it was paid." If your backtest ALSO separately credits cash for the dividend and treats that cash as additional portfolio value, you're representing the same economic event twice: once as price appreciation baked into the mark, and again as a separate cash credit. The fix is to pick exactly one convention and stick to it everywhere downstream -- either mark positions using the total-return series and never touch cash for dividends at all (letting price appreciation represent the reinvestment), or mark positions using RAW price-return-only prices and handle dividends explicitly as discrete cash events, but never mix the two, because the mixing is precisely what manufactures free, fictitious return out of correctly-sourced data.`,
    answer: `The total-return price series already prices in dividend reinvestment as part of the series level itself, so separately crediting cash for the same dividend double-counts it -- once as price appreciation, once as a cash credit. Pick one convention consistently: either total-return prices with no separate dividend cash handling, or raw price-return prices with dividends booked explicitly as cash events, and never both on the same position.`,
    python: `import numpy as np
import pandas as pd

# a $100 stock pays a $2 dividend on day 2, then trades flat -- no other price movement
price_return_only = pd.Series([100.0, 100.0, 98.0, 98.0])          # vendor's RAW series: drops by the dividend
total_return_series = pd.Series([100.0, 100.0, 100.0, 100.0])      # vendor's TR series: dividend baked back in
shares = 10
dividend_per_share = 2.0
ex_div_day = 2

# WRONG: mark with the total-return series AND separately credit dividend cash
cash_wrong = np.zeros(4)
cash_wrong[ex_div_day:] = dividend_per_share * shares   # double counts the $2 already inside the TR price
portfolio_value_wrong = total_return_series * shares + cash_wrong
print(portfolio_value_wrong.tolist())   # [1000, 1000, 1020, 1020] -- $20 of return that never happened

# RIGHT: total-return price already IS the reinvested position -- no separate cash leg needed
portfolio_value_right = total_return_series * shares
print(portfolio_value_right.tolist())   # [1000, 1000, 1000, 1000] -- flat, correctly`,
    trap: `Seeing a vendor series literally named "total return" or "adjusted close" and assuming it's safe to layer a separate dividend cash-handling step on top for extra realism -- the name is telling you the adjustment is ALREADY done, not inviting you to do it again.`,
    followUp: `If instead your backtest marked positions with the RAW price-return series but forgot to add the dividend cash credit at all, would that under- or over-state returns, and by roughly how much over a multi-decade backtest on a high-dividend-yield stock?`,
  },
  {
    id: "qr-backtest-20261105-limit-order-touch-vs-fill-realism",
    module: "backtest",
    title: "A backtest that fills a limit order whenever the bar's range touches the limit price overstates fill rates -- touching a price isn't the same as trading through it with enough volume",
    difficulty: "core",
    question: `Your backtest places a limit buy order at a price inside a bar's high-low range and assumes it fills in full the moment the bar's low touches or crosses that price. Live execution on the same strategy fills noticeably less often, and the fills it does get come later than the backtest assumes. What's the gap between "the bar's range touched my limit price" and an actual fill, and how do you model it more realistically?`,
    thinking: `A resting limit order only fills when the market actually trades AT OR THROUGH that price with volume available to match against your order -- the bar's low touching your limit price only tells you the last traded price reached that level at SOME point during the bar, it says nothing about how much volume traded there, how many other resting orders were already queued ahead of yours at that exact price (time priority), or whether your size could have been absorbed before price moved away again. A backtest that fills 100% of size the instant the bar's range touches the limit implicitly assumes infinite available liquidity and zero queue position, especially unrealistic for a price level only briefly touched -- a quick wick down to your limit and back up means very little volume actually traded there, versus a price level the market spent real time grinding through. More realistic approaches require the limit price to be strictly INSIDE the bar (not just equal to an extreme) and cap fill size as a fraction of that bar's volume, or, more rigorously, require a minimum resting time and assign partial fills proportional to a reasonable estimate of volume traded at that specific price level rather than the bar's total volume.`,
    answer: `Touching a price only means the last trade during that bar reached that level at some point -- it says nothing about volume traded there, who was queued ahead of you, or whether your full size could have been absorbed before price moved away, so "touch equals full fill" implicitly assumes infinite liquidity and zero queue position. A more realistic backtest requires the limit price to be strictly inside the bar's range, caps fill size as a fraction of that bar's actual volume, and treats a brief wick-and-reverse very differently from a price level the market spent real time and volume grinding through.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "open": [101.0, 100.5],
    "high": [101.2, 100.6],
    "low": [100.3, 99.8],     # bar 2's low is a quick wick, likely thin volume there
    "close": [100.8, 100.5],
    "volume": [50_000, 50_000],
})
limit_price = 100.0
order_size = 10_000

# WRONG: any bar whose range touches the limit price fills the FULL order instantly
naive_fill = (bars["low"] <= limit_price) & (limit_price <= bars["high"])
print(naive_fill.tolist())   # [False, True] -- bar 2 fills all 10,000 shares, no question asked

# RIGHT: require the price to be strictly inside the range (not a bare touch at
# the extreme) and cap the fill to a conservative share of the bar's own volume
max_participation = 0.10   # assume at most 10% of a bar's volume traded at any one price level
strictly_through = (bars["low"] < limit_price) & (limit_price < bars["high"])
max_fillable = bars["volume"] * max_participation
realistic_fill_size = max_fillable.where(strictly_through, 0).clip(upper=order_size)
print(realistic_fill_size.tolist())   # a partial, capped fill -- not the full 10,000`,
    trap: `Validating the fill model by checking total backtested P&L looks "reasonable" in aggregate, rather than specifically checking FILL RATE and fill TIMING against live execution logs -- an over-optimistic limit-fill assumption can net out to a plausible-looking P&L while systematically overstating how often and how early the strategy actually gets filled, which only shows up once you compare fill-level detail, not portfolio-level returns.`,
    followUp: `If you tightened max_participation to be far more conservative, your backtested fill rate would drop and historical performance would look worse -- is a lower backtested Sharpe from a stricter fill model something to "fix" by loosening the assumption back up, or is it legitimately the more honest number to report?`,
  },
  {
    id: "qr-backtest-20261106-transaction-cost-on-level-not-trade",
    module: "backtest",
    title: "Charging transaction cost on the position LEVEL instead of the TRADE triples the apparent cost of a static book",
    difficulty: "warmup",
    question: `Your vectorized backtest computes daily transaction cost as cost = weight.abs() * cost_bps, applied every day the position is held, and subtracts it from gross return to get net return. A strategy that picks a handful of positions and HOLDS them for months shows surprisingly low net Sharpe compared to a teammate's version of the same strategy. What's the bug in the cost formula, and what should it be instead?`,
    thinking: `Ask what a transaction cost is actually charged against. Trading costs are paid when a position changes, not for continuing to hold one you already own with no new trading. Charging the cost rate on the full position every single day held is like closing out and re-entering the whole position daily, wildly wrong unless the strategy genuinely churns every day. For a position entered and held unchanged for sixty days, the cost should be paid once, on the day the trade happens, not sixty times over. The fix is to key the formula off turnover, the change in weight day to day, not the weight's level, so a no-trade day costs nothing and a trade day is charged exactly once, proportional to what actually traded.`,
    answer: `Trading costs are paid when a position changes, not for continuing to hold one unchanged -- charging the cost rate on the full notional every single day merely for holding massively overstates cost for anything but a strategy that churns constantly. The fix is to key cost off turnover, the day-over-day change in weight, not the weight's level, so an unchanged position costs nothing on a no-trade day and the cost is paid exactly once when a position is actually entered, exited, or resized.`,
    python: `import pandas as pd

# a strategy that enters a position on day 1 and holds it unchanged for 5 days
weight = pd.Series([0.0, 0.10, 0.10, 0.10, 0.10, 0.10], name="weight")
cost_bps = 0.0010   # 10 bps per unit of notional traded

# WRONG: charges cost_bps on the full position EVERY day it's held
wrong_daily_cost = weight.abs() * cost_bps
print("wrong total cost:", round(wrong_daily_cost.sum(), 5))   # pays 10bps on every holding day

# RIGHT: charge cost_bps only on the days the position actually CHANGES
turnover = weight.diff().abs().fillna(weight.abs())   # first row: entering from flat counts as a trade
right_daily_cost = turnover * cost_bps
print("right total cost:", round(right_daily_cost.sum(), 5))   # pays 10bps exactly once, on entry`,
    trap: `Adding financing/holding-cost logic (interest on leveraged notional) into the SAME cost-on-weight-level formula to "simplify the model" -- holding cost (financing a leveraged position) and trading cost (crossing the spread or impact) are two genuinely different charges with different triggers, duration held versus size traded, and collapsing them into one formula either overstates trading cost or silently omits financing cost entirely.`,
    followUp: `Your turnover-based cost formula charges the full cost_bps on both the entry AND the eventual exit trade. If cost_bps already represents a round-trip (buy-and-sell) cost rather than a one-way cost, how would you need to adjust the formula to avoid double-charging?`,
  },
  {
    id: "qr-backtest-20261107-ipo-day-delayed-open",
    module: "backtest",
    title: "A backtest that includes a stock's IPO day using the full day's close-to-close return overstates what you could have captured, because the stock didn't open until a delayed opening auction mid-morning",
    difficulty: "warmup",
    question: `Your universe construction adds a stock to the backtest on its first day of trading and computes that day's return the same way as any other day: today's close divided by yesterday's close, minus one. For an IPO, "yesterday's close" is the offering price set the night before. What's unrealistic about including that full first-day return in a strategy that trades on signals computed from intraday data, and how would you handle it instead?`,
    thinking: `A newly-IPO'd stock doesn't start trading at 9:30 like every other name -- exchanges run a delayed opening auction to discover a fair first print, and that auction can take anywhere from a few minutes to several hours depending on order imbalance, meaning there's a real window where the stock is in your universe but literally has no tradable price yet. A backtest that blindly computes offering-price-to-close as a single day's return is implicitly assuming you could have traded the stock throughout that entire pre-open window, which you could not have -- any signal your strategy computes from intraday data before the actual opening print is being evaluated against a return window that didn't exist yet for anyone. The practical fix is either to exclude the stock entirely from your tradable universe until its first REAL print (the actual opening-auction execution, not the offering price), or to explicitly flag day one and measure returns only from that first print forward, matching what any other trader could have actually experienced.`,
    answer: `Until the delayed opening auction actually prints, the stock has no live tradable price, so computing a return from the overnight offering price to the day's close assumes continuous tradability that didn't exist. Exclude the stock from your universe until its first real executed print (the opening auction fill), and measure its first return from THAT price forward rather than from the offering price -- matching what any trader could have actually transacted against.`,
    python: `import pandas as pd

ipo_day_data = pd.DataFrame({
    "timestamp": pd.to_datetime([
        "2026-11-07 09:30", "2026-11-07 10:47", "2026-11-07 11:00", "2026-11-07 16:00",
    ]),
    "event": ["offering_price_set", "opening_auction_print", "first_regular_trade", "close"],
    "price": [28.00, 34.50, 34.62, 36.10],
})
print(ipo_day_data)

# WRONG: treat offering price as "yesterday's close" for a standard return
offering_price = 28.00
close_price = 36.10
wrong_day1_return = close_price / offering_price - 1
print("wrong day-1 return:", round(wrong_day1_return, 4))   # ~29% -- not tradable by anyone

# RIGHT: the only real starting point is the opening auction's actual print,
# and only the window AFTER it is genuinely tradable
auction_price = 34.50
right_day1_return = close_price / auction_price - 1
print("right day-1 return (from first real print):", round(right_day1_return, 4))  # ~4.6%`,
    trap: `Assuming the offering price at least served as a reasonable upper or lower bound on where the stock "should" have opened, and treating the gap as ordinary overnight-style volatility rather than recognizing it's a structurally different kind of price discovery with no continuous trading in between.`,
    followUp: `If your signal needs several days of trading history before it produces its first value (a 5-day moving average, say), how many days after the IPO should the stock actually be allowed to enter your tradable universe, and does that interact with the delayed-open issue at all?`,
  },
  {
    id: "qr-backtest-20261108-diff-weights-trades-nan-first-row",
    module: "backtest",
    title: "Computing trades as weights.diff() in a vectorized backtest leaves the FIRST row NaN, and fillna(0) silently assumes day one was never actually a trade",
    difficulty: "warmup",
    question: `Your vectorized backtest computes each day's trade as trades = weights.diff(), then does trades = trades.fillna(0) so the math doesn't break on day one. Under what setup is that fillna(0) exactly right, and under what setup does it silently erase a real trade and understate your very first transaction cost?`,
    thinking: `diff() on day one has nothing to subtract from, so it's structurally NaN regardless of what actually happened -- fillna(0) is a shape-fixing convenience, not a statement about reality, and whether 0 is the RIGHT value for day one depends entirely on what position you assume existed the instant before the backtest starts. If the strategy genuinely starts flat and day one's target weight is also 0, fillna(0) happens to be correct. But if day one's target weight is already nonzero -- the strategy immediately establishes a position -- the TRUE day-one trade equals that nonzero starting weight itself, not zero, and fillna(0) silently treats "a position materialized out of nowhere, for free, with zero transaction cost" as the baseline, understating total costs and overstating net performance from day one onward.`,
    answer: `fillna(0) on day one is correct only when the backtest actually starts flat with a zero target weight on day one too, since diff() has nothing to compare against on the first row regardless of the real initial position. If day one's target weight is already nonzero, the real first trade equals that full starting weight -- fillna(0) in that case gives the initial position away for free, understating transaction costs and overstating the strategy's net return.`,
    python: `import pandas as pd

weights = pd.Series([0.5, 0.5, -0.2, -0.2, 0.3], index=pd.bdate_range("2026-04-06", periods=5))

# WRONG if day one's target isn't actually zero: fillna(0) assumes the
# starting 0.5 position appeared for free, with no trade and no cost
naive_trades = weights.diff().fillna(0)

# RIGHT: day one's real trade is going from a true starting position (here, flat)
# to weights.iloc[0] -- make that assumption explicit instead of inheriting it from fillna
starting_position = 0.0
trades = weights.diff()
trades.iloc[0] = weights.iloc[0] - starting_position

print(pd.DataFrame({"weight": weights, "naive_trade": naive_trades, "correct_trade": trades}))
# naive_trade on day one is 0.0 (wrong -- a 0.5 position was actually established);
# correct_trade on day one is 0.5, matching the real transaction that happened`,
    trap: `Treating fillna(0) as a neutral default because "0 is the usual meaning of NaN here" -- the usual meaning of day-one NaN is "undefined," not "zero," and silently picking zero is itself an assumption about the starting position that needs to be made explicit and checked, not inherited from a generic missing-data fill.`,
    followUp: `If the backtest restarts partway through a longer panel (say, re-running from a checkpoint mid-year with an already-established position), does the same starting_position fix still work, or does it need the position carried over from the end of the previous run instead of an assumed flat start?`,
  },
  {
    id: "qr-backtest-20261109-cumprod-breaks-at-total-loss",
    module: "backtest",
    title: "(1 + returns).cumprod() breaks when a levered short's own daily return passes -100% -- a modeling decision, not a code bug",
    difficulty: "core",
    question: `Your vectorized backtest tracks NAV as (1 + daily_returns).cumprod(). A levered short position has a catastrophic day where its own return is -140% (the underlying gapped up violently overnight past your stop). What happens to your NAV series the instant that return gets multiplied in, and why is that actually informative rather than just "a bug to clip away"?`,
    thinking: `(1 + r) with r = -1.4 is -0.4, a NEGATIVE multiplier, so every subsequent day's cumulative product flips sign and from that point on your "NAV" oscillates between implausible positive and negative values as later daily factors multiply through a negative base -- the cumprod formula has no concept of a position that's lost MORE than 100%, because for a real unlevered long position that's mathematically impossible (price can't go below zero), but a levered short genuinely can lose more than the capital allocated to it with no circuit breaker. The instinct to clip the return at -100% and move on treats this as cosmetic, but it's actually the backtest correctly telling you something true and important: this short, at this leverage, had a real, nonzero probability of a loss exceeding the capital backing it -- a risk-of-ruin finding to look at directly, not paper over by clamping the number.`,
    answer: `Multiplying in a day with r = -1.4 makes that day's (1+r) factor negative, so cumprod() flips the sign of NAV from that point forward and every later day's return multiplies through a negative base, producing nonsensical oscillating values rather than a clean "wiped out" zero. The right response isn't to silently clip r at -100% and move on -- it's to treat this as the backtest correctly surfacing a real risk-of-ruin scenario for that position's leverage, and model it explicitly (margin call / forced liquidation logic that closes the position at zero capital, rather than letting it go negative and keep compounding).`,
    python: `import pandas as pd

# a short position whose own daily return hits -140% on day 3 -- a real
# possibility for an undercollateralized levered short with no stop fill
position_returns = pd.Series([0.02, -0.03, -1.40, 0.05, 0.01])

# WRONG: letting cumprod run through a negative (1+r) factor --
# NAV goes negative on day 3 and then OSCILLATES sign on every later day
naive_nav = (1 + position_returns).cumprod()
print("naive NAV (nonsensical after the blowup):")
print(naive_nav)

# RIGHT: once a position's cumulative loss reaches -100%, it's wiped out --
# clamp it there and stop compounding further returns on dead capital
wipeout_idx = naive_nav.le(0).idxmax()
correct_nav = naive_nav.copy()
correct_nav.loc[wipeout_idx:] = 0.0
print("correct NAV (wiped out, stays at zero):")
print(correct_nav)`,
    trap: `Treating "it produced a negative NAV number" as proof the backtest code has a bug to fix generically -- the arithmetic is doing exactly what you told it to; the real fix is a modeling decision (what happens operationally when a levered position's loss exceeds its capital), not a code bug in the cumprod line itself.`,
    followUp: `Real margin accounts get liquidated by the broker before a position actually reaches -100%, via a margin call at some earlier threshold -- how would you change this backtest to model forced liquidation at, say, -50% of allocated capital instead of waiting for the mathematically impossible -100%+ case?`,
  },
  {
    id: "qr-backtest-20261110-pctchange-halt-multiday-gap",
    module: "backtest",
    title: "A halted-then-reopened stock's pct_change() silently computes a multi-day return as if it were a single trading day's return",
    difficulty: "hard",
    question: `Your daily-bar backtest computes returns with prices.pct_change(). A stock gets halted for two full trading days and reopens with a 15% move from where it was last seen. The resulting return row looks like one ordinary day's return -- nothing flags it as unusual. What's actually happening, and why does it distort the backtest?`,
    thinking: `pct_change() has no concept of calendar time at all -- it operates purely on ROW POSITION, dividing each row's value by the PREVIOUS ROW's value, whatever that previous row happens to be. If your price series simply has no rows at all for the two halted days (rather than explicit NaN placeholder rows), the row immediately after the halt sits adjacent, by position, to the row immediately before it -- so pct_change() computes (reopen_price / last_pretrade_price - 1) and hands that back as if it were a single day's return, when it actually represents the cumulative move over three calendar days compressed into one row. Every downstream consumer of that return series -- a volatility estimate, a Sharpe ratio, a rolling feature with a fixed day-count window -- treats that row as one ordinary observation with one ordinary day's worth of information content, when it's really a fatter-tailed, multi-day move masquerading as a single day, which inflates measured daily volatility on exactly the wrong day and corrupts any feature whose window logic assumes one row equals one trading day.`,
    answer: `pct_change() works on row position, not calendar time -- if the halted days simply have no rows (rather than explicit NaN placeholders), the first post-halt row sits adjacent to the last pre-halt row, so the computed "one-day" return is actually the full multi-day move compressed into a single observation. That inflates measured daily volatility on that row and corrupts any downstream feature or window that assumes each row represents exactly one trading day's worth of information.`,
    python: `import pandas as pd
import numpy as np

# a halt simply drops rows for 2026-02-03 and 2026-02-04 -- no placeholders
dates = pd.to_datetime(["2026-02-02", "2026-02-05", "2026-02-06"])
prices = pd.Series([100.0, 115.0, 116.0], index=dates)

# WRONG: pct_change() has no idea 3 calendar days separate rows 0 and 1
naive_returns = prices.pct_change()
print("naive 'daily' returns:\\n", naive_returns)
# the 15% move on 2026-02-05 reads as one ordinary day's return

# RIGHT: reindex onto the full trading calendar first, so the halt is explicit NaN,
# and the return can be flagged (or excluded) as spanning more than one session
full_idx = pd.bdate_range("2026-02-02", "2026-02-06")
reindexed = prices.reindex(full_idx)
calendar_days_elapsed = reindexed.index.to_series().diff().dt.days
flagged_returns = reindexed.pct_change()
print("calendar days between rows:\\n", calendar_days_elapsed.tolist())
print("flag rows where the 'daily' return actually spans >1 trading day:",
      (calendar_days_elapsed > 1).tolist())`,
    trap: `Assuming this only matters for extreme multi-day halts -- the exact same row-position-not-calendar-time issue applies to ANY gap in the index, including a one-day weekend-adjacent holiday your calendar doesn't account for; the halt just makes the distortion large enough to notice.`,
    followUp: `If you reindex onto the full trading calendar and the halt now shows up as explicit NaN returns, how should the backtest's P&L accounting treat those NaN days for a position that was open through the halt -- skip them, or explicitly mark the position's value as frozen (unrealized, unchanged) until it reopens?`,
  },
  {
    id: "qr-backtest-20261111-flat-cost-bps-liquidity-granularity",
    module: "backtest",
    title: "A single flat transaction-cost assumption applied to every name understates costs on illiquid small caps and overstates them on liquid large caps",
    difficulty: "warmup",
    question: `Your backtest charges a flat 5 basis points of trade value as transaction cost on every trade, regardless of which stock it is. The strategy trades both liquid mega-caps and thinly-traded small caps in roughly equal dollar amounts. What does a single flat cost assumption get systematically wrong, and in which direction for each group?`,
    thinking: `Real trading costs scale with how much of a stock's available liquidity your order represents, not with a fixed percentage that's the same for every name. A mega-cap with huge daily volume absorbs a given dollar trade with minimal price impact, so its REAL cost is often well under 5 bps -- a flat assumption overstates the cost of trading your most liquid names. A thinly-traded small cap absorbs the same dollar trade size as a much larger fraction of its daily volume, pushing the price against you more (market impact) and widening the bid-ask spread you cross -- its real cost is often well over 5 bps, so a flat assumption understates exactly the trades most likely to actually hurt. The net effect on a backtest's headline Sharpe is doubly biased: it's too pessimistic about the easy, liquid trades and too optimistic about the hard, illiquid ones, which matters most for strategies that lean on small-cap alpha, since that's precisely where the flat assumption is most wrong.`,
    answer: `A flat bps cost overstates the real cost of trading liquid mega-caps (where actual price impact is well under the flat assumption) and understates the real cost of trading illiquid small caps (where impact and spread are well above it) -- the error isn't random, it's systematically optimistic exactly where a strategy is most likely to be trading against thin liquidity. A cost model that scales with participation rate (trade size relative to average daily volume) rather than a single flat rate fixes both sides of the bias at once.`,
    trap: `Assuming the fix is simply "use a higher flat rate to be conservative" -- raising the flat number to better approximate small-cap costs makes the mega-cap side of the bias worse, not better; the problem is the model's lack of liquidity-dependence, not the specific number chosen.`,
    followUp: `If you don't have reliable per-name average-daily-volume data for your full small-cap universe, would you rather fall back to a conservative flat rate sized for the worst-liquidity names you trade, or exclude the illiquid tail of your universe from the backtest entirely -- and what does each choice bias your results toward?`,
  },
  {
    id: "qr-backtest-20261112-centered-rolling-window-lookahead",
    module: "backtest",
    title: "rolling(window, center=True) looks like an innocent smoothing choice -- in a signal computation it quietly leaks future prices into today's value",
    difficulty: "hard",
    question: `Your signal is a 5-day rolling average of price, computed as df['price'].rolling(5, center=True).mean(), and you use that value directly as the day's signal with no further shift. The backtest's Sharpe looks great. What's wrong with how that rolling average was computed, and why does it matter for a backtest specifically?`,
    thinking: `Rolling with the default alignment ends each window AT the current row -- causal, it only uses that row and ones before it. center=True re-centers the window ON the current row instead, so for a window of 5, the value at day t is the average of days t-2 through t+2 -- two of the five inputs are from the future relative to t. That is completely fine for smoothing a chart of historical data you are looking at after the fact, since nothing there is pretending to simulate a causal decision. A backtest loop is different: it's supposed to represent a decision made using only information available up through day t, so a centered window hands day t's signal real knowledge of t+1 and t+2's prices, baked directly into the number -- and no later shift can undo that, because the leak is inside the aggregation itself, not in how the output is aligned to the index.`,
    answer: `rolling(5).mean() by default ends each window at the current row -- causal. rolling(5, center=True) instead centers the window on each row, so for a window of 5 the value at day t is the average of days t-2 through t+2 -- two of the five days are in the future relative to t. Fine for smoothing a chart after the fact, but inside a backtest it hands day t's decision real knowledge of t+1 and t+2's prices, baked into the number itself -- a later shift can't remove it, since the leak is in the aggregation, not the alignment.`,
    python: `import pandas as pd

prices = pd.Series([100.0, 101.0, 99.0, 105.0, 95.0, 102.0, 98.0])

# default rolling: window of 5 ending AT each row -- causal, uses only
# that row and the four before it. First 4 rows are NaN (not enough history yet)
causal = prices.rolling(5).mean()

# center=True: window of 5 CENTERED on each row -- for row t that's
# rows t-2, t-1, t, t+1, t+2, so two of the five inputs are from the future
centered = prices.rolling(5, center=True).mean()

print("causal value at row 2 (should be NaN, only 3 obs exist so far):")
print(causal.iloc[2])
print("centered value at row 2 (already computed, using rows 0 through 4):")
print(centered.iloc[2])
# rows 3 and 4 did not exist yet on day 2 in a real backtest loop --
# centered's value at row 2 used two days of data that haven't happened yet

# correct causal signal for anything feeding a trading decision: never pass
# center=True on a column that becomes a trading signal
signal = prices.rolling(5).mean()`,
    trap: `Assuming the fix is adding .shift(1) after the centered rolling call to push the output forward -- that only shifts which row the leaked value is displayed next to, it does nothing about the fact that the mean itself was computed from two future prices in the first place; the leak is baked into the aggregation, not the alignment, so no amount of shifting the output removes it. The only real fix is not using center=True at all for signal columns.`,
    followUp: `If you need a smoothed version of a series purely for a human-readable chart (not for anything a backtest loop acts on), is center=True fine there, and how would you make sure that smoothed column never accidentally gets merged back into the same DataFrame your signal logic reads from?`,
  },
  {
    id: "qr-backtest-20261113-raw-price-dividend-fake-loss",
    module: "backtest",
    title: "Running pct_change() on raw (non-total-return) closing prices makes the ex-dividend date look like a loss a shareholder never actually experienced",
    difficulty: "warmup",
    question: `Your vectorized backtest computes daily returns as prices.pct_change() on the raw close column. For a high-dividend-yield stock, the backtest shows a return of roughly negative 3% on a day nothing bad happened. What's going on?`,
    thinking: `A stock's price mechanically drops by (approximately) the dividend amount on its ex-dividend date -- that's not a loss, it's the market correctly pricing in that a cash payment just left the company and is now owed to shareholders instead of embedded in the stock price. pct_change() on a RAW close has no way to know that; it just sees the price fall and reports it as a negative return, identical in form to a genuine price decline from bad news. A real shareholder didn't lose that value -- they're due the dividend in cash -- so the backtest is double-penalizing: the price drop is counted as a loss, and the dividend itself is never credited back anywhere, since nothing in the raw price series reflects it. The fix is using a TOTAL-RETURN price series (or raw price plus dividends reinvested) for any return-based backtest, reserving raw close for things that specifically need the actual traded price, like execution modeling.`,
    answer: `On the ex-dividend date, a stock's price mechanically drops by roughly the dividend amount -- that's expected, not a loss, since the cash is now owed to the shareholder instead of embedded in the price. pct_change() on a raw (non-total-return) close reports that drop as a negative return with no offsetting credit for the dividend, double-penalizing the shareholder who actually received that cash. Use a total-return price series (or raw price plus reinvested dividends) for any return-based backtest.`,
    python: `import pandas as pd

# day 2 is the ex-dividend date: price mechanically drops by the dividend
raw_close = pd.Series([100.0, 100.0, 97.0, 97.5], name="raw_close")
dividend = pd.Series([0.0, 0.0, 3.0, 0.0], name="dividend")  # paid on day 2

wrong_return = raw_close.pct_change()

# total-return price adds back each day's dividend before computing pct_change,
# so the day-2 cash payment is credited instead of silently vanishing
total_return_price = raw_close + dividend.cumsum()
correct_return = total_return_price.pct_change()

print("return using RAW close (fake loss on ex-div day):\\n", wrong_return)
print("return using TOTAL-RETURN price (dividend credited):\\n", correct_return)`,
    trap: `Patching this by simply excluding ex-dividend dates from the return series -- that doesn't credit the dividend either, it just hides the artifact for one day while still understating total return over the holding period, since the cash the shareholder actually received is never added back anywhere.`,
    followUp: `If the dividend data arrives a day later than the price drop (a common vendor timing quirk), what does that do to this calculation if you're not careful about alignment?`,
  },
  {
    id: "qr-backtest-20261114-return-base-long-short",
    module: "backtest",
    title: "Turning a market-neutral book's daily dollar P&L into a return percentage: starting capital, ending capital, or today's own gross notional?",
    difficulty: "warmup",
    question: `Your long-short backtest produces a daily dollar P&L series. To report a Sharpe ratio you need daily RETURNS, not dollar P&L. What do you divide each day's P&L by, and why does the choice matter for a strategy whose gross exposure isn't constant?`,
    thinking: `Dollar P&L isn't a return until you divide it by SOME notional base, and for a long-only book that base is obvious (yesterday's NAV), but a market-neutral book's "capital" is a modeling choice, not a given number, since the book is dollar-neutral and could in principle run on almost no net capital at all. The standard convention is to divide by the capital base the strategy is ALLOCATED, often approximated as its gross exposure, not net exposure, which can be near zero and would blow the ratio up to nonsense. The part that actually matters: if gross exposure changes over time (scaling up after a good period, down after a bad one, or because volatility targeting resizes the book daily), dividing by a FIXED starting number misrepresents later days' true risk-adjusted return, while dividing by that day's own gross notional makes every day comparable on a consistent basis -- which is usually the right choice for a Sharpe ratio meant to reflect the STRATEGY's return per unit of capital deployed, not the lumpy outcome of also timing your own leverage.`,
    answer: `Divide by capital allocated to the strategy, typically approximated as that day's own gross notional (or a fixed reference gross exposure), not net exposure, which is near zero for a market-neutral book and would make the ratio meaningless. If gross exposure varies materially over time, use each day's own gross notional as the denominator so the resulting return series reflects the strategy's skill per dollar deployed, not the side effect of its own changing leverage.`,
    python: `import pandas as pd

daily_pnl = pd.Series([5_000, -2_000, 8_000, 1_000])
gross_notional = pd.Series([1_000_000, 1_000_000, 2_000_000, 2_000_000])  # book scaled up

# WRONG for a scaling book: fixed starting capital ignores that the
# later days are running twice the risk, understating their true return
return_fixed_base = daily_pnl / gross_notional.iloc[0]

# RIGHT: each day's own gross notional, so a bigger book isn't
# mistaken for a better return just because the dollars are bigger
return_own_gross = daily_pnl / gross_notional

print("fixed base:", return_fixed_base.round(4).tolist())
print("own gross :", return_own_gross.round(4).tolist())
# once gross notional doubles on days 3-4, the fixed-base return is
# exactly 2x too optimistic -- it's still dividing by the OLD, smaller
# capital base, as if the book hadn't grown at all`,
    trap: `Dividing daily P&L by NET exposure (long minus short) for a market-neutral book -- net exposure is deliberately near zero by design, so this produces a return series dominated by noise in a near-zero denominator rather than anything meaningful about performance.`,
    followUp: `If the gross notional changes because of your OWN volatility targeting (not an external capital allocation decision), does that change which denominator is "more correct"?`,
  },
  {
    id: "qr-backtest-20261115-kfold-vs-walkforward",
    module: "backtest",
    title: "Random k-fold cross-validation leaks the future into training on time-series data -- walk-forward validation is the only valid scheme",
    difficulty: "core",
    question: `A colleague wants to tune a model's hyperparameters using standard 5-fold cross-validation on five years of daily data, shuffling rows randomly into folds the normal scikit-learn way. Why is that invalid for a trading signal, and what should they use instead?`,
    thinking: `Standard k-fold assumes each row is an independent, exchangeable sample, which is exactly what time-ordered market data is not. Shuffle five years of daily rows into five random folds and some of your "test" days end up temporally BEFORE training days that land in a different fold -- the model effectively gets to see the future relative to what it's being tested on, directly through overlapping rolling-window features that straddle the fold boundary, and indirectly through the fact that market regimes repeat (a model that happened to see one crash in training will do suspiciously well "predicting" a similar day that landed in a test fold from a different year). The validation score ends up measuring something closer to interpolation within a known regime than genuine forecasting of what hasn't happened yet.`,
    answer: `Use walk-forward (expanding or rolling window) validation instead: train only on data up to date T, validate only on data strictly after T, then roll the boundary forward and repeat. Standard random k-fold assumes independent, exchangeable samples, which time-ordered data isn't -- shuffling lets the model train on information that is chronologically after some of its own test points, inflating validation scores relative to genuine out-of-sample performance.`,
    python: `import numpy as np
import pandas as pd

dates = pd.date_range("2021-01-01", periods=1000, freq="B")
n = len(dates)

# WRONG: random k-fold shuffles time order -- a "test" day can easily
# fall chronologically BEFORE training days from a different fold
rng = np.random.default_rng(0)
shuffled_fold_id = rng.integers(0, 5, size=n)
test_mask_kfold = shuffled_fold_id == 0
print("kfold test period spans:", dates[test_mask_kfold].min(), "to", dates[test_mask_kfold].max())
# spans almost the whole five years -- training data from both before
# AND after each test point leaked into the model

# RIGHT: walk-forward -- a fixed cutoff, train strictly before it,
# test strictly after, then roll the cutoff forward and repeat
cutoff = dates[800]
train_mask_wf = dates < cutoff
test_mask_wf = dates >= cutoff
print("walk-forward test starts after train ends:",
      dates[test_mask_wf].min() > dates[train_mask_wf].max())`,
    trap: `Thinking the fix is just to not shuffle before splitting into 5 contiguous chunks -- if those five chronological chunks are still used the classic cross-validation way, where fold 1 tests on a model trained on chunks 2 through 5, you've reintroduced the exact same future-leaks-into-training problem one level up, just with contiguous instead of random chunks.`,
    followUp: `Once you have five walk-forward windows' worth of validation scores, how would you aggregate them into a single number to compare two hyperparameter settings?`,
  },
  {
    id: "qr-backtest-20261116-floating-point-noise-phantom-trades",
    module: "backtest",
    title: "Floating-point noise in a weight calculation creates phantom near-zero trades when computing trades as weights.diff() in a vectorized backtest",
    difficulty: "warmup",
    question: `You compute each day's trade as weights.diff() in a vectorized backtest -- today's target weight minus yesterday's. On a day your signal genuinely didn't change, you still see a tiny nonzero "trade" like 1e-16 instead of exactly zero. Does this matter, and what's actually causing it?`,
    thinking: `Before worrying about whether this is a real bug, recognize the magnitude: 1e-16 is right at the level of floating-point representation error, not a real signal change -- it's what you get when a chain of arithmetic (normalizing weights to sum to 1, dividing by a volatility estimate, combining several sub-signals) doesn't reproduce bit-for-bit identically from one day to the next even when the economically meaningful inputs are unchanged. On its own this specific number is harmless in a P&L sense, since trading 1e-16 of a position costs essentially nothing. The real risk is downstream: if you're counting the NUMBER of trades, or applying a fixed cost PER TRADE rather than per unit of size, thousands of these phantom trades can meaningfully inflate your estimated turnover or transaction cost without ever showing up as a P&L difference you'd notice.`,
    answer: `It's floating-point representation error from the weight calculation's arithmetic chain, not a real position change -- harmless in dollar P&L terms, but dangerous for any metric that counts trades or charges a fixed per-trade cost, since it inflates apparent turnover and trade count without a corresponding economic event. Round or threshold the diff (treat anything below some tiny epsilon as no trade) before computing turnover or trade counts.`,
    python: `import pandas as pd

# simulate a weight calc chain that reproduces the same economic weight
# but not bit-for-bit, across two "unchanged signal" days
raw_signal = pd.Series([0.3, 0.3])  # genuinely identical signal both days
noise = pd.Series([0.0, 1e-17])     # tiny arithmetic-order noise, day 2 only
weights = (raw_signal + noise) / (raw_signal + noise).abs().sum()

trades = weights.diff()
print(trades.iloc[1])  # not exactly 0.0, even though the signal didn't change

# fix: threshold near-zero diffs before counting them as trades
EPS = 1e-8
real_trades = trades.where(trades.abs() > EPS, 0.0)
print(real_trades.iloc[1])  # now correctly 0.0`,
    trap: `Treating every nonzero value from weights.diff() as a real trade when computing turnover or trade count -- a vectorized backtest will show you plenty of these phantom near-zero diffs, and without a threshold, your turnover number is quietly inflated by noise that cost nothing and traded nothing in reality.`,
    followUp: `How would you pick the epsilon threshold so it's small enough to never hide a real tiny rebalance, but large enough to always catch floating-point noise?`,
  },
  {
    id: "qr-backtest-20261117-min-trade-size-threshold",
    module: "backtest",
    title: "A minimum-trade-size filter that silently drops small trades understates both turnover and transaction costs",
    difficulty: "core",
    question: `Your vectorized backtest computes target weight changes every day but only "submits" a trade if the notional change clears some minimum threshold, mimicking a desk that doesn't bother with tiny trades. Where does this silently bias the backtest's reported turnover and cost estimates, and in which direction?`,
    thinking: `Think about what happens to a SKIPPED trade: its weight just doesn't update that day, so the position drifts further from target and either gets caught up later in one bigger trade, or never gets caught up at all if the signal reverses first. Either way, the trades you DO execute end up larger on average than they would be without the filter, because you're accumulating the skipped deltas. If your cost model is roughly linear in size, consolidating trades this way costs about the same in total, so the bias is small. But if market impact scales convexly with size (think sqrt-of-size), forcing many small trades into fewer big ones UNDERSTATES true cost, because in reality splitting a trade into smaller pieces is usually cheaper, not more expensive. Reported turnover is also temporarily understated while deltas sit unexecuted, even though it eventually catches up.`,
    answer: `Skipping sub-threshold trades doesn't eliminate the position drift, it just delays and concentrates it into fewer, larger trades later. If the cost model has convex market impact, consolidating many small trades into fewer big ones understates true transaction cost, because in reality splitting a trade into smaller pieces is usually cheaper, not more expensive. Reported turnover is also temporarily understated while deltas accumulate unexecuted, even though total turnover over time stays roughly the same.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
target_weight = pd.Series(0.10 + 0.002 * rng.standard_normal(60).cumsum())

MIN_NOTIONAL_PCT = 0.01  # desk won't bother trading under 1% of the book
raw_delta = target_weight.diff().fillna(0.0)

# naive filter: skip the trade, but DON'T carry the skipped delta forward --
# this is the bug. the position silently drifts from target every skipped day
executed_naive = raw_delta.where(raw_delta.abs() >= MIN_NOTIONAL_PCT, 0.0)

# correct version: accumulate skipped deltas until they clear the threshold,
# so the eventual trade reflects everything built up, not just today's slice
carry = 0.0
executed_correct = []
for d in raw_delta:
    carry += d
    if abs(carry) >= MIN_NOTIONAL_PCT:
        executed_correct.append(carry)
        carry = 0.0
    else:
        executed_correct.append(0.0)

print("naive total traded:", round(executed_naive.abs().sum(), 4))
print("correct total traded:", round(sum(abs(x) for x in executed_correct), 4))`,
    trap: `Implementing the minimum-size filter by zeroing out small daily deltas without carrying the residual forward -- the position then permanently diverges from the target weight by up to the threshold amount, a real, un-modeled tracking error the backtest never reports.`,
    followUp: `How would you size the threshold itself -- as a fixed dollar amount, a percent of book, or a multiple of the asset's own bid-ask spread?`,
  },
  {
    id: "qr-backtest-20261118-parameter-sensitivity-surface",
    module: "backtest",
    title: "Plotting a backtest's Sharpe across a grid of nearby lookback and holding-period values to check for a stable plateau vs a lucky spike",
    difficulty: "warmup",
    question: `Your backtest with a 20-day lookback and 5-day holding period shows a Sharpe of 1.8. Before trusting that specific combination, how do you check -- cheaply, with the same vectorized backtest you already have -- whether you've found a genuinely good region of parameter space or just a lucky spike at one exact setting?`,
    thinking: `The question isn't "is 1.8 statistically significant" -- that's a separate test -- it's "would a tiny nudge to either parameter have given a wildly different answer." A single number tells you nothing about its own neighborhood. The cheap, practical check is to re-run the SAME vectorized backtest function across a small grid of nearby parameter values, say lookback in 15, 20, 25 and holding period in 3, 5, 7, and look at the resulting Sharpe values as a surface rather than a point. A genuine signal tends to produce a plateau: neighboring parameter combinations all look decently good, because the underlying effect doesn't care about the exact integer you picked. An overfit spike looks like one cell surrounded by mediocre or negative neighbors -- the parameter-space equivalent of one lucky random seed, not evidence of a robust edge. This costs nothing extra beyond calling the backtest function you already wrote 25 times instead of once, since the backtest logic itself stays identical.`,
    answer: `Re-run the existing vectorized backtest across a small grid of nearby parameter values and look at the Sharpe as a surface, not a single number. A real effect shows up as a plateau -- nearby lookback/holding-period combinations are all reasonably good, since genuine signal doesn't depend on the exact parameter value chosen. An isolated spike with mediocre neighbors on all sides is the signature of overfitting to that one specific setting, not evidence of a robust edge, even if that one cell's Sharpe looks great in isolation.`,
    python: `import numpy as np
import pandas as pd

def backtest_sharpe(lookback: int, holding: int) -> float:
    # placeholder standing in for your real vectorized backtest --
    # takes the two parameters, returns one Sharpe number
    rng = np.random.default_rng(lookback * 100 + holding)
    return rng.normal(0.8, 0.5)

lookbacks = [15, 20, 25]
holdings = [3, 5, 7]

surface = pd.DataFrame(
    {h: [backtest_sharpe(lb, h) for lb in lookbacks] for h in holdings},
    index=lookbacks,
)
surface.index.name = "lookback"
surface.columns.name = "holding_period"

print(surface.round(2))
# a genuine effect: most cells near your chosen setting look decent.
# a lucky spike: your chosen cell stands out, neighbors are mediocre.`,
    trap: `Running the sensitivity grid AFTER already picking the headline parameter values to report, then quietly re-choosing a different cell from the grid if it looks even better than your original pick. That turns a robustness check into exactly the parameter search it was meant to catch -- the grid is for validating a choice already locked in, not for shopping for a better one.`,
    followUp: `The surface shows a clear plateau around lookback 15-25, but holding period 5 is an isolated spike with mediocre neighbors at 3 and 7. What does that asymmetry tell you about which parameter to trust and which to treat with suspicion?`,
  },
  {
    id: "qr-backtest-20261119-same-close-signal-and-fill",
    module: "backtest",
    title: "Using the same day's closing price as both the signal's input AND the simulated trade's fill price assumes you traded at a price you could only have known after the market already closed",
    difficulty: "warmup",
    question: `Your backtest computes a signal using each day's closing price, and then assumes the resulting trade also fills AT that same day's close. What's unrealistic about that, and how does it typically bias backtested performance?`,
    thinking: `Pin down exactly what's being assumed: a trading day's closing price is only known once that session has fully ended -- it's the last print, not something you could still act on in real time during that same session. A backtest that computes today's signal off today's close AND fills today's trade at that identical close implicitly assumes zero-latency, free execution at a price you could only have confirmed after the market already shut. This differs from classic lookahead -- it's not that the price is literally from the future relative to the signal date, it's that FILLING at it collapses the realistic signal-to-execution gap to zero. The usual effect is to overstate P&L, especially for signals with same-day momentum or reversion, by hiding slippage, spread cost, and the real delay between observing a signal and getting a fill. The standard fix: lag execution by at least one bar, filling at the next session's open or a VWAP window instead.`,
    answer: `The day's closing price is only known once that session has fully ended, so filling at the SAME close used to generate the signal implies zero-latency, free execution at a price you couldn't actually still trade against once you knew it -- collapsing the real signal-to-execution lag to zero. This typically overstates backtested P&L, especially for signals with same-day momentum or reversion, because it hides slippage, spread cost, and the realistic delay between seeing a signal and getting a fill. Fix: lag execution by at least one bar, e.g. signal off day T's close, fill at day T+1's open or a VWAP window.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.date_range("2026-01-02", periods=4, freq="B"),
    "close": [100.0, 102.0, 101.0, 105.0],
    # next_open[t] = the open of the SESSION AFTER date[t] -- the
    # earliest realistic fill once date[t]'s close has been observed
    "next_open": [100.2, 101.8, 101.3, 104.6],
})

signal = prices["close"].pct_change()  # momentum signal, computed off today's close

# WRONG: fills the trade at TODAY's own close -- the same price that
# just finished forming the signal, implying zero-latency execution
fill_wrong = prices["close"]

# RIGHT: the earliest realistic fill is the open of the NEXT session,
# after there was actually time to observe today's close and act
fill_right = prices["next_open"]

slip_per_trade = (fill_right - fill_wrong) / fill_wrong
print(slip_per_trade.round(4).to_numpy())
# a backtest using fill_wrong ignores exactly this gap -- the realistic
# drift between the signal's own close and the next tradable price`,
    trap: `Thinking this only matters for very short holding periods. Even a multi-day or multi-week strategy that re-evaluates its signal daily re-commits this same error every day it stays in the trade, since the same-close-fill assumption compounds across every rebalance, not just entry.`,
    followUp: `If you instead fill at the next day's VWAP (volume-weighted average price) rather than the next open, is that strictly more realistic, and what new assumption does VWAP-based fills quietly introduce about your own trade's market impact?`,
  },
  {
    id: "qr-backtest-20261120-snapshot-turnover-nets-out-roundtrip",
    module: "backtest",
    title: "Computing turnover from snapshot-to-snapshot weight diffs silently nets out a position that was opened AND closed between two snapshots, understating true executed turnover",
    difficulty: "core",
    question: `Your vectorized backtest computes daily turnover as the sum of absolute weight changes between consecutive end-of-day snapshots: turnover = weights.diff().abs().sum(axis=1). A signal fires intraday to buy a name, and the SAME signal reverses and sells it back to flat before that day's snapshot is taken. What does your turnover calculation show for that name today, and is that the real executed turnover?`,
    thinking: `A snapshot-based turnover calculation is fundamentally a BEFORE-and-AFTER comparison -- it can only ever see where you started the period and where you ended it, with no visibility into anything that happened strictly between those two snapshots. If a position goes from 0% to some weight and back to 0% entirely within one snapshot interval, the diff between start-of-period and end-of-period weight is exactly zero, so the calculation reports zero turnover for that name on that day, even though a real desk running this signal live would have executed two full trades (open and close) and paid transaction costs on both legs. This isn't a coding bug in the diff formula, it's a structural blind spot of any method that only ever samples state at fixed snapshot points -- the faster a strategy trades relative to its snapshot frequency, the more completely real turnover and real costs can hide inside a single interval, which is exactly backwards from what you'd want (higher-frequency strategies are the ones a snapshot-based cost model understates the most).`,
    answer: `The snapshot-diff method reports zero turnover and zero cost for that name on that day, because weight at the start of the interval equals weight at the end -- it has no way to see the round trip that happened in between. This isn't a bug in the diff arithmetic, it's a structural limitation of any turnover measure that only samples state at fixed snapshots: real turnover and real transaction costs from intraday round trips are invisible to it, and the faster the strategy trades relative to the snapshot frequency, the worse the understatement gets. A backtest of a signal that trades faster than its own snapshot interval needs intraday-resolution trade logging, not snapshot diffs, to report honest turnover and costs.`,
    python: `import pandas as pd

# snapshot-only view: weight at start of day and end of day for one name
snapshot_weights = pd.Series({"2026-11-16": 0.00, "2026-11-17": 0.00})
snapshot_turnover = snapshot_weights.diff().abs().sum()
print("snapshot-diff turnover:", snapshot_turnover)   # 0.0 -- looks like nothing happened

# what actually executed intraday on 2026-11-17, invisible to the snapshot method
intraday_trades = pd.DataFrame({
    "time": ["09:35", "14:10"],
    "weight_change": [0.05, -0.05],   # opened to 5%, then closed back to flat
})
true_turnover = intraday_trades["weight_change"].abs().sum()
print("true intraday turnover:  ", true_turnover)      # 0.10 -- two real trades, two real costs

# a cost model built only on snapshot_turnover charges $0 for a day that
# actually generated real trading costs on both the open and the close`,
    trap: `Trusting a backtest's reported turnover and cost figures as a hard upper bound simply because the formula looks conservative (summing every absolute weight change it can see). The formula is only as complete as what it can see, and a snapshot-based one structurally cannot see same-interval round trips -- so it UNDERSTATES, not overstates, true turnover for any signal that trades faster than the snapshot frequency.`,
    followUp: `If you switched from daily snapshots to hourly snapshots to catch more of this intraday activity, would that fully fix the problem, or does the exact same blind spot just reappear at a finer grain for a signal that round-trips within a single hour?`,
  },
  {
    id: "qr-backtest-20261121-stale-price-notional-understates-cost",
    module: "backtest",
    title: "Charging transaction cost as bps times notional computed from yesterday's close understates cost exactly on the days it would matter most",
    difficulty: "hard",
    question: `A vectorized backtest computes each day's trade size in shares from a target-weight change, then charges cost as cost_bps times shares times YESTERDAY's close -- specifically to avoid a circular dependency on today's not-yet-known close. On a day with a large overnight gap, is this cost estimate biased, and in which direction?`,
    thinking: `The theoretically right cost is bps times the NOTIONAL ACTUALLY TRADED, which is shares times roughly today's fill price, not yesterday's. Using yesterday's close as a stand-in is a reasonable approximation on an ordinary day where the price barely moved -- but on a day the stock gaps hard overnight, it's a bad one, and the error has a predictable sign: if the stock gapped up and you're buying more of it today, the true notional traded is higher than shares times yesterday's close, so the cost charge is understated. Large gap days are also disproportionately the volatile days where position sizing and realized P&L are already swinging the most, so this isn't a small, random noise term -- it's a bias concentrated exactly where it most affects the backtest's reported performance. The fix doesn't need tomorrow's information to avoid circularity: today's OPEN is known before you'd execute and is a much better stand-in for the realistic fill price than yesterday's close.`,
    answer: `Yes, biased -- on a large overnight-gap day, sizing cost off yesterday's close understates the true traded notional whenever you're trading in the direction of the gap (e.g. buying into a gap-up means the real notional traded is higher than shares times yesterday's close), so the cost charge comes in too low exactly on the highest-volatility days. Use today's open instead: it's still known before execution (no lookahead into today's close) and tracks the realistic fill price far better than yesterday's close does.`,
    python: `import pandas as pd

px = pd.DataFrame({
    "date": pd.to_datetime(["2026-05-01", "2026-05-02"]),
    "prev_close": [100.0, 100.0],
    "open": [100.1, 118.0],     # a large overnight gap up on day 2
})
shares_traded = 1000
cost_bps = 10

# cost sized off YESTERDAY's close, to avoid a circular dependency on today
cost_stale = shares_traded * px["prev_close"] * cost_bps / 1e4
# cost sized off TODAY's open -- the price actually available to trade at
cost_realistic = shares_traded * px["open"] * cost_bps / 1e4

print(px.assign(cost_stale=cost_stale, cost_realistic=cost_realistic))
# on the gap day, cost_stale is understated by roughly the size of the gap`,
    trap: `Picking yesterday's close purely to dodge a lookahead/circularity concern, without checking whether that same choice introduces a correlated bias on exactly the highest-cost, highest-volatility days.`,
    followUp: `If you have no intraday data and can't use today's open either, how would you bound the size of this bias analytically just from the historical distribution of overnight gaps?`,
  },
  {
    id: "qr-backtest-20261122-reset-pnl-on-flat",
    module: "backtest",
    title: "A vectorized backtest that zeroes cumulative P&L whenever a position is flat silently loses realized profit from earlier closed trades",
    difficulty: "warmup",
    question: `A backtest computes cumulative P&L with something like: whenever the position is zero (flat), reset the running P&L total to zero, otherwise accumulate daily P&L as usual. The idea was to "start fresh" for each new trade. What's wrong with this, and what does the resulting equity curve actually show?`,
    thinking: `P&L that was already realized and banked from a CLOSED trade is real money sitting in the account -- it doesn't evaporate just because you're not currently holding a position. Resetting the running total to zero on every flat day throws away every prior trade's profit (or loss) the moment you close out, so the cumulative P&L series only ever reflects the CURRENT open trade's performance, not the account's actual cumulative state. The visible symptom is an equity curve that keeps dropping back to (or near) zero between trades instead of compounding upward through a profitable history -- it looks like the strategy "can't hold onto gains," when really the bug is in the accounting, not the strategy. The fix is to accumulate P&L with a running cumsum over the whole history and never reset it; being flat should freeze the running total, not zero it.`,
    answer: `Resetting cumulative P&L to zero on every flat day discards all previously realized profit, so the equity curve collapses back toward zero between trades instead of compounding through the strategy's actual history. Being flat should mean the running total is just held flat (zero daily P&L added), never reset. Fix it with a plain cumulative sum over the full P&L history with no conditional reset logic tied to position state.`,
    python: `import pandas as pd

daily_pnl = pd.Series([10.0, 5.0, 0.0, -3.0, 8.0])   # 0.0 is a flat day, not a reset
position = pd.Series([1, 1, 0, 1, 1])   # flat on day 3

# BUGGY: reset the running total whenever flat -- throws away banked profit
buggy_cum = []
running = 0.0
for pnl, pos in zip(daily_pnl, position):
    running = 0.0 if pos == 0 else running + pnl
    buggy_cum.append(running)
print(buggy_cum)   # [10.0, 15.0, 0.0, -3.0, 5.0] -- the +15 from day 1-2 vanished

# CORRECT: realized P&L never resets just because you're flat today
correct_cum = daily_pnl.cumsum()
print(correct_cum.tolist())   # [10.0, 15.0, 15.0, 12.0, 20.0] -- compounds properly`,
    trap: `Reading a flat-between-trades equity curve that keeps dropping to zero as "the strategy has no persistent edge" or "high variance between trades," when it's actually an accounting bug silently deleting every trade's banked profit the moment the position closes.`,
    followUp: `How would this same kind of bug show up if P&L were tracked per-trade in a list and only the running total were reported, rather than tracked day by day -- would it be easier or harder to spot in code review?`,
  },
  {
    id: "qr-backtest-20261123-integer-share-rounding-distorts-leverage",
    module: "backtest",
    title: "Rounding continuous target weights to whole shares distorts realized leverage most severely on your smallest-notional positions",
    difficulty: "warmup",
    question: `Your vectorized backtest computes continuous target weights (e.g. 0.0347 of NAV in a given name) and converts them to whole shares by rounding, since you can't actually trade fractional shares. For a $50M book this seems like it should be immaterial. Where does it actually bite, and why does it get worse as a strategy scales down, not up?`,
    thinking: `Rounding to the nearest whole share introduces an absolute error of up to half a share's worth of notional per position, independent of how big the intended position is. For a $50M book trading a $500 stock with a 2% target weight, the intended position is $1M, or 2000 shares, and rounding to the nearest share is a relative error of roughly 0.05% -- totally immaterial. But for a small-cap sleeve or simply a much smaller book, a position sized at only a few hundred dollars (a handful of shares of an expensive stock) can see rounding error that's a large FRACTION of the intended position -- rounding 3.4 shares down to 3 is over a 10% relative error on that line, nowhere near immaterial. The absolute rounding error is roughly constant per position; it's the relative error that blows up as intended position size shrinks, which is exactly when a strategy is scaling down, running on less capital, or holding many small long-tail positions.`,
    answer: `Rounding to whole shares has roughly constant ABSOLUTE error per position (up to half a share's notional), but that turns into large RELATIVE error specifically on your smallest intended positions -- a few-hundred-dollar allocation to an expensive stock can see double-digit percent rounding error, even though the same rounding is immaterial on a multi-million-dollar position in the same stock. It bites hardest exactly when a strategy scales down or holds many small long-tail positions, not when it scales up.`,
    python: `price = 2800.0  # an expensive stock
nav = 50_000_000

# a 2% target weight -- large position, rounding is immaterial
intended_dollars_large = 0.02 * nav
shares_large = round(intended_dollars_large / price)
rel_error_large = abs(shares_large * price - intended_dollars_large) / intended_dollars_large
print(round(rel_error_large * 100, 4), "% error on the large position")

# a 0.002% target weight -- tiny long-tail position, same stock
intended_dollars_small = 0.00002 * nav
shares_small = round(intended_dollars_small / price)
rel_error_small = abs(shares_small * price - intended_dollars_small) / intended_dollars_small
print(round(rel_error_small * 100, 2), "% error on the small position")`,
    trap: `Sanity-checking share rounding error against the book's TOTAL NAV ("it's less than 0.01% of the book, fine") instead of checking it per-position, where it's concentrated entirely in the smallest allocations.`,
    followUp: `If a strategy systematically holds many small long-tail positions, how would you adjust position sizing or stock selection to avoid having rounding error eat a meaningful chunk of a whole sleeve's expected return?`,
  },
  {
    id: "qr-backtest-20261124-limit-fill-touch-vs-trade-through",
    module: "backtest",
    title: "Assuming a limit order fills the instant price TOUCHES the limit, instead of requiring price to trade THROUGH it, overstates fill rates by ignoring queue priority",
    difficulty: "hard",
    question: `Your backtest simulates a resting limit buy order as filled the moment the simulated trade tape shows any print at or below your limit price. Live, that same order sits unfilled far more often than the backtest predicted. What assumption is the backtest making that doesn't match how a real limit order book works, and how would you fix the simulation?`,
    thinking: `A limit order resting in a real order book doesn't get filled just because the market price touches its level -- it has to wait its turn behind every other order already resting at that same price level, and ahead of it at better prices, under the FIFO-style queue priority most venues use. The backtest implicitly assumes you're first in line every single time the price reaches your level, which is the single most favorable possible queue position and essentially never true in practice, especially at a popular round-number level where many other participants are also resting orders. The fix requires modeling that the price needs to trade THROUGH your level, not just touch it, by at least enough volume to exhaust the resting queue ahead of you -- which requires either an assumption about your queue position, like joining at the back when the order was placed, or actual order-book depth data if you have it, rather than just a top-of-book trade print.`,
    answer: `The backtest assumes the order instantly reaches the front of the queue the moment price touches the limit, when real limit orders have to wait behind every order resting ahead of them at that price under FIFO queue priority and only fill once enough volume trades through to exhaust that queue. Fix it by requiring the simulated tape to trade through the limit price by some modeled queue-ahead volume before marking the order filled, using actual book depth if available or a conservative queue-position assumption otherwise.`,
    python: `import pandas as pd

# tape of trades at or near our limit price of 100.00
tape = pd.DataFrame({
    "price": [100.05, 100.00, 100.00, 100.00, 100.00, 99.98],
    "size": [500, 300, 200, 150, 400, 600],
})
limit_price = 100.00
queue_ahead = 600  # volume resting ahead of our order at the limit, estimated at entry

# naive: filled the instant any print touches the limit
naive_fill_idx = tape.index[tape["price"] <= limit_price][0]
print(f"naive: filled at row {naive_fill_idx}")  # fills on the very first touch

# realistic: need cumulative volume AT the limit price to exceed the queue ahead of us
at_limit = tape["price"] == limit_price
cum_volume_at_limit = tape.loc[at_limit, "size"].cumsum()
filled_rows = cum_volume_at_limit[cum_volume_at_limit > queue_ahead]
realistic_fill_idx = filled_rows.index[0] if not filled_rows.empty else None
print(f"realistic: filled at row {realistic_fill_idx}")  # fills later, or not at all`,
    trap: `Validating the fill-rate assumption only by checking that SOME trades happened at or through the limit price historically, without ever comparing simulated fill rates against the strategy's own live fill rates once it's trading, which is the only real check on whether the queue-position assumption is realistic.`,
    followUp: `If price trades through your limit by exactly enough volume to make it a coin-flip whether you were filled, should the backtest fill the full order, a partial amount, or model it probabilistically?`,
  },
  {
    id: "qr-backtest-20261125-vectorized-vs-event-driven-engine",
    module: "backtest",
    title: "When a vectorized backtest's same-bar-fill assumptions break down badly enough that you need an event-driven simulation instead",
    difficulty: "hard",
    question: `Your signal rebalances daily and you've been happy with a vectorized backtest -- shift the signal, multiply by next-bar returns, done. Now you're prototyping a strategy that reacts to intraday order flow and manages a resting limit order that might get partially filled, cancelled, and re-priced multiple times within the same day. Does the same vectorized approach still work, and if not, what's actually different about what you now need?`,
    thinking: `A vectorized backtest represents exactly one decision per bar -- lag the signal, apply one return -- which is fine as long as the only question each period is "what weight do I hold." The new strategy has several decisions that happen WITHIN a single bar and depend on each other's exact order: has price moved past the limit yet, did the order fill before or after a cancel, how much size is left after a partial fill. A single row per bar has no way to represent that sequence, because the outcome genuinely depends on the path of events, not just the bar's aggregate open/high/low/close. That path dependency is exactly what an event-driven engine is built for -- it processes individual events, ticks or order-book updates, one at a time in their real chronological order and updates strategy state incrementally, at the cost of being far slower and much harder to vectorize or parallelize than the shift-and-multiply approach.`,
    answer: `No, vectorized backtesting stops being sufficient here. A vectorized engine represents one decision per bar, which has no way to encode a sequence of within-bar events like a partial fill, a cancel, and a re-price that each depend on exactly when the prior ones occurred. That's inherently path-dependent, event-by-event state, which only an event-driven simulation can represent correctly, processing ticks or order-book updates one at a time in actual chronological order and updating strategy state incrementally. The tradeoff is speed: event-driven simulation is much slower and harder to vectorize, so it's worth paying for only once the strategy's logic genuinely depends on within-bar sequencing, not merely because the data itself is intraday.`,
    trap: `Trying to approximate within-bar path dependency by adding more granular bars to a still-fundamentally-vectorized engine, like switching from daily to one-minute bars -- that shrinks the problem but doesn't remove it, since the same single-state-per-bar limitation just recurs at a finer timescale.`,
    followUp: `If you only need to correctly model ONE within-bar behavior, like a stop-loss that might trigger intrabar, is there a lighter-weight fix short of a full event-driven rewrite?`,
  },
  {
    id: "qr-backtest-20261126-dollar-neutral-cumprod-leverage-drift",
    module: "backtest",
    title: "Compounding a dollar-neutral book's blended long-minus-short return with cumprod() silently lets gross leverage drift away from its target",
    difficulty: "core",
    question: `You backtest a dollar-neutral long-short book by computing one daily return series -- long leg return minus short leg return -- and compounding it with (1 + r).cumprod() to get a NAV curve, the same way you would for a long-only strategy. What assumption does this quietly bake in that a dollar-neutral book was never supposed to make?`,
    thinking: `Compounding via cumprod on a single return series implicitly means 100% of yesterday's ending capital gets reinvested into today's identical exposure, which is exactly right for a long-only fund where all your capital sits in the position. But a dollar-neutral book's short leg isn't "capital you have invested" in the same sense -- the short proceeds sit as collateral, and the position you actually hold is long notional equal to short notional, both sized off some fraction of total capital, not literally 100% long and 100% short of your entire NAV compounding together. If the long and short legs individually drift in value at different rates, cumprod-ing one blended return as if the whole NAV rides on both legs together quietly lets the book's effective gross leverage drift away from its intended target -- the dollar-neutral STRUCTURE, equal long and short dollars, erodes silently as one side's returns compound faster than the other's, and a naive single-series cumprod never rebalances back to flat, so by month six your "dollar-neutral" backtest might actually be running well above the 1x-long/1x-short gross you intended.`,
    answer: `Compounding one blended long-minus-short return series with cumprod() implicitly reinvests gains back into both legs at their current, drifted proportions, as if the whole NAV always rides on the position together -- fine for long-only, but wrong for dollar-neutral, where the long and short legs are each supposed to be rebalanced back to equal dollar notional, not left to compound independently. Without an explicit rebalance step, gross leverage silently drifts away from its 1x-long/1x-short target as one leg outgrows the other.`,
    python: `import pandas as pd
import numpy as np

np.random.seed(0)
n_days = 252
long_returns = pd.Series(np.random.normal(0.0008, 0.01, n_days))
short_returns = pd.Series(np.random.normal(0.0002, 0.01, n_days))

# naive: blend into one return series and cumprod it like a long-only book
blended = long_returns - short_returns
nav_naive = (1 + blended).cumprod()

# better: track each leg's own notional explicitly, rebalanced to equal
# dollars at the start of every day, so gross exposure never silently drifts
long_notional = short_notional = 1.0
daily_pnl = []
for r_long, r_short in zip(long_returns, short_returns):
    pnl = long_notional * r_long - short_notional * r_short
    daily_pnl.append(pnl)
    # reset both legs back to equal notional for tomorrow -- the explicit
    # rebalance step a single-series cumprod never performs
    long_notional = short_notional = 1.0 + sum(daily_pnl)

nav_rebalanced = 1 + pd.Series(daily_pnl).cumsum()
print(nav_naive.iloc[-1], nav_rebalanced.iloc[-1])
# the two NAV curves diverge over the year -- the naive one silently let the
# book's effective gross exposure drift away from 1x-long/1x-short`,
    trap: `This looks completely fine in a quick backtest check because both NAV curves start identically and often end up close in magnitude over a short window -- the drift compounds slowly and is easy to miss until you specifically check realized gross exposure over time, not just the final Sharpe.`,
    followUp: `If you rebalance back to equal notional every day, you've implicitly assumed free, instant, costless rebalancing -- how would you estimate the turnover cost of actually maintaining that in a live book?`,
  },
  {
    id: "qr-backtest-20261127-equal-weight-vs-position-weighted-return-series",
    module: "backtest",
    title: "Averaging every name's return equally gives a different number than the book's actual position-weighted return -- and only one answers how your money did",
    difficulty: "core",
    question: `A researcher reports a backtest's daily performance as the simple cross-sectional average of every held name's return each day: df.groupby("date")["ret"].mean(). The PM asks why that doesn't match the Sharpe computed from the actual portfolio's day-by-day NAV changes, which uses each position's actual dollar weight. Which number is right, and why do they diverge?`,
    thinking: `Ask what each calculation is actually a statistic of. The equal-weighted cross-sectional average answers "if I'd put the same dollar amount in every name this signal touched, how did that basket do" -- a statement about the signal's average quality across names, useful for research diagnostics like decile spread or average IC. The position-weighted return, built from actual NAV changes, answers "how did the money I actually put at risk do" -- the only number that reflects the real portfolio, with whatever conviction-weighting, risk-scaling, or position-limit logic the construction process actually applied. They diverge whenever position sizes aren't equal, which in any real strategy is the normal case: if the book puts several times the capital into its highest-conviction names, a bad day concentrated in those names hurts the position-weighted return much more than the equal-weighted average, which treats every name's return as equally important regardless of how much capital was actually behind it. Reporting the equal-weighted number as if it were the strategy's Sharpe overstates diversification benefit whenever position sizing is uneven, and reporting the position-weighted number as if it told you about signal quality in isolation conflates sizing skill with signal skill -- the two numbers answer different questions and a real tearsheet needs both, labeled for what they are.`,
    answer: `The equal-weighted cross-sectional average measures the signal's average quality across every name it touched, independent of how much capital was actually allocated to each -- useful as a research diagnostic. The position-weighted return, built from real NAV changes, measures how the actual capital at risk performed, reflecting whatever conviction-weighting or risk-scaling the construction logic really applied. They diverge whenever position sizes are uneven, which is the normal case: a bad day concentrated in the largest positions hurts the position-weighted number much more than the equal-weighted one. Only the position-weighted series is the strategy's real performance; the equal-weighted average answers a different, narrower question about signal quality and shouldn't be reported as if it were the book's Sharpe.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-01", periods=4)
df = pd.DataFrame({
    "date": list(dates) * 3,
    "ticker": ["A"] * 4 + ["B"] * 4 + ["C"] * 4,
    "ret": [0.01, -0.02, 0.03, -0.10,   # A: the book's highest-conviction name
            0.00, 0.01, -0.01, 0.02,    # B: a small position
            0.01, 0.00, 0.02, -0.01],   # C: a small position
    "weight": [0.6, 0.6, 0.6, 0.6,      # A gets most of the book's capital
               0.2, 0.2, 0.2, 0.2,
               0.2, 0.2, 0.2, 0.2],
})

equal_weighted = df.groupby("date")["ret"].mean()

# vectorized position-weighted average: sum(ret*weight) / sum(weight) per day
df["w_ret"] = df["ret"] * df["weight"]
sums = df.groupby("date")[["w_ret", "weight"]].sum()
position_weighted = sums["w_ret"] / sums["weight"]

print("equal-weighted:    ", equal_weighted.round(4).to_numpy())
print("position-weighted: ", position_weighted.round(4).to_numpy())
# day 4's -10% in A, the highest-conviction name, drags the position-weighted
# series much further down than the equal-weighted average admits`,
    trap: `Reporting the equal-weighted average as the strategy's official Sharpe because it's simpler to compute from a long-format signal table, without reconstructing the actual position-weighted NAV path. It systematically understates real drawdown risk whenever the book concentrates capital in its highest-conviction names, which is usually the entire point of having conviction-weighting in the first place.`,
    followUp: `Could a strategy show a great equal-weighted Sharpe but a mediocre position-weighted Sharpe even with sensible conviction-weighting, not because of a bug but structurally? (Yes -- if the construction process systematically puts the least capital behind the names that end up performing best, because conviction was miscalibrated or sized on something other than true expected return, the equal-weighted average still credits those names fully while the position-weighted return barely benefits from them; that gap is itself a diagnostic that sizing and signal quality aren't well aligned.)`,
  },
  {
    id: "qr-backtest-20261128-short-squeeze-slippage-asymmetry",
    module: "backtest",
    title: "Flat slippage charges the same cost on a quiet day and a short-squeeze day -- and the backtest's own flatness is the tell",
    difficulty: "hard",
    question: `Your backtest charges a flat 5bps of slippage on every trade, long or short, entry or exit, regardless of market conditions. For a short-biased strategy that occasionally gets caught in a short squeeze -- a stock spiking hard while you're trying to buy back shares to close the short -- what does the flat slippage assumption miss, and how would you tell from the backtest alone that it's missing something?`,
    thinking: `Slippage isn't a property of the trade direction in isolation, it's a property of how much liquidity you're demanding relative to what's available at that moment, and those two things are strongly correlated with exactly the conditions that make squeezes happen. A flat bps cost implicitly assumes the order book looks the same on an ordinary day and on a day when a stock is up 40% and everyone who's short is trying to cover at once -- but a squeeze is precisely a liquidity crisis on the buy side, with the price actively running away from you as you try to execute, which is a fundamentally different, much higher cost than crossing a normal day's spread. Because the flat-cost backtest can't see this, it will show clean, bounded losses on squeeze days that are capped at "however badly the price moved, plus 5bps" -- when a live trader covering into that squeeze would have paid materially more to actually get filled, especially if trying to cover a large position relative to that day's volume. The tell in the backtest itself: the worst days for a short book should show covering costs that scale with how violent and illiquid the move was, not a cost that's a constant small fraction regardless of how extreme the day gets -- if your worst short-covering days all show almost exactly 5bps of modeled cost despite wildly different price moves, that flatness is itself evidence the cost model isn't capturing what actually happens in a squeeze.`,
    answer: `Flat slippage assumes the same liquidity conditions apply regardless of trade direction or market state, but a squeeze is specifically a liquidity crisis on the side you need to trade -- buying back a short while the price runs away is categorically more expensive than a normal-day cover, not just a bigger version of the same cost. The backtest signature to look for: if your worst short-covering days all show nearly identical, small modeled slippage despite very different price moves, that flatness itself is evidence the cost model can't see the squeeze. Model it with a cost that scales with the size of the adverse move and your position's share of that day's volume, not a constant rate.`,
    python: `import numpy as np
import pandas as pd

days = pd.Index(range(8), name="day")
price_move_pct = pd.Series([0.5, -0.5, 1.0, 15.0, -1.0, 0.5, 22.0, -0.5], index=days)
covering_short = pd.Series([False, True, False, True, True, False, True, False], index=days)

# flat model: same slippage regardless of how violent the move was
flat_slippage_bps = pd.Series(5.0, index=days)

# squeeze-aware model: scale slippage by the adverse move's size when covering
# a short into a spike -- a crude proxy for "liquidity got much worse here"
squeeze_slippage_bps = np.where(
    covering_short & (price_move_pct > 5.0),
    50.0 + 2.0 * price_move_pct,   # cost grows with how extreme the squeeze is
    5.0,
)

print(pd.DataFrame({
    "price_move_pct": price_move_pct,
    "covering_short": covering_short,
    "flat_bps": flat_slippage_bps,
    "squeeze_aware_bps": squeeze_slippage_bps,
}))
# days 3 and 6: flat model is blind to the squeeze; squeeze-aware model
# charges dramatically more, which is what actually happened live`,
    trap: `"Fixing" this by raising the flat slippage rate uniformly (say from 5bps to 15bps) to be more conservative overall -- that overstates cost on the large majority of ordinary days while still understating it on the rare, extreme squeeze days that actually matter most for a short book's tail risk, smoothing away the exact asymmetry that needed modeling.`,
    followUp: `Would this same asymmetry apply to a long-only strategy buying into a stock that's crashing, or is it specific to shorts and squeezes? (The same liquidity-crisis logic applies, just mirrored -- a long-only strategy forced to sell into a crash faces the same kind of adverse, liquidity-starved execution, so the fix generalizes to "slippage should scale with how extreme and one-sided the move is," not to shorts specifically.)`,
  },
  {
    id: "qr-backtest-20261129-same-bar-signal-lookahead-vectorized-pnl",
    module: "backtest",
    title: "Multiplying today's signal by today's own return in a vectorized backtest trades on a return the signal hasn't actually seen yet",
    difficulty: "warmup",
    question: `Your vectorized backtest computes strategy_returns = signal * daily_returns, where signal[t] is built entirely from data available at the close of day t, and daily_returns[t] is the close-to-close return realized ON day t. What's wrong with this line, and how do you fix it?`,
    thinking: `signal[t] is only known once day t's close has printed -- so the earliest you could actually ACT on it is the next bar, day t+1. But daily_returns[t] is the return realized FROM day t-1's close TO day t's close, which already happened before signal[t] even existed. Multiplying them together means the backtest is crediting the strategy with a return that occurred before the information used to generate the trade was available -- a one-bar look-ahead baked directly into the P&L formula itself, not in the signal construction. The fix is to shift the signal forward by one period before multiplying, so the position held during day t's return is whatever the signal said AT THE END of day t-1: strategy_returns = signal.shift(1) * daily_returns. This is one of the most common and easiest-to-miss backtest bugs precisely because the line of code looks completely natural -- "signal times return" reads correctly in English even though the timestamps underneath don't actually line up.`,
    answer: `signal[t] uses information only available at day t's close, but daily_returns[t] is the return realized ending at day t's close -- multiplying them credits the strategy with a return that happened before the signal existed. Fix it by shifting the signal forward one bar before multiplying: strategy_returns = signal.shift(1) * daily_returns, so the position applied to day t's return is whatever the signal said as of the END of day t-1, the earliest it could actually have been traded on.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-01", periods=5, freq="D")
signal = pd.Series([1, 1, -1, -1, 1], index=dates)        # known at each day's close
daily_returns = pd.Series([0.01, -0.02, 0.015, -0.01, 0.02], index=dates)

# WRONG: signal[t] paired with daily_returns[t] -- look-ahead, signal[t]
# didn't exist yet when day t's return was realized
leaky_strategy_returns = signal * daily_returns

# CORRECT: lag the signal one bar so day t's return is paired with what
# was knowable at the END of day t-1, the earliest actionable moment
honest_strategy_returns = signal.shift(1) * daily_returns

print(pd.DataFrame({
    "signal": signal,
    "daily_return": daily_returns,
    "leaky_pnl": leaky_strategy_returns,
    "honest_pnl": honest_strategy_returns,   # first value is NaN -- no position yet
}))`,
    trap: `Checking this by eyeballing whether total cumulative P&L "looks reasonable" -- a one-bar look-ahead on a trending or autocorrelated signal often makes the backtest look BETTER (smoother, higher Sharpe), not obviously broken, since the strategy keeps getting lucky one bar early, which is exactly why this bug survives casual review and needs to be checked directly in the code, not inferred from how good the results look.`,
    followUp: `If you also have transaction costs that depend on a trade happening (comparing today's position to yesterday's), do those need to be computed from the lagged signal or the raw signal? (From the lagged (shifted) signal, i.e. the actual position being held -- the point of the shift is that it represents the position you really trade into and hold through day t's return, so position changes, and therefore the costs they trigger, should be measured on that same lagged series, not on the raw, not-yet-actionable signal.)`,
  },
  {
    id: "qr-backtest-20261130-unlimited-short-availability-assumption",
    module: "backtest",
    title: "Assuming unlimited short availability at a flat borrow fee ignores hard-to-borrow names that are simply unavailable to short on a given day",
    difficulty: "core",
    question: `Your long-short backtest charges a flat annualized borrow fee on every short position and otherwise assumes you can always put on any short, at any size, whenever the signal wants one. The strategy looks great historically but underperforms badly once live. What's a likely culprit that a flat borrow fee assumption completely misses?`,
    thinking: `A flat fee only captures the COST of borrowing shares, not the AVAILABILITY of them -- a meaningful fraction of names, especially small-caps, recent IPOs, or anything with heavy existing short interest, periodically have zero shares locatable to borrow at any price, which means the position the backtest assumed you put on simply could not have been established live, not just that it would've cost more. This is a feasibility gap, not a cost-model gap: a backtest that only models borrow COST will silently keep "shorting" names that were actually unshortable on specific dates, systematically overstating historical performance by including trades that were never really available, in exactly the direction that benefits backtest results (the stock that's hardest to borrow is often also the one with the richest short alpha, so skipping the infeasible shorts disproportionately removes your best-looking trades).`,
    answer: `A flat fee models the COST of borrowing but not whether shares are AVAILABLE to borrow at all -- plenty of names, especially hard-to-borrow small caps, periodically have zero locatable supply, meaning the short the backtest put on could never have been established live. This is a feasibility problem, not just a mispriced cost, and it's biased in the worst direction: the names that are hardest to borrow often carry the richest short alpha, so ignoring availability disproportionately inflates backtest performance by keeping your best, least-shortable trades.`,
    trap: `Fixing this by just raising the flat borrow fee uniformly to "approximate" hard-to-borrow costs -- that still treats it as a pricing problem, when the real issue for the worst-case names is a zero-availability constraint, not a higher price; a name you genuinely couldn't borrow at 50% annualized fee is just as unshortable at 500%, so no single fee adjustment fixes an availability problem.`,
    followUp: `If you don't have historical locate/availability data, how would you approximate which historical shorts were likely infeasible? (Proxy it with short interest relative to float and days-to-cover, flagging names in the most crowded percentile as likely-unavailable on the days they were most heavily shorted, and separately report performance with and without those names to bound how much of your edge depends on trades you may not have actually been able to execute.)`,
  },
  {
    id: "qr-backtest-20261201-nav-cash-flow-contamination",
    module: "backtest",
    title: "pct_change() on a NAV series that includes intra-day cash contributions misattributes a cash event as investment return",
    difficulty: "hard",
    question: `Your backtest tracks the fund's net asset value (NAV) day by day and computes daily return as NAV.pct_change(). On the day you simulate adding fresh capital mid-backtest, the "return" spikes even though no position actually gained value that day. What's the bug, and how should daily return be computed instead?`,
    thinking: `pct_change() on a raw NAV series silently assumes every change in NAV came from investment performance -- but NAV can also move because money was added or withdrawn, which has nothing to do with how well the strategy performed. If you inject new capital mid-backtest (modeling an investor subscription, say), NAV jumps up for a reason that's pure cash flow, and a naive pct_change() reports that jump as if the existing positions had suddenly become more valuable. This is exactly the distinction between time-weighted return (TWR, which measures the strategy's actual performance by excluding the effect of cash flows) and money-weighted/dollar-weighted return (which blends performance with the investor's own timing of deposits and withdrawals) -- for evaluating the STRATEGY itself, you want TWR, not a return number contaminated by when capital happened to move. The standard fix is to compute return over each sub-period between cash flows using (ending value minus cash flow) divided by beginning value, then geometrically link those sub-period returns together -- the cash flow is subtracted out of the numerator before the ratio is taken, so it never gets counted as performance.`,
    answer: `Differencing a NAV series that includes cash contributions treats every dollar of new capital as if it were investment gain, which is wrong -- that's money-weighted contamination, not the strategy's actual performance. Compute time-weighted return instead: break the series into sub-periods bounded by each cash flow, calculate each sub-period's return as (ending value minus that period's cash flow) over beginning value, and geometrically chain the sub-period returns together so cash movements never get counted as gains or losses.`,
    python: `import pandas as pd

nav = pd.Series([1_000_000, 1_010_000, 1_020_000, 1_520_000, 1_535_000],
                index=pd.date_range("2024-01-01", periods=5, freq="D"))
# a $500,000 capital contribution landed on day index 3 -- pure cash flow, not P&L
cash_flow = pd.Series([0, 0, 0, 500_000, 0], index=nav.index)

# WRONG: naive pct_change treats the whole $500k jump as a 48.7% one-day "return"
naive_ret = nav.pct_change()
print(naive_ret.round(4).tolist())
# [nan, 0.01, 0.0099, 0.4902, 0.0099]  <-- day 3 is contaminated by the contribution

# RIGHT: time-weighted return subtracts the period's cash flow from the ending
# value before taking the ratio, so the contribution itself contributes zero "return"
beginning_value = nav.shift(1)
twr_period = (nav - cash_flow - beginning_value) / beginning_value
print(twr_period.round(4).tolist())
# [nan, 0.01, 0.0099, 0.0099, 0.0099]  <-- day 3 now correctly reads as ordinary performance

cumulative_twr = (1 + twr_period.dropna()).cumprod().iloc[-1] - 1
print(round(cumulative_twr, 4))`,
    trap: `Assuming NAV.pct_change() is a safe shortcut for "the strategy's return" just because it's one line of pandas -- it's only correct when NAV moves purely from investment performance; the instant your simulation (or a live fund) adds or removes capital between measurement dates, that line silently blends cash-flow timing into what's supposed to be a pure performance number.`,
    followUp: `Would this same bug show up if you instead tracked returns as a weight vector (position sizes as a fraction of capital) rather than a raw dollar NAV? (Less directly -- weight-based accounting already normalizes by current capital each period, so a contribution that's immediately redeployed pro-rata across existing weights doesn't distort the return the same way; the NAV-differencing bug specifically comes from working in raw dollars across a cash event, which is why many backtest engines prefer to reason in returns-and-weights space and only convert to dollar P&L at the reporting layer.)`,
  },
  {
    id: "qr-backtest-20261202-lookback-slice-off-by-one",
    module: "backtest",
    title: "iloc[i-20:i] vs iloc[i-19:i+1]: two 20-row windows, two different lookback definitions",
    difficulty: "warmup",
    question: `You compute a 20-day rolling feature manually with df["price"].iloc[i-20:i] inside a loop meant to avoid pandas' built-in rolling(). Does that slice include day i (today) in the 20-day window, or only the 20 days strictly before it?`,
    thinking: `Python slice semantics are the whole answer here: iloc[i-20:i] is a half-open range, it includes the start index i-20 and excludes the stop index i, so it covers exactly the 20 rows from i-20 up to but NOT including i -- today's row is excluded. That's usually exactly what you want for a lookback feature meant to be known as of yesterday's close (no lookahead), but it's easy to get backwards: writing iloc[i-19:i+1] also gives you 20 rows, but THIS version DOES include today, a completely different (and for most live features, incorrect) definition. The fix for ever getting confused about this isn't memorizing slice arithmetic under pressure, it's checking a tiny concrete example: print the actual dates included and count them, rather than trusting the index arithmetic by eye, especially with an off-by-one this easy to get subtly wrong in either direction.`,
    answer: `iloc[i-20:i] excludes day i -- it's 20 rows strictly before today, from i-20 up to but not including i, which is usually the right no-lookahead definition for a lookback feature. The easiest way to confirm you have the boundary right in practice is to print the actual slice on a small example and count or verify the dates, rather than trusting the arithmetic from memory.`,
    python: `import pandas as pd

prices = pd.Series(range(100, 130), index=pd.date_range("2026-01-01", periods=30))

i = 25  # pretend "today" is the 25th row (0-indexed)

# excludes today -- 20 rows strictly BEFORE day i
lookback_no_today = prices.iloc[i - 20:i]
print("window length:", len(lookback_no_today))             # 20
print("last date in window:", lookback_no_today.index[-1])  # day i-1, not day i

# includes today -- a different definition, 20 rows ENDING at day i
lookback_with_today = prices.iloc[i - 19:i + 1]
print("window length:", len(lookback_with_today))             # also 20
print("last date in window:", lookback_with_today.index[-1])  # day i itself`,
    trap: `Assuming two slices that both happen to produce "20 rows" must be the same 20 rows -- iloc[i-20:i] and iloc[i-19:i+1] are both length-20 windows but represent two different, one-day-shifted definitions of the lookback, and silently using the wrong one is exactly the kind of off-by-one that smuggles a day of lookahead into an otherwise careful hand-rolled rolling calculation.`,
  },
  {
    id: "qr-backtest-20261203-total-return-strategy-vs-price-return-benchmark",
    module: "backtest",
    title: "Marking the strategy leg in total-return terms but the benchmark in price-return terms manufactures alpha out of the dividend yield gap alone",
    difficulty: "hard",
    question: `Your long-only equity strategy's NAV is built from total-return prices (dividends reinvested), which is standard and correct for measuring the strategy's own realized return. You compare it against a benchmark index pulled from a PRICE-return data feed (no dividends). Over a multi-year backtest, your strategy shows a consistent few percent a year of "alpha" over the benchmark even when its holdings closely track the index. Is that real skill?`,
    thinking: `Total-return and price-return are measuring two different things by construction, not two competing estimates of the same thing: total return equals price appreciation PLUS reinvested dividends, while price return captures only the first piece. If your strategy's holdings are economically similar to the benchmark's, the two should track closely in price-return terms, but they can't track closely when one series has quietly added a dividend yield's worth of extra return and the other hasn't -- that gap is just the accounting difference between the two return definitions, with nothing to do with security selection or timing skill. A broad equity index yielding roughly 2% a year will mechanically show close to 2% a year of "outperformance" against its own price-return cousin, every single year, regardless of what the portfolio manager actually did. The fix is a convention check, not a performance question: use total-return data (or price-return data) consistently on BOTH legs of any comparison, never a mix.`,
    answer: `Not necessarily, and probably not -- total return (price plus reinvested dividends) and price return (price only) are different accounting definitions, not two measurements of the same underlying skill, so comparing a total-return strategy NAV against a price-return benchmark bakes in the dividend yield gap as apparent alpha before any actual security selection or timing is considered. A broad-market dividend yield of roughly 2% a year will mechanically show up as about 2% a year of "outperformance" against a price-return benchmark, every year, with zero skill involved. Fix it by using the same return convention -- total-return or price-return, consistently -- on both legs of the comparison.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
n_days = 252 * 3
dates = pd.date_range("2024-01-01", periods=n_days, freq="B")

# one true underlying price path, shared by both legs
price_return = pd.Series(rng.normal(0.0003, 0.01, n_days), index=dates)
price_index = (1 + price_return).cumprod()

dividend_yield_annual = 0.02  # a plain broad-equity dividend yield
daily_div = dividend_yield_annual / 252

# the strategy's OWN nav correctly uses total return (price + dividends)
strategy_nav = (1 + price_return + daily_div).cumprod()

# but the benchmark is pulled from a PRICE-return index feed (no dividends)
benchmark_price_nav = price_index

strategy_cagr = strategy_nav.iloc[-1] ** (252 / n_days) - 1
benchmark_cagr = benchmark_price_nav.iloc[-1] ** (252 / n_days) - 1
print("strategy CAGR (total-return):      ", round(strategy_cagr, 4))
print("benchmark CAGR (price-return only):", round(benchmark_cagr, 4))
print("'alpha', entirely from the dividend-yield gap:", round(strategy_cagr - benchmark_cagr, 4))
# comes out close to the 2% dividend yield assumed above -- not skill`,
    trap: `Treating a positive number in an "alpha vs benchmark" column as self-evidently good news without first checking that both legs of the comparison were pulled from data feeds using the SAME return convention -- a consistent total-return-vs-price-return mismatch produces a steady, believable-looking outperformance number that will survive casual review for a long time before anyone checks where it's actually coming from.`,
    followUp: `Would this same mismatch show up as a Sharpe ratio difference, or only in the raw return comparison? (Both, but less dramatically in Sharpe -- the dividend gap adds roughly the same small positive drift every day, which barely changes volatility, so it inflates both mean return and, to a lesser extent, Sharpe; it's most visible and most misleading in the raw CAGR or "alpha vs benchmark" comparison, which is usually the number that gets reported first.)`,
  },
  {
    id: "qr-backtest-20261204-fifo-vs-lifo-lot-matching-realized-pnl",
    module: "backtest",
    title: "FIFO vs LIFO lot matching changes realized P&L when you close a position built from multiple fills at different prices",
    difficulty: "warmup",
    question: `Your backtest built a 300-share long position across three separate fills at different prices, then sells 150 shares. Your vectorized P&L engine just uses the position's running average cost to mark the sale. A colleague's event-driven simulator uses FIFO lot matching instead, and the two report different realized P&L for that exact sale. Which one is "right," and why does it matter which convention your backtest picks?`,
    thinking: `There isn't a universally "correct" lot-matching convention in an absolute sense -- average cost, FIFO, and LIFO are all internally consistent accounting choices, and which one is right depends on what you're trying to match. If you're trying to match how your actual broker or fund accounting reports realized P&L (most brokerages default to FIFO for tax-lot purposes unless you elect otherwise), using average cost in your backtest means your simulated realized P&L and trade-level attribution will diverge from what live trading will actually produce, even on an identical sequence of fills. The difference only shows up when a position is partially closed -- a full close of the whole 300 shares gives the same TOTAL realized P&L under every convention, since total proceeds minus total cost basis is convention-independent; it's only the ALLOCATION of that total across which specific shares get "sold first" that differs, which matters for tax-lot reporting and for any analysis that slices P&L by individual trade rather than by net position.`,
    answer: `All three conventions (average cost, FIFO, LIFO) agree on total realized P&L once a position is FULLY closed, since that just nets total proceeds against total cost basis -- they only disagree on the partial-close allocation, i.e. which specific lot's cost basis gets charged against which specific shares sold. The convention matters because it should match whatever your live broker or fund accounting actually uses (commonly FIFO), so backtested per-trade P&L and tax-lot attribution stay comparable to what live trading will report, rather than being an artifact of whichever convention happened to be convenient to code.`,
    python: `from collections import deque

shares_sold, sale_price = 150, 13.0

def fifo_realized_pnl(lots: deque, shares_sold: int, sale_price: float) -> float:
    realized = 0.0
    remaining = shares_sold
    while remaining > 0:
        lot_shares, lot_price = lots[0]
        matched = min(lot_shares, remaining)
        realized += matched * (sale_price - lot_price)  # FIFO: oldest lot first
        remaining -= matched
        if matched == lot_shares:
            lots.popleft()
        else:
            lots[0] = (lot_shares - matched, lot_price)
    return realized

avg_cost = (100 * 10.0 + 100 * 12.0 + 100 * 11.0) / 300  # 11.0
avg_cost_pnl = shares_sold * (sale_price - avg_cost)

fifo_lots = deque([(100, 10.0), (100, 12.0), (100, 11.0)])  # (shares, price)
fifo_pnl = fifo_realized_pnl(fifo_lots, shares_sold, sale_price)

print("average-cost realized P&L:", avg_cost_pnl)  # 150 * (13 - 11) = 300.0
print("FIFO realized P&L:        ", fifo_pnl)      # all of lot 1 plus half
# of lot 2: 100*(13-10) + 50*(13-12) = 300 + 50 = 350.0 -- a real $50 gap`,
    trap: `Assuming a backtest's choice of lot-matching convention is just an implementation detail that "averages out." It doesn't, for any analysis done at the per-trade or per-lot level (tax-lot attribution, trade-level Sharpe, per-position holding-period P&L) -- it only washes out once you aggregate all the way up to total realized P&L on a fully closed position.`,
  },
  {
    id: "qr-backtest-20261205-sip-latency-vs-direct-feed",
    module: "backtest",
    title: "SIP latency vs a direct feed: the backtest's fill-quality ceiling is set by which feed's timestamps it trusts",
    difficulty: "core",
    question: `A backtest simulates fills against the consolidated NBBO (the SIP feed) at each decision timestamp. Live, the same strategy connects to a direct exchange feed instead. The backtest's assumed fill quality looks noticeably better than what the strategy actually achieves live, even after accounting for fees and a reasonable slippage model. What systematic gap does this overlook?`,
    thinking: `The SIP consolidates quotes from every exchange and republishes them, and that consolidation step takes real time -- on the order of low single-digit milliseconds, still nonzero today -- so the SIP's NBBO at any instant reflects the market slightly in the past relative to what a direct-feed subscriber already knows. A backtest that times its fills off SIP timestamps implicitly assumes the strategy sees the market as fast as the slowest, most-aggregated public view of it, when a live strategy on a direct feed actually sees each exchange's own quotes before the SIP finishes stitching them together. This isn't a slippage-model problem in the usual sense (ADV, order size, spread) -- it's a latency assumption baked into which feed's clock the backtest trusts, and it overstates fill quality in exactly the fast-moving, liquidity-sensitive regime where the SIP/direct-feed gap matters most.`,
    answer: `The SIP aggregates and republishes quotes from every exchange, which takes real time -- on the order of milliseconds -- so SIP timestamps lag what a direct-feed subscriber already knew. A backtest that assumes SIP-speed market awareness overstates achievable fill quality relative to live trading on a direct feed, especially in fast-moving names; model that latency explicitly, or backtest against direct-feed data, rather than treating the feed choice as a detail the slippage model absorbs.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n = 1000
mid_price = pd.Series(100 + np.cumsum(rng.normal(scale=0.01, size=n)))

# model SIP lag as a fixed number of ticks: the "SIP view" at tick i is
# really the direct-feed market as of tick i - lag, not tick i itself
sip_lag_ticks = 3
sip_view = mid_price.shift(sip_lag_ticks)

decision_tick = 500
backtest_assumed_price = sip_view.iloc[decision_tick]   # what a SIP-timed backtest treats as "now"
actual_direct_feed_price = mid_price.iloc[decision_tick]  # what a direct-feed strategy sees live

print("SIP-timed backtest's assumed price:", round(backtest_assumed_price, 4))
print("actual direct-feed price:          ", round(actual_direct_feed_price, 4))
print("gap the backtest doesn't model:    ", round(actual_direct_feed_price - backtest_assumed_price, 4))`,
    trap: `Assuming this latency gap only matters for literal microstructure/HFT strategies. Even a slower signal still fills against whatever feed the live system actually uses, and a backtest's feed choice silently sets a ceiling on how good its fill-quality assumption can possibly be, regardless of how unhurried the strategy's own decision frequency is.`,
    followUp: `Is modeling a fixed SIP lag enough, or does the lag itself vary? (It varies -- SIP latency depends on venue, time of day, and message volume, so a fixed-lag model is a reasonable first-order correction but still understates the problem on the busiest, most volatile days, which is exactly when fill quality matters most.)`,
  },
  {
    id: "qr-backtest-20261206-diff-vs-shift-return-weight",
    module: "backtest",
    title: "weights.diff() answers \"how big was today's trade,\" not \"how much was I exposed to today's return\"",
    difficulty: "core",
    question: `A teammate is debugging why their vectorized long-short backtest shows wildly smaller returns than expected. Their P&L line is daily_pnl = weights.diff() * returns, summed across names. Diagnose what that line is actually computing, versus what it should be.`,
    thinking: `weights.diff() is today's weight minus yesterday's -- the size of the TRADE made today, which is exactly the right quantity for computing turnover or transaction costs, not for computing how much of today's return you actually earned. The return earned on a position over a day is the SIZE OF THE POSITION HELD during that day times that day's return, and the position held during today, before any rebalance at today's close, is yesterday's weight carried forward: weights.shift(1). Using diff() instead means a day with no rebalance at all (diff = 0) reports zero P&L even if a large, unchanged position sat through a big price move -- the backtest systematically shows P&L only on days a trade happens to occur, which for most strategies that don't rebalance every single day makes total P&L look tiny and artificially choppy. It's the mirror image of the classic signal-lagging mistake (forgetting to shift a signal before trading it), except the bug lives in which array answers "how much was I exposed to this return," not in which array answers "could I have known this in advance" -- a subtly different failure mode even though both involve misusing a shift/diff pair.`,
    answer: `weights.diff() is today's weight minus yesterday's -- the size of today's TRADE, the right input for turnover or transaction-cost calculations, not for daily P&L. P&L on a given day is the position you were HOLDING during that day (yesterday's weight, carried forward via weights.shift(1)) times that day's return. Using diff() instead means a day with no rebalance (diff = 0) reports zero P&L even if a large position sat through a big move, so the backtest systematically shows P&L only on days a trade happens to occur -- fix it with daily_pnl = weights.shift(1) * returns, reserving weights.diff().abs() separately for turnover and cost.`,
    python: `import pandas as pd

dates = pd.date_range("2026-01-01", periods=5, freq="B")
weights = pd.Series([0.10, 0.10, 0.10, 0.25, 0.25], index=dates)  # one rebalance
returns = pd.Series([0.01, 0.02, -0.01, 0.015, -0.02], index=dates)

# WRONG: diff() is the size of the TRADE, not the exposure held that day --
# three of these five days get zero P&L just because nothing was traded
wrong_pnl = weights.diff() * returns
print("wrong (diff-based) pnl:", wrong_pnl.round(4).tolist())

# RIGHT: the position held DURING a day is yesterday's weight, carried
# forward -- shift(1) answers "what was I exposed to going into today"
right_pnl = weights.shift(1) * returns
print("right (shift-based) pnl:", right_pnl.round(4).tolist())

# diff() is still exactly the right tool, just for a different question:
turnover = weights.diff().abs()
print("turnover (correct use of diff):", turnover.round(4).tolist())`,
    trap: `Noticing the backtest's returns look "too smooth" or "too small" and reaching for a bug in the cost model or the signal, instead of checking what array is actually being multiplied by returns in the P&L line itself -- a diff-based P&L line runs without error and produces a plausible-looking, just systematically wrong, number.`,
    followUp: `On the one day a rebalance DOES happen (today's weight changes from 0.10 to 0.25), does weights.shift(1) * returns correctly capture that day's P&L, or is there still a timing question about the trade itself? (It correctly captures the overnight-held position's return, but it still implicitly assumes the rebalance itself is costless and happens at a single point -- the open question at that point is a transaction-cost and fill-price one, not a further timing bug in the exposure calculation itself.)`,
  },
  {
    id: "qr-backtest-20261208-vectorize-trailing-stop",
    module: "backtest",
    title: "Vectorizing a trailing-stop exit rule without writing a day-by-day python loop",
    difficulty: "hard",
    question: `A strategy's exit rule is a trailing stop: once in a position, exit the first day the price closes more than 10% below the position's RUNNING MAX price since entry. This looks naturally path-dependent and sequential, so most people reach for a day-by-day python for loop over each name's price history. How do you vectorize it with pandas/numpy instead, and why does it matter for a backtest covering thousands of names?`,
    thinking: `The rule only looks path-dependent because of how it's phrased -- "exit the first day price drops 10% below the running max since entry" decomposes into pieces that ARE vectorizable: a running maximum (cummax from entry forward) and a boolean comparison against it, which gives a signal for every day the stop CONDITION is true, not just the first day it fires. The genuinely sequential part is reducing "every day the condition is true" down to "the first such day, then nothing after that matters" -- and that reduction has a vectorized form too: compute the boolean breach series, then take its own cumulative max to find the first True and treat every day from there on as already exited. A python-level loop over thousands of names times years of daily bars is easily 100x-1000x slower than the equivalent vectorized operations, which matters directly for how many strategy variants you can test in a day during research, not just for production runtime.`,
    answer: `Split the rule into a vectorizable running-max (cummax from entry forward) and a vectorizable boolean comparison (price < 0.9 * running_max) that flags EVERY day the stop condition holds -- then take that boolean series' own cumulative max to find the first flagged day and treat every day after it as already exited. Both pieces are array operations with no python-level loop; a true day-by-day loop over thousands of names and years of bars is 100x-1000x slower, which directly limits how many strategy variants you can test per day in research, not just production latency.`,
    python: `import pandas as pd

prices = pd.Series([100, 105, 108, 112, 100, 98, 95, 101, 103],
                    index=pd.bdate_range("2026-01-01", periods=9))
stop_pct = 0.10

# running max price since entry -- vectorized, no loop
running_max = prices.cummax()

# every day the trailing-stop CONDITION holds, not just the first
breach = prices < running_max * (1 - stop_pct)

# the first breach day, found without a loop: "has it ever been True
# up to here" via cummax on the boolean itself
ever_breached = breach.cummax()
first_exit_day = breach[breach].index.min() if breach.any() else None

# once exited, every later day is "out" regardless of price action after
in_position = ~ever_breached.shift(fill_value=False)

print(breach.tolist())
print(first_exit_day)
print(in_position.tolist())`,
    trap: `Computing the running max over the ENTIRE price history instead of resetting it at each new entry. cummax() with no reset silently carries a pre-entry high-water mark into the position, making the trailing stop fire based on a price level the position never actually experienced -- the running max has to start fresh at each entry, which needs a groupby on a per-trade id, not one global cummax call.`,
    followUp: `What changes if the stop is a percentage trailing stop on a LONG/SHORT book, where a short position's "adverse" direction is a running MINIMUM instead of a maximum? (The mechanics mirror exactly -- cummin instead of cummax, and the breach condition flips to price > running_min * (1 + stop_pct) -- but a shared helper function needs a sign/direction parameter rather than being hardcoded to the long case, or it silently computes the wrong running extremum for every short position.)`,
  },
  {
    id: "qr-backtest-20261209-futures-contract-multiplier",
    module: "backtest",
    title: "Computing futures P&L as position_size times the raw price change -- forgetting the contract multiplier",
    difficulty: "warmup",
    question: `Your backtest holds a position of 10 E-mini S&P 500 futures contracts and computes daily P&L as position_size * price_change, where price_change is the day's change in the quoted futures price, in index points. The resulting P&L numbers come out far too small relative to the real notional exposure you know the position represents. What's missing?`,
    thinking: `A futures price quote (index points, for an equity index future) isn't itself a dollar figure -- the exchange defines a contract multiplier that converts one point of price movement into the actual dollar P&L per contract, and that multiplier varies enormously by contract: the E-mini S&P 500 is $50 per point, while other futures use completely different multipliers baked into their own contract specs. Multiplying contracts by the raw point change silently assumes a multiplier of 1, understating P&L by exactly the real multiplier's factor -- a quiet, consistent scaling error rather than a random one, which is why it shows up as "returns look too small" rather than as an obvious crash. The fix is simple once spotted: multiply by the instrument's real dollar multiplier, sourced per contract, never assumed or copied from a different one.`,
    answer: `The futures price quote is in index points, not dollars -- turning a point change into real P&L needs the contract's dollar multiplier (e.g., $50 per point for the E-mini S&P 500), which the backtest is implicitly treating as 1. P&L should be position_size * price_change * contract_multiplier, with the multiplier sourced per instrument; it varies enormously across futures contracts and should never be assumed or hardcoded globally.`,
    python: `import pandas as pd

prices = pd.Series([4500.00, 4512.25, 4498.50, 4505.75])
price_change = prices.diff()

position_contracts = 10
CONTRACT_MULTIPLIER = 50  # dollars per index point, for THIS contract (E-mini S&P 500)

# WRONG: treats a 1-point move as $1 of P&L per contract
wrong_pnl = position_contracts * price_change
print("wrong pnl:", wrong_pnl.round(2).tolist())

# RIGHT: scale by the contract's actual dollar multiplier
right_pnl = position_contracts * price_change * CONTRACT_MULTIPLIER
print("right pnl:", right_pnl.round(2).tolist())
# e.g. a 12.25-point move x 10 contracts x $50/point = $6,125 of real P&L,
# not $122.50`,
    trap: `Hardcoding one multiplier (say, $50) as a single global constant reused for every futures instrument in a multi-contract backtest. Multipliers differ by contract -- applying the E-mini's $50 to a completely different future silently misprices every trade in that instrument by whatever factor its real multiplier differs by.`,
  },
  {
    id: "qr-backtest-20261210-same-bar-signal-and-entry-price-overlap",
    module: "backtest",
    title: "Computing today's signal from today's close, then using today's close as today's entry price, lets the trade pretend it filled before the bar that produced the signal even finished",
    difficulty: "hard",
    question: `Your daily strategy computes a momentum signal using each day's close price, then enters at that SAME day's close price. The backtest shows strong returns. What's the timing problem here, even though every single price used is a real, historical number that genuinely existed?`,
    thinking: `Every number here is real and genuinely historical, so this isn't the usual future-data lookahead bug -- the problem is operational sequencing, not data fabrication. To know today's close, you have to wait for today's SESSION TO END; a real trader cannot act on "today's close" until after the market has already closed for the day, at which point today's own close is no longer available as an entry price -- the earliest real fill is tomorrow's open, or some later price. Using today's close as the entry price assumes execution happens at the identical instant the input data became available, with zero decision, order-routing, or market-access latency -- a timing error of exactly one bar, in the backtest's favor, that compounds across every single trade. The fix is to lag the entry by at least one bar: compute the signal off today's close, but enter at tomorrow's open, or a later, explicitly modeled fill price, never the same bar's own close.`,
    answer: `Every price used is genuinely historical, so this isn't a future-data leak -- it's a sequencing error: today's close only becomes knowable once today's session has fully ended, at which point it's too late to also use it as today's own entry price. That assumes zero latency between signal availability and execution, overstating returns by exactly one bar of information advantage on every trade. Lag the entry by at least one bar -- signal off today's close, enter at tomorrow's open or a later realistic fill -- never the same bar's own close.`,
    python: `import pandas as pd

prices = pd.Series([100, 102, 101, 105, 108, 104],
                    index=pd.bdate_range("2026-01-01", periods=6))
signal = (prices.pct_change(2) > 0).astype(int)  # 1 = long, on 2-day momentum

# WRONG: enters at the SAME close used to compute today's signal
wrong_entry = prices
wrong_next_ret = prices.shift(-1) / wrong_entry - 1
wrong_pnl = (signal * wrong_next_ret).dropna()

# RIGHT: the earliest a real order could fill is tomorrow's open --
# shift the entry forward one bar relative to the signal's own close
opens_tomorrow = prices.shift(-1)  # stand-in for a real next-day open series
right_next_ret = prices.shift(-2) / opens_tomorrow - 1
right_pnl = (signal * right_next_ret).dropna()

print("wrong (same-bar entry) pnl:", wrong_pnl.round(4).tolist())
print("right (lagged entry) pnl:  ", right_pnl.round(4).tolist())`,
    trap: `Assuming this is already fixed by using shift(1) somewhere in the pipeline, without checking which specific price column the shift was applied to. A shift applied to the SIGNAL but not to the price used as entry, or vice versa, can still leave the entry price and the triggering bar's close pointing at the same day.`,
    followUp: `Does entering at tomorrow's open fully solve the problem, or is there a residual gap? (It removes the same-bar impossibility, but there's still a modeling choice about whether the open print itself is a realistic fill, especially for less liquid names where the open can be thin or stale relative to where a real order would actually clear.)`,
  },
  {
    id: "qr-backtest-20261211-sharpe-over-all-days-vs-active-days-only",
    module: "backtest",
    title: "A Sharpe ratio computed over EVERY calendar day in the backtest, including days the strategy was flat with exactly zero P&L, is a different number than one computed only over days the strategy actually had a position on -- and both get called 'the Sharpe ratio' without saying which",
    difficulty: "warmup",
    question: `Your signal is only in the market about 40% of trading days; the rest of the time it's flat with exactly zero daily P&L. You compute Sharpe = mean(daily P&L) / std(daily P&L) * sqrt(252) over the ENTIRE backtest period, including the flat days. A teammate computes it only over the days with a nonzero position. Why don't these numbers agree, and which one answers "is this strategy good"?`,
    thinking: `Including the flat days adds a large block of exact zeros to both the mean and the std -- zeros pull the mean toward zero (diluting whatever edge exists on active days by averaging it against a bunch of literal non-events) and they also shrink the std, since a day with no variation at all contributes nothing to dispersion. Which direction wins depends on the data, so you can't even predict in advance whether the all-days Sharpe is higher or lower than the active-days-only Sharpe -- it's genuinely a different quantity, not just a scaled version of the same one. The all-days version answers "how did my actual capital's day-to-day equity curve behave," which is the number that matters for comparing against a benchmark or reporting account-level risk; the active-days-only version answers "how good is the signal when it actually fires," useful for isolating signal quality from how often it trades, but it's not the number you'd report as the strategy's realized risk-adjusted return.`,
    answer: `Including flat zero-P&L days pulls the mean toward zero and shrinks the std at the same time, so the all-days Sharpe isn't simply a scaled version of the active-days-only Sharpe -- it can come out higher OR lower depending on the data, and conflating the two is comparing different quantities. The all-days Sharpe answers "how did my actual capital's equity curve behave," the number that matters for real account-level risk and benchmark comparison; the active-days-only Sharpe answers "how good is the signal when it fires," useful for isolating signal quality but not the strategy's realized risk-adjusted return.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1000
in_market = rng.random(n) < 0.4  # active roughly 40% of days
active_pnl = rng.normal(0.0008, 0.015, n)  # a real, modest edge when active

daily_pnl = np.where(in_market, active_pnl, 0.0)

def sharpe(pnl: np.ndarray) -> float:
    return pnl.mean() / pnl.std(ddof=1) * np.sqrt(252)

sharpe_all_days = sharpe(daily_pnl)
sharpe_active_only = sharpe(daily_pnl[in_market])

print("Sharpe over ALL days (including flat):", round(sharpe_all_days, 3))
print("Sharpe over ACTIVE days only:          ", round(sharpe_active_only, 3))
# these answer genuinely different questions, not the same number scaled`,
    trap: `Reporting whichever of the two numbers happens to be higher without specifying which convention was used. A reader comparing it against another strategy's reported Sharpe has no way to tell the two conventions apart from the number alone.`,
  },
  {
    id: "qr-backtest-20261212-linear-impact-vs-sqrt-impact-cost-model",
    module: "backtest",
    title: "Modeling market-impact cost as linear in trade size understates large trades and overstates small ones relative to the square-root law practitioners actually calibrate to",
    difficulty: "hard",
    question: `Your backtest charges transaction cost as cost = k * shares_traded, a flat per-share cost. A teammate says this systematically misprices your largest and smallest trades. What's the more realistic functional form, and why does getting it wrong change which trades the backtest thinks are worth taking?`,
    thinking: `A linear-in-size cost model implies the market absorbs any order at the same per-share cost regardless of how large it is relative to the stock's own liquidity, which can't be right -- a trade that's a large fraction of a name's average daily volume (ADV) genuinely moves the price against you more per share than a trade that's a tiny fraction of ADV. The widely-calibrated alternative, the square-root law of market impact, models cost per share as roughly proportional to the square root of (trade_size / ADV), not linear in size and not flat -- impact grows with size, but sublinearly, since a large order worked through the day finds more liquidity than its raw size alone suggests. Getting the functional form wrong doesn't just shift every cost by a constant, it changes the SHAPE of the cost curve: a flat linear model understates the true cost of your biggest trades relative to ADV (making the backtest overconfident about trading in size) and can overstate the cost of your smallest trades (making it avoid cheap, small trades it should actually be willing to take).`,
    answer: `A flat linear cost model ignores a trade's size relative to the stock's own liquidity, which real market impact is highly sensitive to. The standard practitioner model is the square-root law: cost per share roughly proportional to sqrt(trade_size / ADV), growing sublinearly with size. Linear costs understate the true cost of your largest trades relative to ADV, making the backtest overconfident about trading in size, and can overstate costs on your smallest trades, making it avoid cheap trades it should actually take.`,
    python: `import numpy as np

adv = 1_000_000  # average daily volume, shares
trade_sizes = np.array([1_000, 10_000, 100_000, 400_000])  # shares per trade
k_linear = 0.0005      # flat cost per share, dollars
k_sqrt = 0.02          # calibrated sqrt-law coefficient, dollars per share

linear_cost_per_share = np.full_like(trade_sizes, k_linear, dtype=float)
sqrt_cost_per_share = k_sqrt * np.sqrt(trade_sizes / adv)

print("trade size as % of ADV:   ", np.round(100 * trade_sizes / adv, 2))
print("linear cost per share ($):", np.round(linear_cost_per_share, 5))
print("sqrt-law cost per share ($):", np.round(sqrt_cost_per_share, 5))
# at 1% of ADV the two models roughly agree; at 40% of ADV the sqrt-law
# cost is far higher per share -- the linear model badly understates it`,
    trap: `Assuming a constant per-share commission-style charge is a reasonable stand-in for market impact just because it's the simplest thing to code into a vectorized backtest.`,
    followUp: `How would you calibrate k and the exponent from real fill data? (Regress realized slippage -- fill price versus arrival price -- against trade_size / ADV in log-log space; the slope estimates the exponent, the intercept estimates k, and you can test whether 0.5 is actually the right exponent for your own execution style instead of assuming it.)`,
  },
  {
    id: "qr-backtest-20261213-fixed-holding-period-vs-signal-exit",
    module: "backtest",
    title: "Backtesting a fixed N-day holding period instead of a signal-driven exit changes both turnover and the realized cost of the SAME entry signal, not just the exit logic",
    difficulty: "core",
    question: `You have an entry signal that's been validated purely on entry-day cross-sectional IC. For the backtest's exit rule, you're deciding between always holding exactly 5 trading days, versus exiting whenever the signal itself decays below a threshold (which could be 2 days or 15 days depending on the name). Why isn't this just a backtest-mechanics footnote -- why would the two choices actually change the strategy's measured Sharpe and costs for the identical entry signal?`,
    thinking: `The entry signal's own IC curve by forecast horizon tells you how much predictive power is left after 1 day, 5 days, 15 days, and so on -- it typically decays, often unevenly across names. A fixed 5-day hold locks every position into the SAME horizon regardless of whether that name's signal had already decayed to noise by day 2 (in which case you're holding dead weight, exposed to unrewarded risk) or was still strong at day 15 (in which case you're exiting a position that still had real edge left on the table). A signal-driven exit instead ties the holding period to the signal's own observed decay, which can mean very different realized holding periods across names and across time -- shorter average holds raise turnover and trading costs per unit of time, longer average holds reduce them but can also change position correlation and risk exposure over the holding window. Neither choice is free: the fixed hold is simpler and easier to reason about but mismatched to the signal's real decay profile, while the signal-driven exit captures more of the true edge but adds its own estimation risk (the decay threshold itself is a parameter fit on data, with its own overfitting exposure) and its turnover is less predictable to plan around operationally.`,
    answer: `The entry signal's edge decays at its own pace, often unevenly across names, so a fixed N-day hold either exits early (leaving real edge on the table for slow-decaying names) or holds too long (sitting in dead-signal risk for fast-decaying ones) relative to what the signal itself says. A signal-driven exit captures more of the true edge but makes turnover and holding period name- and time-dependent, which raises its own overfitting risk around the decay threshold choice and makes operational cost planning harder. Both are legitimate choices, but they change realized Sharpe and cost for the exact same entry signal -- exit rule isn't a cosmetic detail layered on top of the backtest, it's part of what's actually being tested.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
n_names = 200
entry_ic_strength = rng.uniform(0.02, 0.10, size=n_names)   # same entry signal, varying decay speed
decay_halflife_days = rng.uniform(1, 20, size=n_names)       # some names decay fast, some slow

# fixed 5-day hold: same horizon for everyone regardless of decay_halflife_days
fixed_hold_days = np.full(n_names, 5)

# signal-driven: exit once decayed signal strength drops below a threshold
# remaining_strength(t) = entry_ic_strength * 0.5**(t / halflife)
threshold = 0.01
signal_exit_days = decay_halflife_days * np.log2(entry_ic_strength / threshold)
signal_exit_days = np.clip(signal_exit_days, 1, 30).round()

print("avg hold, fixed rule:      ", fixed_hold_days.mean())
print("avg hold, signal-driven:   ", signal_exit_days.mean())
print("fraction held too long under fixed rule (signal decayed before day 5):",
      (signal_exit_days < fixed_hold_days).mean())
print("fraction held too short under fixed rule (signal still strong past day 5):",
      (signal_exit_days > fixed_hold_days).mean())`,
    trap: `Backtesting only the fixed-holding-period version because it's simpler to code, then reporting the result as "the signal's" Sharpe and cost profile -- it's actually the signal-PLUS-this-particular-exit-rule's Sharpe, and a different exit rule on the identical entries can move both numbers meaningfully.`,
    followUp: `How would you isolate how much of the measured Sharpe difference is really about the exit rule versus noise? (Hold the entry signal and universe fixed, run both exit rules over the identical entry dates and identical price history, and compare -- since both backtests share every entry decision, any Sharpe or turnover difference is attributable to the exit rule alone, not to sampling variation from different entries.)`,
  },
  {
    id: "qr-backtest-20261214-walkforward-reused-hyperparameters-leak",
    module: "backtest",
    title: "A walk-forward backtest that retrains monthly but reuses ONE hyperparameter set chosen by grid-searching the FULL sample still leaks the future into every early retrain, even though the walk-forward structure itself is correct",
    difficulty: "core",
    question: `Your walk-forward backtest retrains a model every month on an expanding window, strictly using only data up to that month's cutoff -- textbook walk-forward, no row from the future ever enters any training window. But the model's hyperparameters (say, a regularization strength) were chosen once, up front, by grid-searching which value maximizes performance over the ENTIRE five-year sample, and that one fixed value is then used for every single monthly retrain, including the very first one in month one. Is this still a lookahead bug, even though every individual retrain's walk-forward structure is textbook-correct?`,
    thinking: `Walk-forward correctness is about which ROWS a model is allowed to train on at each point in time, and that part genuinely is fine here -- month one's model only ever sees month one's data. But a hyperparameter is itself a choice made by a process, and that process -- the full-sample grid search -- was run using information (years two through five's realized performance) that didn't exist yet as of month one. So even though month one's model never directly touches a future ROW of price data, it indirectly benefits from a future-informed CHOICE: whichever regularization strength happens to perform best averaged across the whole five years, including years the month-one retrain couldn't possibly have known about. This is a subtler, second-order lookahead -- not through the data the model trains on, but through the recipe used to configure it -- and it's easy to miss because the walk-forward checklist people usually run ("does any training row postdate its test row") only checks the first kind of leakage, not the second.`,
    answer: `Yes -- the walk-forward structure of the DATA is correct, but the hyperparameter itself was selected using a full-sample search that implicitly uses years of performance data the earliest retrains couldn't have known about yet. That's a lookahead through the model-selection PROCESS, not through any individual training row. The fix is to re-select hyperparameters inside each walk-forward window too (a nested walk-forward or nested CV, choosing the regularization strength using only data available as of that window's cutoff), not just re-fit the model's weights while holding one globally-chosen hyperparameter fixed throughout.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
months = pd.period_range("2020-01", periods=60, freq="M")

# WRONG: one hyperparameter chosen by scoring the FULL five-year sample,
# then reused unchanged at every single monthly retrain -- including
# retrains that happen chronologically before most of that sample existed
candidate_regs = [0.01, 0.1, 1.0, 10.0]
full_sample_scores = {reg: rng.normal(0.5, 0.1) for reg in candidate_regs}
best_reg_full_sample = max(full_sample_scores, key=full_sample_scores.get)

for cutoff_month in months[:3]:
    # textbook walk-forward on the DATA: train strictly before cutoff_month
    train_window = months[months < cutoff_month]
    # but the hyperparameter itself came from a search over ALL 60 months,
    # most of which postdate this specific retrain's cutoff
    reg_used = best_reg_full_sample
    print(cutoff_month, "- training rows available:", len(train_window),
          "- reg strength used:", reg_used, "(chosen using data through",
          months[-1], ")")

# RIGHT: re-select the hyperparameter using only data available as of
# EACH cutoff, nested inside the same walk-forward loop
for cutoff_month in months[:3]:
    train_window = months[months < cutoff_month]
    scores_as_of_cutoff = {
        reg: rng.normal(0.5, 0.1) for reg in candidate_regs
    }  # scored using only train_window-available data, not the full sample
    best_reg_as_of_cutoff = max(scores_as_of_cutoff, key=scores_as_of_cutoff.get)
    print(cutoff_month, "- reg strength chosen using only data through",
          cutoff_month, ":", best_reg_as_of_cutoff)`,
    trap: `Running the standard walk-forward sanity check ("no training row postdates its test row") and treating it as proof the whole pipeline is lookahead-free -- that check only verifies the DATA boundary is respected, and says nothing about whether the hyperparameters, feature list, or any other modeling choice was itself selected using information from outside that boundary.`,
    followUp: `Does the same issue apply to a FEATURE chosen once via full-sample correlation screening, then used unchanged in every walk-forward retrain? (Yes, identically -- a feature selected because it correlates well with returns over the full five years carries the same future-informed selection bias as a full-sample-tuned hyperparameter, for exactly the same reason.)`,
  },
  {
    id: "qr-backtest-20261215-monthly-turnover-understates-gross-trading",
    module: "backtest",
    title: "Computing turnover from month-end weight differences misses intramonth round trips, understating true trading activity and its cost",
    difficulty: "hard",
    question: `Your monthly-rebalanced long-short backtest computes turnover as sum(abs(weight_this_month - weight_last_month)) and charges cost proportional to that. A teammate points out the live book's actual trading costs have been running noticeably higher than the backtest predicts, even though the rebalance schedule matches. What's the gap, and why does it only show up for certain names?`,
    thinking: `A weight DIFFERENCE between two rebalance dates only captures the NET change in position -- if a name was bought mid-month on a tactical signal and then sold back down before month-end for an unrelated reason, or hit and released from a risk limit, the start-of-month and end-of-month weights can look nearly identical even though real shares were bought and later sold in between. Month-end-to-month-end weight diffs are blind to any trading that nets out within the measurement window, by construction -- they can only ever see the NET of all intramonth activity, never the GROSS. A backtest that only computes weights at rebalance dates and diffs them has no visibility into what happened between those snapshots, so it systematically understates turnover and cost for any strategy or risk-management layer that trades at all between scheduled rebalances -- which is most real books, since stop-losses, risk limits, and corporate actions don't wait for the next rebalance date.`,
    answer: `Weight differences between rebalance dates only capture the NET change in position, never the GROSS trading that happened in between -- a name bought and later sold back down within the same month nets to roughly zero weight change but still paid real trading costs twice. The backtest needs to track every intramonth trade, from stops, risk limits, or any other intra-period logic, not just diff snapshots taken once a month, or it will systematically understate turnover and cost.`,
    python: `import pandas as pd

# weights recorded only at rebalance dates -- what the naive backtest sees
month_start = pd.Series({"AAPL": 0.05, "MSFT": 0.03})
month_end = pd.Series({"AAPL": 0.05, "MSFT": 0.03})   # looks unchanged!

naive_turnover = (month_end - month_start).abs().sum()
print(naive_turnover)  # 0.0 -- naive backtest thinks nothing traded

# what actually happened intramonth: a stop-loss cut AAPL to zero,
# then it was re-bought back to the same weight before month-end
intramonth_trades = [
    {"name": "AAPL", "weight_change": -0.05},  # stop-loss trim
    {"name": "AAPL", "weight_change": 0.05},   # re-entry
]
true_gross_turnover = sum(abs(t["weight_change"]) for t in intramonth_trades)
print(true_gross_turnover)  # 0.10 -- real trading the month-end diff can't see
print("naive:", naive_turnover, "true gross:", true_gross_turnover)`,
    trap: `Treating the absence of a weight change between rebalance snapshots as proof nothing happened -- any trading rule that can act between scheduled rebalances, such as stops, risk limits, or hedges, creates gross turnover a snapshot-diff method is structurally blind to.`,
    followUp: `Would computing turnover from DAILY weight diffs instead of monthly fix it? (Mostly -- daily diffs catch intramonth round trips as long as the position is still held at end of day; it still misses a buy and sell that both happen within the SAME day, which needs trade-level, not weight-level, accounting to capture completely.)`,
  },
  {
    id: "qr-backtest-20261216-omitted-short-borrow-cost-overstates-pnl",
    module: "backtest",
    title: "Omitting short-locate/borrow cost from the short leg of a long-short backtest overstates net P&L, especially for hard-to-borrow small caps",
    difficulty: "warmup",
    question: `Your long-short equity backtest computes P&L as position size times price change on both legs, symmetric for longs and shorts. Live trading results come in meaningfully worse than the backtest predicted, concentrated in the short book on small, hard-to-borrow names. What's missing from the backtest, and how do you model it?`,
    thinking: `Shorting a stock isn't free -- you have to borrow shares to sell, and the lender charges a borrow fee, quoted as an annualized rate on the position's notional, that accrues every day you hold the short, completely independent of whether the trade's price-based P&L is positive or negative. For large, liquid names this fee is a handful of basis points a year and barely matters; for small, hard-to-borrow names it can run into double-digit percent annualized, large enough to flip a profitable-looking short into a loser once accrued over the holding period. A backtest that only models price_change times position_size for both legs implicitly assumes borrow is free and always available, which is systematically wrong in exactly the names where it would've shown up: small, illiquid, heavily-shorted stocks -- usually the same names driving the alpha in a short book in the first place.`,
    answer: `Shorting requires borrowing shares for a fee that accrues daily on the position's notional, independent of the trade's price P&L -- and that fee can be small for liquid names but very large for hard-to-borrow small caps. A backtest that only models price_change times position_size on both legs implicitly assumes free, unlimited borrow, overstating net short-book P&L exactly where it matters most.`,
    python: `import pandas as pd

short_book = pd.DataFrame({
    "ticker": ["LARGE_CAP", "SMALL_CAP"],
    "notional": [1_000_000, 200_000],
    "price_pnl": [15_000, 8_000],          # raw price-based P&L on the short
    "annual_borrow_rate": [0.003, 0.18],   # 0.3% vs 18% annualized -- hard-to-borrow
    "days_held": [30, 30],
})

# borrow cost accrues daily on notional, regardless of the trade's price P&L
short_book["borrow_cost"] = (
    short_book["notional"] * short_book["annual_borrow_rate"] * short_book["days_held"] / 365
)
short_book["net_pnl"] = short_book["price_pnl"] - short_book["borrow_cost"]

print(short_book[["ticker", "price_pnl", "borrow_cost", "net_pnl"]])
# SMALL_CAP's borrow cost eats most of its apparent price-based profit`,
    trap: `Modeling transaction costs (spread, commission, market impact) but stopping there -- borrow cost is a separate, ongoing carrying cost that has nothing to do with trading in or out of the position.`,
    followUp: `What if borrow isn't even available at any price for a given name? (Model a hard "can't short" constraint for the hardest-to-borrow names rather than just a high fee -- some names simply aren't shortable at the size you want, which a backtest that only varies cost will never catch.)`,
  },
  {
    id: "qr-backtest-20261217-static-beta-hedge-pnl-drift",
    module: "backtest",
    title: "Hedging a market-neutral backtest's P&L with ONE whole-period beta mismeasures the hedge on every day the book's actual composition had already drifted from that average",
    difficulty: "core",
    question: `Your market-neutral backtest reports hedged P&L as portfolio_return minus beta times market_return, using a single beta estimated once over the whole backtest window. A colleague says this quietly misstates the hedge on most days. What's the mechanism, and how do you fix it?`,
    thinking: `A single whole-period beta is a fine description of the portfolio's AVERAGE market sensitivity, but the portfolio's actual composition -- which names, at what weights -- changes every rebalance, and its true beta on any given day is the weighted average of each current holding's own beta, not a constant. On a day the book happens to be tilted toward higher-beta names relative to its own average, subtracting the flat average beta under-hedges that day's market move and leaves real systematic exposure masquerading as alpha in the hedged P&L. This is a backtest-mechanics bug distinct from the usual "how do you estimate beta" question -- even with a perfectly estimated AVERAGE beta, using it as a constant multiplier ignores that the hedge ratio needs to track the portfolio's time-varying composition, recomputed at the same frequency as the rebalance itself.`,
    answer: `A constant whole-period beta under- or over-hedges on any day the portfolio's actual holdings have drifted from its average composition, since true portfolio beta is the weighted average of each current holding's own beta and changes every rebalance. Fix: recompute portfolio beta at each rebalance from current weights and each name's own (rolling) beta, and subtract THAT day's beta times that day's market return, not one fixed constant for the whole backtest.`,
    python: `import numpy as np
import pandas as pd

dates = pd.date_range("2026-01-01", periods=4, freq="D")
weights = pd.DataFrame(
    {"AAA": [0.5, 0.2, 0.2, 0.5], "BBB": [-0.5, -0.2, -0.2, -0.5]}, index=dates
)
name_beta = pd.Series({"AAA": 1.4, "BBB": 0.6})  # each name's own beta, held fixed here for clarity
mkt_ret = pd.Series([0.01, -0.02, 0.015, -0.01], index=dates)
port_ret = pd.Series([0.012, -0.004, 0.009, -0.014], index=dates)

# WRONG: one flat beta for the whole period
flat_beta = (weights @ name_beta).mean()
hedged_wrong = port_ret - flat_beta * mkt_ret

# RIGHT: today's beta from today's actual weights
daily_beta = (weights * name_beta).sum(axis=1)
hedged_right = port_ret - daily_beta * mkt_ret

print(pd.DataFrame({"flat_beta_hedge": hedged_wrong, "daily_beta_hedge": hedged_right}))`,
    trap: `Treating "we estimated beta correctly" as the end of the discussion -- a correctly-estimated AVERAGE beta is still the wrong number to subtract on any day the book's live composition doesn't match the average that produced it.`,
    followUp: `Does this matter more for a high-turnover book or a low-turnover one? (More for high-turnover -- composition drifts further from its own historical average between any two rebalances, so a stale flat beta goes stale faster.)`,
  },
  {
    id: "qr-backtest-20261218-order-size-exceeds-bar-volume-participation-cap",
    module: "backtest",
    title: "Assuming full fill at a bar's VWAP regardless of order size silently removes the capacity constraint a real strategy would run into",
    difficulty: "core",
    question: `Your backtest assumes every order fills completely at the bar's VWAP, no matter how large the order is relative to that bar. For a strategy that wants to trade 50,000 shares in a bar where only 80,000 shares traded in total that day, is that assumption a problem -- and if so, how do you fix it in a vectorized (not event-driven) backtest?`,
    thinking: `Wanting 50,000 of an 80,000-share bar means being 62.5% of that bar's entire volume, and no real market lets you trade that large a fraction of a bar without moving the price against you or simply not getting fully filled at all -- the clean single VWAP print the backtest assumes doesn't exist at that participation level. This single assumption is really a disguised capacity question: a backtest with no cap on participation can make a strategy look great at far more AUM than it could actually trade, because it's quietly assuming unlimited liquidity. The practical vectorized fix is a participation-rate cap -- assume you can only capture some fraction (commonly 10-20%) of a bar's historical volume -- then size the achievable fill as the minimum of desired size and that cap, carrying any unfilled remainder forward into subsequent bars instead of pretending it all executed at once.`,
    answer: `Assuming full fill ignores that trading a large fraction of a bar's volume would move price and likely couldn't be filled cleanly in reality. Fix it with a participation-rate cap -- never assume you capture more than roughly 10-20% of a bar's historical volume -- size the fill as min(desired size, cap times bar volume), and carry any unfilled remainder into subsequent bars rather than assuming instant full execution.`,
    python: `import pandas as pd

bar_volume = pd.Series([80_000, 95_000, 60_000, 110_000], name="volume")
desired_order = 50_000
PARTICIPATION_CAP = 0.15  # never assume more than 15% of a bar's volume

remaining = desired_order
fills = []
for vol in bar_volume:
    cap_this_bar = vol * PARTICIPATION_CAP
    filled = min(remaining, cap_this_bar)
    fills.append(filled)
    remaining -= filled
    if remaining <= 0:
        break

print(pd.Series(fills, name="filled"))
print("shares still unfilled after available bars:", round(remaining))`,
    trap: `Treating this purely as a one-time correctness fix rather than a capacity question -- a backtest with no participation cap doesn't just mis-price one trade, it silently inflates the AUM at which the whole strategy appears to work, because unlimited execution at any size was baked into every fill from the start.`,
    followUp: `How does the participation cap change the strategy's capacity curve? (Lower the cap and the same signal needs more bars -- more calendar time -- to execute the same target size, which slows entries and exits and typically erodes the measured Sharpe as AUM scales up; plotting Sharpe against assumed AUM under a fixed cap is exactly how you'd estimate a strategy's real capacity.)`,
  },
  {
    id: "qr-backtest-20261219-limit-order-queue-priority-fill-assumption",
    module: "backtest",
    title: "Filling a resting limit order whenever the bar's range crosses its price ignores queue priority -- on a thin book your order can sit behind others at the same price and never actually fill",
    difficulty: "core",
    question: `Your backtest models a passive limit order as filled any time the bar's low-to-high range touches or crosses the limit price -- if you're bidding 100.00 and the bar's low prints 99.98, you assume a fill. Live trading the same strategy on a thin, less liquid name fills noticeably less often than the backtest predicts, even accounting for latency. What's the backtest missing, and how would you model it more realistically?`,
    thinking: `Ask what actually has to happen for a resting limit order to fill: the price has to trade AT your level, and, separately, your order has to be far enough forward in the exchange's priority queue at that price for enough volume to trade through everyone ahead of it before the price moves away again. The low-touches-your-price check only verifies the first condition -- it's a statement about where the PRICE went, not about whether YOUR specific order, sitting at some position in a queue of possibly many others at that same price level, actually got matched before the level emptied out or the market moved on. On a deep, liquid name this gap barely matters because enough volume typically trades through any given price level to clear the whole queue; on a thin name, a price can touch your level and immediately bounce away after only a small amount of volume trades there -- enough to fill whoever was at the front of the queue, not enough to reach you if you joined after they did. A more realistic model tracks, at minimum, how much volume traded at your exact price level after your order joined the queue, and only fills you once cumulative traded volume at that level exceeds your assumed queue position -- crude proxies like "assume you're always last in queue" or "require 2-3x your order size to trade at that level before filling" are common ways to approximate this without modeling the full order book.`,
    answer: `Touching your limit price is necessary but not sufficient -- your order also needs to survive the exchange's price-level queue, and "low touched my price" says nothing about whether enough volume traded through everyone ahead of you before the level moved on. On deep names this rarely matters because enough volume typically clears the whole queue; on thin names, a touch can reverse after only a small amount trades there, filling whoever was at the front and nobody behind them. Model it more realistically by requiring some multiple of your order size to trade at your exact price level (a crude queue-position proxy) before marking a fill, instead of fills triggering off the bar's raw price range alone.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "low": [100.05, 99.98, 99.97, 100.10],
    "volume_at_level_99_98": [0, 400, 150, 0],  # volume that traded AT your limit price
})
my_order_size = 500
LIMIT_PRICE = 99.98

# naive: fill the moment the bar's low touches or crosses the limit
naive_fill = bars["low"] <= LIMIT_PRICE
print("naive fill flags:", naive_fill.tolist())
# fires on bars 1 and 2 -- ignores whether enough volume actually traded
# at that price level to reach your spot in the queue

# queue-aware: require cumulative volume at the price level, after the
# price first touches it, to clear some multiple of your own order size
# (a crude proxy for "enough volume traded to work through the queue
# ahead of you") before marking a fill
QUEUE_MULTIPLE = 1.5
cum_volume_at_level = bars["volume_at_level_99_98"].cumsum()
queue_aware_fill = naive_fill & (cum_volume_at_level >= QUEUE_MULTIPLE * my_order_size)
print("queue-aware fill flags:", queue_aware_fill.tolist())
# only fires once enough volume has actually traded through that price level`,
    trap: `Fixing this only by adding a fixed slippage haircut to the fill price while still filling 100% of flagged touches. That addresses price realism but not FILL-PROBABILITY realism -- a thin name where your limit order often simply never fills at all needs a model that sometimes produces no fill, not just a worse price on every fill it does produce.`,
    followUp: `How would you calibrate the queue multiple instead of guessing a number like 1.5? (Backtest the same strategy's historical LIVE order logs against the actual venue's trade-and-quote data, measuring how much volume typically traded at a price level between when your real orders joined the queue and when they actually filled or got cancelled -- that empirical ratio, not a guess, should set the multiple, and it will differ by venue and by how aggressively you tend to queue-jump with order type or placement timing.)`,
  },
  {
    id: "qr-backtest-20261220-overlapping-holding-period-tranche-pnl",
    module: "backtest",
    title: "A signal rebalanced daily but held for 5 days means 5 overlapping tranches are open at once -- a backtest that sizes each day's position from only yesterday's signal, ignoring the 4 other still-open tranches, is silently testing a different, shorter-holding-period strategy",
    difficulty: "core",
    question: `Your signal is recomputed every day and each position, once opened, is meant to be held for 5 trading days before being rolled off. A teammate's backtest computes daily P&L as yesterday's signal times today's return -- the standard one-day-lag pattern. What's wrong with that for THIS strategy specifically, and what should the position sizing actually look like?`,
    thinking: `Picture what's actually open on any given day under a 5-day holding rule: today's position isn't just whatever yesterday's signal said, it's the combined, still-live remainder of the last 5 days' worth of entries, each on its own independent countdown to being rolled off. Using only yesterday's signal silently assumes a 1-day holding period, a completely different strategy from the one being tested -- it LOOKS like a reasonable backtest pattern because "lag the signal by one day" is the right instinct for a 1-day-holding strategy, but it's not a minor approximation here, it's testing the wrong thing. The position on any day under N-day holding is built from a rolling window of the last N days' lagged signals (e.g. their average, if each tranche carries equal weight over its life), not just the most recent one.`,
    answer: `Lagging only yesterday's signal implicitly tests a 1-day holding period, not the actual 5-day strategy -- it ignores that 4 other tranches from the previous 4 days are also still open and contributing to today's P&L. The correct position on any day is built from a rolling window of the last 5 days' lagged signals (e.g. their average, if each tranche carries equal weight over its life), not just the most recent one. Getting this wrong doesn't introduce a small timing error, it silently backtests a different, shorter-holding-period strategy than the one being evaluated.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(6)
n_days = 10
prices = pd.Series(100 + np.cumsum(rng.normal(0, 1, n_days)))
signal = pd.Series(rng.normal(0, 1, n_days))  # recomputed every day
holding_period = 5  # each day's tranche is meant to be held for 5 days

daily_ret = prices.pct_change()

# WRONG: only yesterday's signal, as if positions were re-established
# fresh every day -- ignores the 4 other tranches still open
naive_pnl = (signal.shift(1) * daily_ret).fillna(0)

# RIGHT: today's position is the still-open remainder of the last
# holding_period tranches, not just the newest one
position = signal.shift(1).rolling(holding_period, min_periods=1).mean()
correct_pnl = (position * daily_ret).fillna(0)

print("naive cumulative pnl:  ", round(naive_pnl.sum(), 4))    # 0.0588
print("correct cumulative pnl:", round(correct_pnl.sum(), 4))  # 0.016`,
    trap: `Assuming the one-day-lag pattern is a universal, strategy-agnostic fix for lookahead bias. It's correct only for a strategy that genuinely re-establishes its full position fresh every day; for anything with a multi-day holding period, it's testing an unintended 1-day variant of the strategy, not a lookahead-safe version of the intended one.`,
    followUp: `Does this overlapping-tranche structure change how you compute the strategy's Sharpe ratio, beyond just the P&L? (Yes -- overlapping tranches induce serial correlation in daily P&L even when the underlying signal is close to i.i.d. day to day, since consecutive days share most of their open tranches; a naive annualized Sharpe that doesn't account for this autocorrelation, e.g. via a Newey-West-adjusted standard error on the mean return, will overstate statistical significance.)`,
  },
  {
    id: "qr-backtest-20261221-stop-take-profit-same-bar-ohlc-ambiguity",
    module: "backtest",
    title: "A position has both a resting stop-loss and a take-profit order; a single bar's high and low cross BOTH thresholds -- which one actually filled first is unknowable from OHLC alone",
    difficulty: "hard",
    question: `You're backtesting a simple bracket exit: a stop-loss below entry and a take-profit above it, both resting simultaneously. On one bar, the low undercuts the stop AND the high clears the take-profit. Your vectorized backtest needs to resolve to exactly one outcome for that bar. What's the actual problem here, and how do people commonly handle it?`,
    thinking: `The core issue is that daily (or most intrabar) OHLC data doesn't tell you the PATH price took within the bar -- you know the extremes were touched, but not their order. If the low came first, the stop fired and the position is gone before the take-profit level was ever reached; if the high came first, the opposite is true. A vectorized backtest working only off open/high/low/close literally cannot know which happened, so any resolution rule is an ASSUMPTION, not something derived from the data. Common conventions: always assume the worse outcome (stop fills first) as a conservative bias, or fall back to intrabar (minute or tick) data for exactly those ambiguous bars to resolve with ground truth instead of a rule. Whichever you pick, it's a real modeling choice that moves your reported performance, not an implementation detail to wave away.`,
    answer: `Daily OHLC only tells you the bar's extremes, not the path between them, so when both the stop and the take-profit are touched in the same bar, you cannot derive which filled first from that data -- any resolution is an explicit assumption. The common conservative convention is to assume the stop fills first (the worse outcome), or fall back to intrabar data for exactly those ambiguous bars if you need ground truth. Pick one, document it, and treat it as a real lever on reported performance, not a rounding error.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "open": [100.0, 100.0, 100.0],
    "high": [103.0, 101.5, 99.5],
    "low": [97.0, 99.8, 95.0],
})

entry = 100.0
stop_price = 97.5
take_profit_price = 102.0

hit_stop = bars["low"] <= stop_price
hit_tp = bars["high"] >= take_profit_price
ambiguous = hit_stop & hit_tp  # both touched in the SAME bar -- path unknown

print(ambiguous.tolist())  # [True, False, False] -- only bar 0 is ambiguous

# conservative convention: when ambiguous, assume the stop fired first
# (the worse outcome) rather than silently picking take-profit by code order
fill_price = pd.Series(index=bars.index, dtype=float)
fill_price[hit_tp & ~ambiguous] = take_profit_price
fill_price[hit_stop] = stop_price  # applied last so it wins any ambiguous case
print(fill_price.tolist())  # [97.5, nan, 97.5] -- bar 1 touched neither, stays open

# always report how often this assumption actually gets invoked
print("ambiguous bar rate:", ambiguous.mean())`,
    trap: `Silently defaulting to "whichever condition comes first in the code" (e.g. always checking the take-profit branch before the stop branch in an if/elif chain). That's not a considered risk convention, it's an arbitrary artifact of code order that happens to always pick the more favorable outcome, quietly inflating backtested performance on every ambiguous bar.`,
    followUp: `How would you even measure how often this ambiguity matters for your strategy? Flag every bar where both the stop and take-profit were touched, and report that count or frequency alongside your headline performance numbers -- a strategy where this is rare (a few bars a year) deserves a very different confidence level than one where it happens weekly.`,
  },
  {
    id: "qr-backtest-20261222-latency-race-colocation-same-bar-fill-assumption",
    module: "backtest",
    title: "A vectorized backtest fills your order the instant its own signal bar closes -- but a strategy whose edge depends on being FIRST assumes a latency race it never actually modeled",
    difficulty: "warmup",
    question: `Your signal fires on the same bar where a price-triggering event happens, say a quote crossing some threshold, and your vectorized backtest fills the trade at that same bar's price. Live, that trade only gets filled if you beat every other participant reacting to the same event to the front of the order book. What's the backtest missing, and how would you sanity-check whether it matters for your strategy?`,
    thinking: `A vectorized backtest operates on bars, with no notion of who else was also reacting to the same triggering event or how fast they got there -- it silently assumes you're the only participant racing for that fill, or equivalently that you always win the race. For a strategy whose whole edge is reacting faster than everyone else to public information, that's not a minor approximation, it's assuming away the entire competitive mechanism the strategy depends on. The honest sanity check is to ask how much the backtest's P&L would survive if every assumed fill were delayed by your actual achievable reaction latency relative to competitors -- if the edge evaporates under even a modest, realistic delay, the backtest was measuring an uncontested race you were never actually guaranteed to win, not a real exploitable edge.`,
    answer: `The backtest has no concept of other participants racing for the same fill -- it implicitly assumes you always win the race to react to the triggering event, which is exactly the thing a latency-sensitive strategy's edge depends on. Sanity-check by re-running with your fills deliberately delayed by your actual achievable reaction latency relative to competitors; if the P&L collapses under a modest, realistic delay, the backtest was measuring an uncontested race, not a tradeable edge.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "signal": [0, 1, 0, 1, 0],       # fires when the triggering event happens
    "price_now": [100.0, 100.5, 100.3, 101.0, 100.8],
    "price_1_tick_later": [100.0, 100.7, 100.3, 101.4, 100.8],  # slower fill
})

# original assumption: fill at the SAME bar the signal fired, implicitly
# assuming you were first to react -- an uncontested race
pnl_instant = (bars["signal"] * bars["price_now"].diff().shift(-1)).sum()

# stress test: what if every fill actually arrives one tick later, the
# way it would for a participant who didn't win the latency race?
pnl_delayed = (bars["signal"] * bars["price_1_tick_later"].diff().shift(-1)).sum()

print("instant-fill P&L:", pnl_instant)
print("one-tick-late P&L:", pnl_delayed)
# if pnl_delayed is sharply worse, the edge was mostly about winning
# a race the backtest never modeled losing`,
    trap: `Treating "the backtest's fill price matches the live exchange's print at that timestamp" as proof the fill is realistic. Price accuracy and race-outcome accuracy are different things -- the backtest can have the exactly correct price for that instant while still assuming an unrealistic guarantee that you were the one who got there first.`,
    followUp: `How would you estimate your actual achievable reaction latency to plug into that stress test? Measure wire-to-decision-to-order latency on your real infrastructure under load, not a quiet benchmark -- and compare it against what's publicly known or estimable about competing participants' colocation setups for the same venue.`,
  },
  {
    id: "qr-backtest-20261223-pairs-trade-dollar-equal-entry-drift-exit",
    module: "backtest",
    title: "A pairs trade sized dollar-equal at ENTRY drifts away from dollar-equal by EXIT purely from differential price drift, leaving residual directional exposure inside a 'market-neutral' return",
    difficulty: "core",
    question: `Your pairs-trade backtest sizes the long leg and short leg to be exactly dollar-equal at entry -- say, 1 million dollars long stock A, 1 million dollars short stock B. The trade is held for 10 days before exit, with no rebalancing in between. Your P&L calculation treats the entire holding period as market-neutral, since the trade started dollar-neutral. Is that actually true for all 10 days?`,
    thinking: `Think about what "dollar-neutral" actually requires: equal dollar notional on both legs at EVERY point the position is open, not just at the moment you opened it. The two legs almost certainly don't move by the same percentage every day, so by day 10, if the long leg outperformed, it's worth MORE dollars than the short leg -- and that gap is a real, nonzero net dollar exposure to whatever common market factor the two names share, sitting inside a trade your code is still labeling "market-neutral" the whole time. It's a small effect per pair per day, but it's systematic, not random noise: in a trending environment it biases the whole book toward a persistent net long or net short tilt that accumulates across every open pair, and it only shows up if you actually track daily dollar exposure per leg rather than trusting the entry-day sizing label for the entire holding period.`,
    answer: `Dollar-neutral at entry only guarantees neutrality at that one instant. Unless the legs are rebalanced daily to stay dollar-equal, differential price drift between the two names opens up a real net dollar exposure to their common market factor as the holding period progresses -- even though the trade keeps being reported as market-neutral the whole time. The fix is either daily rebalancing of leg notionals (at a real cost) or explicitly tracking and reporting the realized net exposure, instead of assuming the entry-day label still holds at exit.`,
    python: `import numpy as np

# two correlated but not identical names -- entry is dollar-equal
entry_notional = 1_000_000
price_a0, price_b0 = 100.0, 50.0
shares_a = entry_notional / price_a0    # long leg
shares_b = -entry_notional / price_b0   # short leg (negative = short)

# over the holding period A happens to outperform B by a few percent
prices_a = price_a0 * (1 + np.array([0.0, 0.01, 0.02, 0.03, 0.05]))
prices_b = price_b0 * (1 + np.array([0.0, 0.00, 0.00, 0.01, 0.01]))

notional_a = shares_a * prices_a
notional_b = shares_b * prices_b  # already negative, since shares_b < 0

net_dollar_exposure = notional_a + notional_b
print(net_dollar_exposure)
# starts at 0.0 (dollar-neutral at entry), then drifts positive as A
# outperforms -- a real net-long exposure the "market-neutral" label
# never accounts for, growing purely from differential price drift`,
    trap: `Treating "sized dollar-neutral at entry" as equivalent to "market-neutral for the whole holding period." It's only true instantaneously -- the longer the holding period, or the more the two legs diverge, the more the trade's realized return includes an unhedged directional component the backtest is silently mislabeling.`,
    followUp: `Does daily rebalancing of the two legs' notionals fix this for free? No -- it keeps the position dollar-neutral at the start of each new day, but that means trading every day on a position you intended to hold passively, which adds real transaction costs that have to be weighed against how much net-exposure drift you're actually willing to tolerate in the first place.`,
  },
  {
    id: "qr-backtest-20261224-walk-forward-fold-variance",
    module: "backtest",
    title: "Concatenating walk-forward OOS folds into one Sharpe still understates the true across-fold variance",
    difficulty: "core",
    question: `You run a proper walk-forward backtest: train on a rolling window, test on the next out-of-sample quarter, roll forward, repeat for 5 years. You concatenate all the OOS quarters into one return series and report a single Sharpe ratio off it, confident this avoids look-ahead bias. Your manager asks for a confidence interval on that Sharpe. What's subtle about computing one here that a standard Sharpe-SE formula misses?`,
    thinking: `The walk-forward structure correctly avoids look-ahead bias -- each quarter really was predicted using only data available before it -- but concatenating the folds into one long series and treating every day in it as an independent draw erases a different piece of information: which fold each day came from. Days within the SAME OOS quarter share one retrained model, so their errors are correlated through that model's specific quirks for that window, not just through ordinary daily return autocorrelation. A standard Sharpe standard-error formula, even a Newey-West-corrected one tuned for daily autocorrelation, is calibrated for within-series dependence structure, not for "20 quarters, each internally correlated by sharing one model fit." The honest uncertainty measure treats each FOLD, not each day, as closer to the unit of real information -- your effective sample size for "how many independent looks at this strategy's edge do I have" is closer to the number of retrain folds (maybe 20) than the number of trading days (maybe 1,250), and a block bootstrap resampling whole folds, not individual days, respects that.`,
    answer: `Concatenating folds and computing a standard Sharpe SE treats every day as an independent information unit, but days within one OOS fold share a single retrained model's idiosyncrasies -- so the true unit of independent information is closer to the number of folds (maybe 20) than the number of days (maybe 1,250). The fix is a block bootstrap that resamples whole folds, not individual days, which gives an honestly wider -- and more trustworthy -- confidence interval than any day-level formula, Newey-West-corrected or not.`,
    python: `import numpy as np

rng = np.random.default_rng(7)

# toy: 20 OOS quarters, each ~63 trading days, each quarter's returns
# correlated through that quarter's own retrained-model idiosyncrasies
n_folds, days_per_fold = 20, 63
fold_skill = rng.normal(0.0003, 0.0004, size=n_folds)       # per-fold model quality varies
daily_noise = rng.normal(0, 0.01, size=(n_folds, days_per_fold))
fold_returns = fold_skill[:, None] + daily_noise             # (n_folds, days_per_fold)

all_days = fold_returns.ravel()
naive_sharpe = all_days.mean() / all_days.std() * np.sqrt(252)
print("naive day-level Sharpe:", round(naive_sharpe, 2))

def block_bootstrap_sharpe(fold_returns: np.ndarray, n_boot: int = 2000) -> np.ndarray:
    n_folds = fold_returns.shape[0]
    sharpes = np.empty(n_boot)
    for b in range(n_boot):
        # resample WHOLE FOLDS with replacement -- preserves within-fold correlation
        sampled_folds = rng.integers(0, n_folds, size=n_folds)
        resampled = fold_returns[sampled_folds].ravel()
        sharpes[b] = resampled.mean() / resampled.std() * np.sqrt(252)
    return sharpes

boot = block_bootstrap_sharpe(fold_returns)
ci_low, ci_high = np.percentile(boot, 5), np.percentile(boot, 95)
print("block-bootstrap 90% CI:", round(ci_low, 2), round(ci_high, 2))
# materially wider than a naive day-level SE formula would report`,
    trap: `Reporting a Newey-West-adjusted Sharpe SE on the concatenated series and calling it "corrected for dependence." Newey-West corrects for ordinary serial autocorrelation between nearby days -- it has no concept of "these 63 days all came from one shared model fit" versus "these 63 days are just autocorrelated," so it still systematically understates uncertainty in a walk-forward setup, just less badly than assuming full independence would.`,
    followUp: `Does this change if you retrain MORE frequently -- say, monthly instead of quarterly, giving you 60 folds instead of 20 over the same 5 years? It helps, since more folds means more independent-ish information units, but each fold also gets less OOS data to estimate skill from, and if adjacent folds' models end up highly correlated anyway (similar training windows producing similar models), the effective independent-fold count can still be smaller than the raw fold count suggests.`,
  },
  {
    id: "qr-backtest-20261225-maker-taker-adverse-selection",
    module: "backtest",
    title: "Applying the same slippage assumption to resting (maker) and aggressive (taker) fills ignores that a maker fill is adversely selected the moment it happens",
    difficulty: "hard",
    question: `Your backtest models execution cost as a flat slippage number per trade, applied the same way whether the order was a resting limit order that got hit (a maker fill) or an aggressive order that crossed the spread (a taker fill). What's wrong with treating those the same, and which direction does the error push your backtested P&L?`,
    thinking: `Think about WHY each type of fill happens at all. A taker order crosses the spread deliberately -- you pay the spread, but you get filled because you wanted to right then, and the market's next move afterward is unbiased with respect to your trade (you caused it, if anything). A maker order sits passively at a price and only gets filled when someone else's aggressive order crosses into it, which means the market just moved toward your resting price -- the fill itself is evidence the price was heading in a direction, and that direction tends to continue for a short window afterward. This is adverse selection: your passive fills are systematically more likely to be followed by a small continued move against you than a random snapshot would suggest. A backtest that charges the same flat slippage to both ignores that the maker side's effective cost includes this post-fill drift, not just the spread it avoided paying. The practical consequence: a backtest that assumes it can always get maker fills at the touch, with no adverse-selection penalty, systematically overstates the P&L of any strategy that relies on being a passive liquidity provider.`,
    answer: `A taker fill happens because you decided to cross the spread; the market's subsequent move is largely unrelated to the fact that you traded. A maker fill happens only because someone else's aggressive order found your resting price, which means the market had just started moving toward you -- so maker fills carry adverse selection, a tendency for price to keep drifting against the passive side for a short window afterward. Charging both fill types the same flat slippage overstates the attractiveness of passive fills and inflates the backtested P&L of any market-making or limit-order-heavy strategy.`,
    trap: `Backtesting a market-making strategy's maker-side fills as "free" (just the spread captured, no further cost) because the fill price itself looks favorable compared to the pre-trade mid -- the real cost shows up a few ticks later in the post-fill price drift, which a flat per-trade slippage model never captures at all.`,
    followUp: `How would you estimate the adverse-selection cost empirically from your own fill data, rather than assuming a number?`,
  },
  {
    id: "qr-backtest-20261226-nav-denominator-today-vs-yesterday",
    module: "backtest",
    title: "Computing each day's portfolio return by dividing today's P&L by TODAY's ending NAV instead of YESTERDAY's -- a denominator bug that understates every return in the series",
    difficulty: "warmup",
    question: `Your backtest computes daily portfolio return as todays_pnl / todays_ending_nav, where todays_ending_nav already includes today's P&L (yesterday's NAV plus today's gain or loss). The resulting daily returns look smaller than expected, and compounding them understates total return relative to a hand-check. What's the bug, and what should the denominator be?`,
    thinking: `A period return is defined relative to the capital base you STARTED the period with, not the capital base you ended it with -- the whole point of a percentage return is how much you gained relative to what you had going in. Dividing by today's ending NAV instead means the denominator already has today's gain baked into it: a $10 gain on a $100 starting NAV should read as a 10% return, but $10 divided by the $110 ending NAV reads as only about 9.1%. That's not a rounding quirk, it's a systematic understatement on every single up day, and an equivalent overstatement in magnitude on down days too, since losses shrink the ending-NAV denominator as well -- and it compounds: build a cumulative return series off these mis-denominated daily figures and the gap from the correct answer grows with the number of periods and the size of the moves, not just drifting randomly. The fix is purely mechanical -- use yesterday's, i.e. period-start, NAV as the denominator -- but the bug is exactly the kind that survives casual inspection because every individual daily number still looks like a plausible return, it's just quietly wrong in a consistent direction.`,
    answer: `The denominator should be the NAV you started the period WITH, yesterday's ending NAV, not today's ending NAV, which already has today's gain or loss baked in. Dividing by the inflated ending NAV on an up day understates the return -- a $10 gain on $100 should read 10%, not $10/$110, about 9.1% -- and understates it in magnitude on down days too. It's a small, direction-consistent bug on every single period that compounds into a growing error across the whole return series rather than averaging out.`,
    python: `import pandas as pd

pnl = pd.Series([10.0, -5.0, 8.0, -12.0])
starting_nav = 100.0

nav = starting_nav + pnl.cumsum()              # today's ending NAV each day
nav_prev = nav.shift(1).fillna(starting_nav)   # yesterday's (period-start) NAV

# WRONG: denominator already includes today's own P&L
wrong_returns = pnl / nav
# RIGHT: denominator is the capital base the period actually started with
correct_returns = pnl / nav_prev

print("wrong:  ", wrong_returns.round(4).tolist())
print("correct:", correct_returns.round(4).tolist())
# day 1: wrong = 10/110 = 0.0909, correct = 10/100 = 0.10 -- not a rounding gap

cum_wrong = (1 + wrong_returns).prod() - 1
cum_correct = (1 + correct_returns).prod() - 1
print("cumulative wrong:  ", round(cum_wrong, 4))
print("cumulative correct:", round(cum_correct, 4))`,
    trap: `Catching this from a single day's number is hard because 9.1% still "looks like" a plausible return next to 10% -- the bug only becomes obvious once you hand-check one period against the raw P&L and starting capital, or compare a long backtest's cumulative compounded return against an independently-computed total P&L over starting capital.`,
  },
];
