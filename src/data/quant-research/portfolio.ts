import type { QRQuestion } from "./index";

// M7 -- Portfolio Construction: turning signals into weights, why naive
// optimization fails, covariance estimation, constraints, turnover.
export const portfolioQuestions: QRQuestion[] = [
  {
    id: "qr-portfolio-20260922-leverage-margin",
    module: "portfolio",
    title: "Gross exposure vs margin: how much leverage can you actually run",
    difficulty: "warmup",
    question: `Your long-short book has 100% long and 100% short positions against 100% of NAV -- gross exposure of 200%, net exposure of 0%. A junior researcher says "we're market-neutral, so we could run this at 5x gross with no problem." What is wrong with that reasoning?`,
    thinking: `Separate two different things that both get called "risk" here. Market-neutral describes DIRECTIONAL exposure -- net beta near zero -- and it is true that a well-constructed dollar- and beta-neutral book does not move mechanically with the overall market. But gross exposure is a completely different axis: it is a statement about how much capital is deployed and how much can be lost from IDIOSYNCRATIC moves, financing costs, and forced deleveraging, none of which market-neutrality protects against. A single name blowing up 40% hurts a 5x-gross book five times as hard as a 1x-gross book, even though both are equally "market-neutral" on that day. Then there is the mechanical constraint the junior researcher is skipping entirely: margin. Brokers require collateral against both the long and short legs, and Reg T-style rules plus the broker's own risk-based haircuts set a ceiling on gross exposure per dollar of NAV -- exceeding it is not merely risky, it is often simply not executable, and even where it is executable, every dollar of leverage above 1x costs financing (the short rebate rarely fully offsets the long-side borrow), which is a certain drag that has to be cleared by the strategy's edge before leverage adds anything at all.`,
    answer: `Market-neutral only means directional (net beta) exposure is near zero -- it says nothing about how much idiosyncratic or financing risk the book carries, and that risk scales directly with GROSS exposure regardless of how neutral the net is. A single-name blowup or a liquidity-driven deleveraging hurts a 5x-gross book five times as hard as a 1x-gross book even on a day when both are equally market-neutral. Separately, margin requirements set a hard, often binding ceiling on how much gross a broker will actually finance, and every unit of leverage above 1x costs a real, certain financing spread that the strategy's edge has to clear before leverage adds anything.`,
    python: `import numpy as np

nav = 100.0
gross_target = 5.0          # the junior researcher's proposal
long_pct = short_pct = gross_target / 2.0   # 250% long, 250% short

# idiosyncratic shock: one name in the book drops 40% intraday, and it is
# a 2% position at gross 1x -- but position SIZE scales with gross exposure
position_pct_at_gross1 = 0.02
shock = -0.40

loss_at_gross1 = nav * position_pct_at_gross1 * shock
loss_at_gross5 = nav * (position_pct_at_gross1 * gross_target) * shock
print(loss_at_gross1, loss_at_gross5)   # -0.8 vs -4.0: same "neutral" book, 5x the hit

# financing drag: even with zero alpha decay, leverage above 1x is not free
borrow_rate = 0.02      # annual cost to borrow shares/cash for the long leg
short_rebate = 0.005    # partial offset earned on short-sale proceeds
net_financing_cost_per_unit_gross = borrow_rate - short_rebate

annual_drag = (gross_target - 1.0) * net_financing_cost_per_unit_gross
print(round(annual_drag, 4))   # ~6% of NAV per year just to carry the leverage,
                                # before the strategy's own edge earns a cent`,
    trap: `Treating "we are market-neutral" as a blanket justification for arbitrarily high gross exposure. Neutrality is a statement about the FIRST moment of returns relative to the market factor; gross exposure governs the variance of everything else -- idiosyncratic risk, tail risk in a liquidity crunch, and financing cost -- and none of those shrink just because net beta is zero.`,
    followUp: `Your broker cuts your margin line in half during a volatility spike, forcing you to delever from 4x gross to 2x gross in one day. What does that forced, price-insensitive deleveraging do to a market-neutral book's realized correlation to the market on exactly that day?`,
  },
  {
    id: "qr-portfolio-01-signal-to-weights",
    module: "portfolio",
    title: "From signal to weights",
    difficulty: "warmup",
    question: `You have a cross-sectional alpha signal for 500 stocks - one number per stock per day, higher means more attractive. Walk me through the simplest defensible way to turn that into portfolio weights.`,
    thinking: `Before writing code, ask what properties the weights must have. You want them monotone in the signal (better score, bigger position), insensitive to the signal's scale (a score of 3.2 versus 32 should not change the book), robust to outliers (one insane score must not become half the portfolio), and market-neutral if this is a long-short book. Ranking the signal cross-sectionally - across stocks, within each day - solves scale and outliers in one move: ranks keep only the ordering. That throws away magnitude information, which costs a little edge but buys a lot of robustness. Demeaning the ranks makes weights sum to zero, so longs fund shorts with no net market bet. Then normalize by gross exposure - the sum of absolute weights - so the book size is fixed at 1.`,
    answer: `Rank the signal cross-sectionally each day, subtract the cross-sectional mean so longs and shorts balance, then divide by the sum of absolute weights so gross exposure is exactly one. The result is a dollar-neutral book that depends only on the ordering of the signal, not its scale. That is the standard baseline before any optimizer.`,
    python: `import pandas as pd
# signal: DataFrame, index = dates, columns = stocks
ranks = signal.rank(axis=1)                # rank ACROSS stocks within each day
centered = ranks.sub(ranks.mean(axis=1), axis=0)  # demean -> weights sum to 0
gross = centered.abs().sum(axis=1)         # gross exposure before scaling
weights = centered.div(gross, axis=0)      # sum of |w| = 1: fully sized L/S book

# sanity checks you should ALWAYS run before backtesting:
# net exposure ~ 0 per day, gross exposure ~ 1 per day
assert weights.sum(axis=1).abs().max() < 1e-9
assert (weights.abs().sum(axis=1) - 1).abs().max() < 1e-9`,
    trap: `Calling rank(axis=0). That ranks each stock against its own history (a time-series bet) instead of against its peers today (a cross-sectional bet) - the backtest still runs, produces numbers, and tests a completely different strategy. Axis bugs are the classic silent killer here.`,
    followUp: `Dollar-neutral is not market-neutral. If your longs are all high-beta tech and your shorts are utilities, what residual bet are you carrying, and how would you remove it?`,
  },
  {
    id: "qr-portfolio-02-weighting-schemes",
    module: "portfolio",
    title: "Equal weight vs the optimizer",
    difficulty: "warmup",
    question: `Equal-weight, rank-weight, and mean-variance optimization all exist. When would you pick each - and why does the dumb equal-weight portfolio so often beat the optimizer out of sample?`,
    thinking: `Frame this as a bias-variance tradeoff in the weights themselves. Mean-variance weights are optimal only if you feed the optimizer the TRUE expected returns and covariances. You never have those - you have noisy estimates, and the optimizer treats the noise as information. Equal weight uses no estimates at all, so it has zero estimation error; its only sin is ignoring real differences between assets (bias). Rank weighting sits in between: it trusts the ordering of your signal but not its magnitudes. The out-of-sample winner depends on how good your estimates are relative to how different the assets truly are. With hundreds of similar stocks and short histories, estimation error dominates, so simple schemes win embarrassingly often.`,
    answer: `Equal weight when you have no reliable return or risk estimates - it is unbeatable on estimation error. Rank weight when you trust your signal's ordering but not its magnitudes - the workhorse for cross-sectional equity signals. Mean-variance only when you have a well-conditioned covariance estimate and calibrated expected returns, plus constraints to contain the damage. Equal weight wins out of sample because the optimizer's edge is smaller than the estimation noise it amplifies.`,
    trap: `Assuming more sophisticated must be better and defaulting to the optimizer. Interviewers use this question to detect candidates who have only met mean-variance in a textbook, where inputs are given, and never in production, where inputs are the whole problem.`,
    followUp: `DeMiguel, Garlappi and Uppal (2009) found 1/N beat fourteen optimized strategies out of sample. What would have to be true about your inputs for the optimizer to reliably win?`,
  },
  {
    id: "qr-portfolio-03-turnover",
    module: "portfolio",
    title: "Measuring turnover",
    difficulty: "warmup",
    question: `Given a DataFrame of daily portfolio weights, how do you compute turnover, and roughly what level should make you nervous for an equity strategy paying 5 bps a trade?`,
    thinking: `Turnover is the fraction of the book you trade per period, and it is the quantity costs are charged on - so before quoting a number, fix the convention. The sum of absolute weight changes counts every dollar bought plus every dollar sold (two-sided). Half of that is one-sided turnover. Both are used; being sloppy about which one doubles or halves your cost estimate. Then think in cost units: annual cost drag is roughly turnover per day times cost per dollar traded times 252. That single multiplication tells you whether the strategy can afford its own trading. A signal with 100 percent daily two-sided turnover at 5 bps burns about 12.6 percent a year - very few equity alphas are that strong.`,
    answer: `Two-sided turnover is the sum of absolute weight changes per day; one-sided is half that. Compute it as the row sum of the absolute first difference of the weight matrix. Rule of thumb: annual cost drag is daily turnover times cost times 252 - at 5 bps, 40 percent two-sided daily turnover costs about 5 percent a year, which already kills most equity signals. Anything near 100 percent daily needs exceptional alpha or cheaper execution.`,
    python: `import pandas as pd
# weights: dates x stocks, each row sums to ~0 (L/S) with gross 1
dw = weights.diff()                      # weight change per name per day
turn_2s = dw.abs().sum(axis=1)           # two-sided: buys + sells, in book units
turn_1s = 0.5 * turn_2s                  # one-sided convention

cost_bps = 5.0
# daily drag = dollars traded per $1 of book * cost per dollar traded
daily_drag = turn_2s * cost_bps / 10000.0
ann_drag = daily_drag.mean() * 252       # annualized cost drag on the book
# at turn_2s ~ 0.40 -> drag ~ 0.40 * 5bps * 252 ~ 5.0% per year`,
    trap: `Mixing conventions: computing two-sided turnover but applying a cost quote meant per one-sided trade (or vice versa) is a silent 2x error in the cost line - large enough to flip a go / no-go decision on a strategy.`,
  },
  {
    id: "qr-portfolio-04-error-maximization",
    module: "portfolio",
    title: "Why MV is an error maximizer",
    difficulty: "core",
    question: `People call mean-variance optimization an "error maximizer". Show me the intuition with two highly correlated assets whose expected returns differ by ten basis points.`,
    thinking: `Ask where the optimizer finds "free lunches". Unconstrained mean-variance weights are proportional to the inverse covariance matrix times expected returns. The inverse covariance amplifies whatever mu looks like along LOW-variance directions. With two assets at 0.99 correlation, the low-variance direction is the spread: long one, short the other. So the optimizer stares at a 10 bp difference in estimated returns - far inside estimation noise, since the standard error on an annual mean from a few years of data is measured in whole percentage points - and concludes the spread trade is nearly riskless free money. It loads up enormously. Flip which asset has the extra 10 bps and the entire book reverses. The optimizer is doing exactly its job on inputs that do not deserve that trust: it maximizes over errors.`,
    answer: `Unconstrained MV weights are inverse-covariance times mu, and the inverse covariance magnifies return differences along low-variance directions - which for highly correlated assets is the long-short spread. A 10 bp mu difference, pure estimation noise, becomes a huge spread bet, and flipping the noise flips the whole book. The optimizer allocates most aggressively exactly where its inputs are least distinguishable from noise - hence "error maximizer".`,
    python: `import numpy as np
sigma = 0.20
rho = 0.99                          # two nearly identical stocks
cov = np.array([[1.0, rho], [rho, 1.0]]) * sigma**2

mu_a = np.array([0.050, 0.051])     # B looks 10bp better
mu_b = np.array([0.051, 0.050])     # A looks 10bp better - pure noise flip

w_a = np.linalg.solve(cov, mu_a)    # unconstrained MV direction: inv(cov) @ mu
w_b = np.linalg.solve(cov, mu_b)
w_a = w_a / np.abs(w_a).sum()       # normalize gross to compare books
w_b = w_b / np.abs(w_b).sum()
# w_a ~ [-0.25, +0.75], w_b ~ [+0.75, -0.25]: a 10bp change in mu,
# well inside estimation error, REVERSED the long-short book.
# inv(cov) blew up the mu difference along the low-variance spread.`,
    trap: `Blaming the optimizer's math. The math is fine - the quadratic program is solved exactly. The failure is statistical: garbage-sensitive inputs. Candidates who say "mean-variance is broken" instead of "mean-variance is input-fragile" reveal they cannot locate the actual problem.`,
    followUp: `Given this, name three practical fixes and what each one implicitly shrinks: better inputs (shrunk covariance), constraints (implicit shrinkage), or resampling. Which would you reach for first and why?`,
  },
  {
    id: "qr-portfolio-05-singular-covariance",
    module: "portfolio",
    title: "500 assets, 252 days: singular",
    difficulty: "core",
    question: `You estimate a sample covariance matrix for 500 stocks from one year of daily returns and hand it to an optimizer. It explodes. Why is that matrix guaranteed to be unusable?`,
    thinking: `Count degrees of freedom before trusting any estimate. The sample covariance is built from T observations of an N-vector; after subtracting the sample mean, it is an average of T minus 1 rank-one matrices, so its rank is at most T minus 1. With N = 500 and T = 252, rank is at most 251, but the matrix is 500 by 500 - so at least 249 eigenvalues are exactly zero. A zero eigenvalue means the estimate claims some portfolio has ZERO risk. The optimizer, which divides by risk, sees infinite Sharpe in those directions and piles in without bound. Even before hard singularity, when T is merely comparable to N, the smallest eigenvalues are badly biased toward zero, so the "nearly riskless" directions are illusions of sampling error. You are also fitting 125,250 free parameters from 126,000 data points - about one observation per parameter.`,
    answer: `The sample covariance has rank at most T minus 1 = 251, but it is 500 by 500, so it is singular: at least 249 zero eigenvalues, meaning directions the estimate claims are riskless. The optimizer needs the inverse, which does not exist, and any pseudo-inverse loads infinitely on those fake riskless directions. More broadly you are estimating about 125,000 parameters from 126,000 numbers - the small eigenvalues are pure noise. You must impose structure: shrinkage or a factor model.`,
    python: `import numpy as np
rng = np.random.default_rng(0)
T, N = 252, 500
rets = rng.normal(0.0, 0.01, size=(T, N))   # one year of daily returns

S = np.cov(rets, rowvar=False)              # 500 x 500 sample covariance
print(np.linalg.matrix_rank(S))             # 251 = T - 1, never more

eig = np.linalg.eigvalsh(S)
print((eig < 1e-12).sum())                  # 249 exactly-zero eigenvalues
# each zero eigenvalue is a portfolio the estimate says has NO risk.
# an optimizer dividing by risk sees infinite Sharpe there.
# parameter count: N*(N+1)/2 = 125,250 params from T*N = 126,000 obs.`,
    trap: `Saying "just use the pseudo-inverse" or "add a tiny ridge and move on". That makes the code run but keeps the statistical disease: the smallest eigenvalues are still noise, and the optimizer still concentrates in them. The fix is a better estimator, not a numerical patch.`,
    followUp: `Suppose you had 40 years of daily data so T is much larger than N. Would you use the raw sample covariance then? What non-stationarity problem does the long window introduce?`,
  },
  {
    id: "qr-portfolio-06-ledoit-wolf",
    module: "portfolio",
    title: "Shrinkage: Ledoit-Wolf intuition",
    difficulty: "core",
    question: `Explain Ledoit-Wolf shrinkage to me like I am a PM: what is being averaged with what, and why does a deliberately biased covariance estimate produce better portfolios?`,
    thinking: `Start from the bias-variance tradeoff, because that is all shrinkage is. The sample covariance is unbiased but has huge variance when N is comparable to T - its extreme eigenvalues are too extreme. A structured target, like "every stock has the average variance and the same correlation", is heavily biased but nearly noiseless because it has only a couple of parameters. A weighted average of the two trades a little bias for a big variance reduction. Ledoit-Wolf's contribution is choosing the weight from the data itself: the noisier the sample estimate (short history, many assets), the harder you pull toward the target. Then think about what the optimizer sees: shrinkage pulls the too-big eigenvalues down and the too-small ones up, exactly deleting the fake near-riskless directions the optimizer would have exploited.`,
    answer: `It is a weighted average of the noisy sample covariance and a simple structured target - typically constant variance or constant correlation - with the weight chosen analytically to minimize expected error: more assets or fewer observations means more shrinkage. It works because portfolio quality is destroyed by the estimator's VARIANCE, especially the understated small eigenvalues the optimizer exploits. Accepting a small known bias to kill that variance yields a better-conditioned matrix and much better out-of-sample portfolios.`,
    python: `import numpy as np
rng = np.random.default_rng(1)
T, N = 252, 100
rets = rng.normal(0.0, 0.01, size=(T, N))

S = np.cov(rets, rowvar=False)              # noisy sample covariance
avg_var = np.trace(S) / N
target = avg_var * np.eye(N)                # target: equal variance, zero corr

a = 0.5                                     # shrinkage intensity, in [0, 1]
S_shrunk = (1 - a) * S + a * target         # convex combo: bias for variance
# effect on the spectrum: big eigenvalues pulled down, small ones pulled UP
# away from zero -- the fake "riskless" directions disappear.
print(np.linalg.eigvalsh(S).min(), np.linalg.eigvalsh(S_shrunk).min())

# in practice let the intensity be estimated from the data:
# from sklearn.covariance import LedoitWolf; LedoitWolf().fit(rets)`,
    trap: `Treating the shrinkage intensity as a free hyperparameter to tune on the backtest. The whole point of Ledoit-Wolf is that the intensity comes from an analytic formula driven by N, T and the data's noise level - tuning it on backtest Sharpe just reintroduces the overfitting you were trying to remove.`,
    followUp: `Shrinking toward the identity says "all stocks alike". When is a one-factor (market) target a smarter choice, and what does that start to look like as you add factors?`,
  },
  {
    id: "qr-portfolio-07-constraints",
    module: "portfolio",
    title: "Position limits and sector caps",
    difficulty: "core",
    question: `Your optimizer hands you a book with 15 percent in one small cap and 60 percent of gross in tech. What constraints do you impose, and how do you actually enforce a per-name cap on a weight vector?`,
    thinking: `First ask why the optimizer did that: concentrated weights are usually the error-maximization signature - it found a name or sector where noisy inputs looked like free money. Constraints are your admission that inputs are noisy. The standard set: per-name position limits (cap single-name event risk - one earnings blowup should not be able to end your year), sector or industry caps (your alpha is supposed to be stock selection, not an accidental tech bet), gross and net exposure bounds, and long-only if mandated. Also liquidity limits: position size as a multiple of the name's daily volume, because you must be able to exit. Implementation matters: naively clipping a weight vector and renormalizing can push other names over their caps, so real systems put constraints inside the optimizer; clipping is only a quick projection.`,
    answer: `Per-name limits, say 1 to 2 percent for a diversified book; sector caps relative to benchmark or zero for a neutral book; gross and net exposure bounds; and liquidity limits tied to average daily volume. Enforce them inside the optimization as inequality constraints - a quadratic program handles them natively. Post-hoc clipping works as a rough projection but must be iterated, because renormalizing after one clip can breach other caps.`,
    python: `import numpy as np
# w: raw optimizer weights (sums to 0, gross ~ 1), cap: per-name limit
cap = 0.02
w = raw_weights.copy()

# iterate: clip, then rescale the UNclipped names to restore gross.
# one pass is not enough -- rescaling can push new names over the cap.
for _ in range(20):
    clipped = np.clip(w, -cap, cap)          # enforce per-name bound
    free = np.abs(clipped) < cap             # names still below the cap
    excess = np.abs(w).sum() - np.abs(clipped).sum()  # gross lost to clipping
    if excess < 1e-12:
        w = clipped
        break
    # hand the lost gross back to uncapped names, pro rata
    scale = 1.0 + excess / np.abs(clipped[free]).sum()
    w = clipped
    w[free] = w[free] * scale
# production answer: express caps as constraints in the QP itself
# (e.g. cvxpy) so the optimizer trades off alpha against them directly.`,
    trap: `Clipping once and renormalizing the whole vector - the renormalization scales the capped names back above the cap. It looks fine in a quick check on small books and quietly violates limits on real ones. Compliance breaches from lazy projections are a real way people get hurt.`,
    followUp: `Constraints cost you in-sample expected return by construction. Argue why the constrained portfolio can still have HIGHER realized out-of-sample return - what is being implicitly regularized?`,
  },
  {
    id: "qr-portfolio-08-turnover-control",
    module: "portfolio",
    title: "Cutting turnover without killing alpha",
    difficulty: "core",
    question: `Your target weights jump around day to day and trading costs are eating most of the alpha. How do you cut turnover, and how do you decide how much smoothing is too much?`,
    thinking: `Recognize the real tradeoff: costs are certain and paid now; alpha is noisy and decays over time. Chasing every wiggle of the target pays certain costs for uncertain, fleeting edge. The standard fixes: smooth the target weights over time (an exponentially weighted average of recent targets), trade only partway toward the target each day, or ignore small deviations entirely with a no-trade band. All three are the same idea - do not pay to correct noise. The dial is set by alpha decay versus cost: if your signal predicts returns over the next month, reacting within a day buys almost nothing, so smooth hard; if alpha decays in two days, smoothing over ten destroys the strategy. The honest way to choose: backtest net-of-cost Sharpe across smoothing half-lives and look for the plateau - then pick the slower end of it.`,
    answer: `Smooth the target weights - for example an exponentially weighted average with a half-life of a few days - or equivalently trade only a fraction of the way to target each day, and add a no-trade band for small drifts. The right amount of smoothing comes from the alpha's decay horizon: smooth as hard as you can before pre-cost alpha starts dropping faster than costs. Choose the half-life on net-of-cost performance and take the conservative end of the plateau.`,
    python: `import pandas as pd
# target: dates x stocks raw target weights from the signal
hl = 5  # half-life in days -- the smoothing dial

# ewm along TIME smooths each name's weight path; fully vectorized,
# equivalent to trading a fixed fraction toward target each day
smooth = target.ewm(halflife=hl).mean()

# re-normalize gross so smoothing does not shrink the book
smooth = smooth.div(smooth.abs().sum(axis=1), axis=0)

turn_raw = target.diff().abs().sum(axis=1).mean()
turn_smooth = smooth.diff().abs().sum(axis=1).mean()
# typical outcome: turnover drops 60-80% while the signal's
# information is mostly retained IF alpha decays slower than hl.
# decision rule: sweep hl in {1,2,5,10,20}, plot NET sharpe, take
# the slow end of the plateau (favor fewer trades at equal sharpe).`,
    trap: `Optimizing gross Sharpe and then subtracting costs at the end. Turnover control changes the optimal portfolio itself - the cost-aware answer holds positions the cost-blind answer would flip. If costs only enter as a final subtraction, you never actually searched the cost-efficient strategy space.`,
    followUp: `Your signal is a fast 2-day reversal worth 8 percent a year gross, at 100 percent daily turnover and 5 bps costs. Is any smoothing half-life going to save it, or is this alpha simply not yours to harvest?`,
  },
  {
    id: "qr-portfolio-09-risk-parity",
    module: "portfolio",
    title: "Risk parity intuition",
    difficulty: "core",
    question: `A classic 60/40 stock-bond portfolio is often called a disguised equity bet. What does risk parity do differently, and what is the actual quantity it equalizes?`,
    thinking: `Separate dollars from risk. In a 60/40, stocks have roughly 60 percent of the dollars but - because equity volatility is three to four times bond volatility - contribute on the order of 90 percent of the portfolio's variance. The dollar allocation is diversified; the risk allocation is not. Risk parity's move: allocate so each asset contributes EQUALLY to total portfolio risk, where an asset's risk contribution is its weight times its marginal contribution to portfolio volatility (these contributions conveniently sum to total risk). Low-vol assets get more dollars, high-vol assets fewer; with equal pairwise correlations this reduces to inverse-volatility weighting. Notice what is NOT needed: expected returns. That is the appeal - it is a pure risk allocation, immune to return estimation error. The catch: to make low-vol assets matter, real implementations lever the portfolio, so you are implicitly betting that leverage stays cheap and available.`,
    answer: `Risk parity equalizes risk contributions, not dollars: each asset's weight times its marginal contribution to portfolio volatility is the same across assets. Since equities are 3-4x more volatile than bonds, they get far fewer dollars than in 60/40, fixing the fact that 60/40's variance is about 90 percent equity-driven. It needs no expected returns - its main appeal - but typically requires leverage to hit return targets, which is its main hidden risk.`,
    python: `import numpy as np
import pandas as pd
# rets: daily returns, columns = assets
cov = rets.cov().to_numpy() * 252            # annualized covariance

vol = np.sqrt(np.diag(cov))
w_iv = (1.0 / vol) / (1.0 / vol).sum()       # inverse-vol: the simple proxy

def risk_contrib(w, cov):
    port_var = w @ cov @ w
    # RC_i = w_i * (cov @ w)_i / port_var -- shares of total variance,
    # they sum to 1 by construction (Euler decomposition)
    return w * (cov @ w) / port_var

print(risk_contrib(w_iv, cov))               # equal ONLY if correlations equal
# true risk parity solves for exactly equal RC with the full matrix --
# a small fixed-point iteration or convex solve. inverse-vol is the
# right first answer and the right benchmark for whether the extra
# machinery changes anything.`,
    trap: `Equating risk parity with inverse-volatility weighting. Inverse-vol ignores correlations: two highly correlated assets each get full weight and jointly dominate risk. Inverse-vol is the diagonal approximation; risk parity proper equalizes contributions under the full covariance.`,
    followUp: `Risk parity levers bonds. Walk me through what happened to that trade in a fast rate-hiking cycle like 2022, when stocks and bonds fell together and the correlation assumption broke.`,
  },
  {
    id: "qr-portfolio-10-dollar-vs-beta-neutral",
    module: "portfolio",
    title: "Dollar-neutral vs beta-neutral",
    difficulty: "core",
    question: `Your long-short book has equal dollars long and short, yet it loses money almost every time the market sells off. What is going on, and how do you fix the weights?`,
    thinking: `Dollar-neutral constrains the SUM of weights to zero; market exposure is the sum of weights TIMES betas. If your signal likes speculative names, your longs might average beta 1.3 while your shorts average 0.8 - net beta about plus 0.5 on gross of 1, so half of a market position is hiding inside your "neutral" book. Every market drawdown shows up in your P&L and your measured alpha is contaminated with market return. The fix is to constrain the beta-weighted sum to zero instead: either size the short side up until dollars-times-beta balances, or project the beta component out of the weight vector - subtract from w its projection onto the beta vector. The deeper habit being tested: neutrality is always with respect to some factor. Dollar, beta, sector, and style neutrality are different constraints, and you should know which ones your book actually satisfies.`,
    answer: `Equal dollars is not zero market exposure. Net beta is the position-weighted sum of betas; a low-beta-short, high-beta-long book can be dollar-neutral and still carry substantial positive beta, which is exactly what bleeds in selloffs. Fix it by constraining beta-weighted exposure to zero - project the beta direction out of the weights or rebalance the sides in beta terms. Then check the same logic for sectors and styles: neutrality is factor-specific.`,
    python: `import numpy as np
# w: dollar-neutral weights (sums to 0), beta: per-stock market betas
net_beta = w @ beta                    # the exposure that is hurting you
print(net_beta)                        # e.g. +0.5 despite sum(w) == 0

# remove it: subtract the projection of w onto the beta vector,
# i.e. the smallest weight change that zeroes the beta exposure
w_bn = w - beta * (w @ beta) / (beta @ beta)
print(w_bn @ beta)                     # ~ 0: beta-neutral now

# caution: the projection changes net dollars slightly --
# re-impose dollar neutrality and iterate a couple of times if you
# want both, or solve both constraints jointly with least squares.
print(w_bn.sum())`,
    trap: `Using betas estimated over a long calm window. Beta is time-varying and rises in crises for exactly the speculative names long-short signals love - so a book neutralized to stale betas becomes long the market at the worst possible moment. Use rolling or shrunk betas and stress the estimate.`,
    followUp: `You have beta-neutralized and the book still bleeds on big down days. What convexity or crowding stories could explain residual drawdown correlation, and how would you test for them?`,
  },
  {
    id: "qr-portfolio-11-constraints-as-shrinkage",
    module: "portfolio",
    title: "The constrained optimizer wins",
    difficulty: "hard",
    question: `In-sample, your unconstrained mean-variance backtest clearly beats the long-only, position-capped version. Which one goes to production, and what is the statistical argument - not just the risk-management one?`,
    thinking: `Resist the framing that constraints only exist for compliance. Ask what a binding constraint does to the SOLUTION. Jagannathan and Ma showed that imposing no-short-sale and position-limit constraints on a minimum-variance problem yields the same portfolio you would get UNCONSTRAINED under a modified covariance matrix - one where the constraints have effectively shrunk the offending entries. A binding upper bound on a stock is mathematically equivalent to reducing its estimated covariances; a binding long-only constraint on a stock is equivalent to raising them. So constraints are shrinkage applied exactly where the estimates were extreme enough to produce extreme weights - which, per the error-maximization logic, is where estimates are most likely to be wrong. The in-sample gap is not evidence against the constrained version; it is a measurement of how much estimation noise the unconstrained version is fitting.`,
    answer: `The constrained one. Constraints are implicit shrinkage: Jagannathan-Ma showed a constrained minimum-variance solution equals the unconstrained solution under a shrunk covariance matrix, with shrinkage applied precisely to the entries whose extreme estimates produced extreme weights. The unconstrained portfolio's in-sample edge is largely a fit to estimation error, and out of sample that edge reverses. In-sample superiority of the unconstrained book is expected and is not evidence.`,
    trap: `Answering only "constraints control risk" or "compliance requires it". True but shallow - it concedes that constraints cost performance. The point being tested is that constraints frequently IMPROVE out-of-sample performance because they regularize noisy inputs. Missing that marks you as someone who would quietly loosen the caps to chase the backtest.`,
    followUp: `If constraints are just crude shrinkage, why not drop them and do the shrinkage properly in the covariance estimator? What do explicit constraints still buy you that a better estimator cannot?`,
  },
  {
    id: "qr-portfolio-12-factor-covariance",
    module: "portfolio",
    title: "Factor-model covariance",
    difficulty: "hard",
    question: `You need a covariance matrix for a 3,000-stock universe and the sample estimate is hopeless. Walk me through the factor-model construction and why it is both estimable and invertible.`,
    thinking: `Start with parameter counting, because that is the disease being cured. A 3,000-stock covariance has about 4.5 million free parameters; you have perhaps 250 recent, relevant daily observations per stock. No estimator survives that ratio without structure. The factor model asserts returns are driven by K common factors (market, size, value, momentum, industries - K around 10 to 70) plus independent stock-specific noise. Then covariance = B F B-transpose + D: loadings matrix times a small K-by-K factor covariance plus a diagonal of specific variances. Parameter count collapses to roughly N times K plus K squared plus N - tens of thousands, not millions. Invertibility comes free: D's strictly positive diagonal makes the whole matrix positive definite, and the Woodbury identity inverts it cheaply. The price is model risk: any correlation your factors miss - a crowded trade, a thematic link - is invisible to the optimizer.`,
    answer: `Assume K common factors drive returns: covariance = B F Bt + D, where B is N-by-K loadings, F is the small factor covariance, and D is diagonal specific variance. Parameters drop from about 4.5 million to tens of thousands, so 250 observations suffice; and D's positive diagonal guarantees positive definiteness, so the inverse always exists and is cheap via Woodbury. The cost is model risk: correlations outside the factor structure are invisible.`,
    python: `import numpy as np
rng = np.random.default_rng(2)
N, K, T = 500, 10, 252

# in practice B comes from time-series regressions on factor returns
# or from a vendor model (Barra-style fundamental loadings)
B = rng.normal(size=(N, K))                  # factor loadings
f = rng.normal(0.0, 0.01, size=(T, K))       # factor return history
F = np.cov(f, rowvar=False) * 252            # KxK: only K*(K+1)/2 = 55 params
spec = rng.uniform(0.02, 0.10, N)            # specific variances, N params

Sigma = B @ (F @ B.T)                        # systematic part, rank K
Sigma[np.arange(N), np.arange(N)] += spec    # + diagonal D -> full rank

print(np.linalg.eigvalsh(Sigma).min() > 0)   # True: positive definite
# param count: N*K + K*(K+1)/2 + N = 5555 vs N*(N+1)/2 = 125,250
# for N=3000: ~33k vs ~4.5M -- the difference between estimable and not.`,
    trap: `Forgetting that everything off-structure is assumed away: D is diagonal, so any residual correlation between two stocks not captured by the factors is modeled as zero. Crowded trades and thematic baskets live exactly there - the factor model says the position is diversified while the crowd heads for the same exit.`,
    followUp: `Your optimizer systematically loads up on whatever the factor model cannot see - alpha orthogonal to the risk model looks free. How do you detect and manage this "alpha eats the residual" failure mode?`,
  },
  {
    id: "qr-portfolio-13-no-trade-band",
    module: "portfolio",
    title: "No-trade bands",
    difficulty: "hard",
    question: `Every day your book drifts slightly from target and your execution desk asks whether to trade it back. Costs are real. Describe a no-trade band policy and how you would size the band.`,
    thinking: `Set up the asymmetry first: the cost of trading is certain and paid immediately; the benefit of correcting a small deviation is a tiny expected-alpha and risk improvement that is itself noisy. For small deviations the certain cost exceeds the uncertain benefit, so the optimal policy has a region of inaction - a band around the target inside which you do nothing. Classic transaction-cost theory (Constantinides, Davis-Norman) formalizes this: with proportional costs the solution is exactly a no-trade region, and you trade only to the nearest EDGE of the band, not back to its center - trading to center overshoots into freshly paid costs. Band width scales up with cost rate and down with the penalty for being off-target (risk aversion times variance of the drift, and alpha decay speed). Practically: simulate net Sharpe across band widths, expect a broad plateau, and pick the wide end.`,
    answer: `Define a band around each target weight - say plus or minus 50 bps or a risk-scaled equivalent - and do nothing while positions sit inside it. When a position exits the band, trade only back to the band edge, not to target: to the edge captures most of the benefit at minimum cost, and trading to center is provably wasteful under proportional costs. Size the band on cost rate versus the risk and alpha penalty of drifting, and validate by sweeping band width on net-of-cost performance.`,
    python: `import numpy as np
# current, target: weight vectors for one rebalance decision
band = 0.005                       # half-width: 50 bps of book per name

drift = current - target
outside = np.abs(drift) > band     # only these names justify paying costs

# trade to the band EDGE, not to target: classic proportional-cost result
# (trading to center = paying extra cost to buy back optionality you
#  will burn again tomorrow)
edge = target + np.sign(drift) * band
new_w = np.where(outside, edge, current)

traded = np.abs(new_w - current).sum()      # two-sided turnover this decision
# sizing the band: wider when costs are high, narrower when the alpha
# decays fast or the name is volatile (drifts hurt more). in practice:
# sweep band in {10, 25, 50, 100} bps and pick the wide end of the
# net-sharpe plateau.`,
    trap: `Trading back to the target instead of the band edge. It feels tidier and it is measurably wrong: you pay extra cost now to buy distance from the band that tomorrow's drift consumes anyway. Under proportional costs the optimal action never enters the interior of the band.`,
    followUp: `Your costs are not proportional - there is a fixed ticket cost per order too. How does the optimal policy change, and why does it now trade past the edge into the band?`,
  },
  {
    id: "qr-portfolio-20260808-black-litterman",
    module: "portfolio",
    title: "Black-Litterman: blending views with the prior",
    difficulty: "core",
    question: `Your team has a signal-implied expected return vector, but you know raw mean-variance on top of it produces the usual corner-heavy, unstable weights. Someone suggests Black-Litterman. Explain the core idea in a minute, without the matrix algebra.`,
    thinking: `Black-Litterman is not a different optimizer -- it is a smarter way to construct the expected-return INPUT that mean-variance is so sensitive to. Start from a neutral, stable prior: reverse-optimize the market-cap-weighted portfolio to find the expected returns that WOULD justify it under a chosen risk aversion. That prior is, by construction, close to well-diversified weights, because it is derived from a well-diversified portfolio. Then treat your signal's views as a Bayesian update on top of that prior, where your confidence in each view controls how far the posterior gets pulled away from the market anchor. Because the optimizer starts from an already-stable, diversified estimate rather than a noisy raw sample mean, even a fully confident view only pulls the result toward what your signal says -- it does not reintroduce the instability of feeding raw historical means straight into mean-variance. That is the whole intuition for why Black-Litterman weights look far saner than naive optimization.`,
    answer: `Black-Litterman does not replace the optimizer -- it replaces the noisy expected-return input. It starts from a stable prior (the returns implied by reverse-optimizing the market-cap portfolio), then Bayesian-updates that prior with your views, weighted by your confidence in each. Because the starting point is already diversified and stable, the posterior stays tame even with confident views, unlike feeding raw signal means or raw historical means directly into mean-variance.`,
    python: `import numpy as np

# --- step 1: reverse-optimize the market-implied prior ---
# w_mkt: market-cap weights, Sigma: covariance, delta: risk aversion
delta = 2.5
pi = delta * Sigma @ w_mkt              # implied equilibrium returns (the prior)

# --- step 2: express views as a linear pick matrix P, view returns Q ---
# example: one relative view -- asset 0 outperforms asset 1 by 2% annualized
P = np.array([[1.0, -1.0, 0.0]])
Q = np.array([0.02])
tau = 0.05                              # scales prior uncertainty (small = confident prior)
omega = np.diag(np.diag(P @ (tau * Sigma) @ P.T))   # view uncertainty from view variance

# --- step 3: Bayesian blend of prior and views ---
inv_term = np.linalg.inv(np.linalg.inv(tau * Sigma) + P.T @ np.linalg.inv(omega) @ P)
mu_bl = inv_term @ (np.linalg.inv(tau * Sigma) @ pi + P.T @ np.linalg.inv(omega) @ Q)
# mu_bl feeds the SAME mean-variance optimizer -- only the input changed`,
    trap: `Treating Black-Litterman as "just another optimizer" and skipping the market-prior step -- feeding it raw signal-implied expected returns as if they were the view on EVERY asset with full confidence. That collapses back to plain mean-variance on noisy inputs, with the same instability, just more machinery.`,
    followUp: `How would you set the confidence, omega, on your own signal's view within Black-Litterman, and what happens to the posterior as that confidence goes to zero versus infinity?`,
  },
  {
    id: "qr-portfolio-20260809-kelly-criterion",
    module: "portfolio",
    title: "Kelly criterion: why full Kelly is too aggressive",
    difficulty: "warmup",
    question: `For a repeated bet with edge (probability of winning p, even-money payoff), the Kelly criterion says bet a fraction f = 2p - 1 of your bankroll to maximize long-run growth rate. A junior researcher proposes sizing every position at its full Kelly fraction. What goes wrong in practice, and what do practitioners actually do?`,
    thinking: `Start from what Kelly optimizes: expected LOG growth rate of bankroll, which is the right objective only if you know p exactly and the bets are the sequential, reinvest-everything kind the derivation assumes. Neither holds in real trading. Estimated edge is noisy -- p is really p-hat, a sample estimate with its own standard error -- and Kelly sizing is punishing in the wrong direction: overestimating your edge even slightly pushes the Kelly fraction toward or past the true optimum, and betting more than the TRUE Kelly fraction does not just reduce growth a little, it can make growth NEGATIVE even though your true edge is positive, because the position becomes large enough that its own variance dominates. There is also a practical-drawdown problem separate from estimation error: full Kelly portfolios experience enormous drawdowns even with perfectly known parameters, which no real allocator tolerates. The standard response is fractional Kelly -- betting a quarter to a half of the computed size -- trading some growth rate for a large reduction in variance and estimation-error fragility.`,
    answer: `Full Kelly assumes you know your true edge exactly; in practice the edge is an estimate, and overbetting past the true optimal fraction can turn a genuinely positive edge into negative realized growth, while underbetting only costs growth rate linearly. Even with perfectly known parameters, full Kelly portfolios carry drawdowns far beyond what any real allocator tolerates. Practitioners use fractional Kelly -- typically a quarter to a half of the computed fraction -- trading some growth rate for a large reduction in variance and estimation-error fragility.`,
    python: `import numpy as np

def kelly_fraction(p, b=1.0):
    # b: payoff odds (b=1 for even money). Full Kelly fraction of bankroll.
    q = 1 - p
    return p - q / b

def simulate_growth(p_true, f, n_bets=2000, trials=500, seed=0):
    rng = np.random.default_rng(seed)
    wins = rng.random((trials, n_bets)) < p_true
    growth = np.where(wins, np.log(1 + f), np.log(1 - f))
    return growth.sum(axis=1).mean() / n_bets     # avg log growth per bet

p_true = 0.55                        # true edge, unknown in practice
f_full = kelly_fraction(p_true)      # 0.10 -- "true" full Kelly

# what happens if your ESTIMATE of p overshoots slightly, and you bet
# full Kelly on the estimate instead of the truth:
for p_hat in [0.53, 0.55, 0.58, 0.65]:
    f_bet = kelly_fraction(p_hat)                       # sized on the estimate
    g = simulate_growth(p_true, f_bet)                  # but TRUE edge is 0.55
    print(round(p_hat, 2), round(f_bet, 3), round(g, 5))
# overestimating p pushes f_bet past the true optimum -- growth degrades,
# and can go negative well before f_bet reaches 1.0

# fractional Kelly: deliberately undersize to buy robustness
f_half = 0.5 * f_full
print("half-Kelly growth:", round(simulate_growth(p_true, f_half), 5))`,
    trap: `Computing Kelly fractions per-position independently across a multi-asset book and summing them, ignoring correlation between positions. Kelly sizing is derived for a single repeated bet; a portfolio of correlated positions each sized at its own standalone Kelly fraction can carry far more joint risk than any single-asset Kelly calculation accounted for.`,
    followUp: `How would you extend Kelly sizing to a book of several correlated signals at once, and what quantity from the portfolio-construction toolkit does that generalization end up needing?`,
  },
  {
    id: "qr-portfolio-20260810-covariance-shrinkage",
    module: "portfolio",
    title: "Ledoit-Wolf shrinkage vs the sample covariance matrix",
    difficulty: "core",
    question: `You estimate a 500-stock covariance matrix from 3 years of daily returns, about 750 observations, and feed it straight into a mean-variance optimizer. The resulting weights are wild and concentrated in a handful of names with suspiciously tiny estimated variance. What is going wrong, and how does shrinkage estimation like Ledoit-Wolf fix it?`,
    thinking: `Count degrees of freedom before blaming the optimizer: a 500-by-500 covariance matrix has roughly 125,000 free parameters (N times N+1 over 2), estimated from only 750 observations -- badly underdetermined, and the sample covariance matrix is provably the worst-conditioned estimate consistent with the data in exactly this regime, with its smallest eigenvalues systematically biased toward zero and largest eigenvalues biased upward, pure estimation noise rather than real structure. A mean-variance optimizer actively hunts for combinations with the smallest estimated variance, so it disproportionately loads onto whichever noise-driven near-zero eigenvalue looks cheapest -- concentrated weights in a handful of names are the signature of an optimizer exploiting estimation error, not genuine diversification insight. Shrinkage estimation, Ledoit-Wolf being the standard data-driven version, pulls the sample covariance toward a simpler, lower-variance target (often constant correlation) with a shrinkage intensity chosen to minimize expected estimation error -- trading a little bias for a large reduction in variance, directly countering what the optimizer was exploiting.`,
    answer: `With 500 assets and 750 observations, the sample covariance matrix has far more free parameters than data can pin down, so its smallest eigenvalues are pushed toward zero purely by estimation noise -- and a mean-variance optimizer actively seeks out exactly those noise-driven "cheap" combinations, producing the wild, concentrated weights you are seeing. Ledoit-Wolf shrinkage pulls the sample covariance toward a simpler, lower-variance target such as constant correlation, with the shrinkage intensity chosen to minimize expected estimation error -- trading a small amount of bias for a large reduction in the noise the optimizer would otherwise chase.`,
    python: `import numpy as np
from sklearn.covariance import LedoitWolf

# rets: 750 x 500 array of daily returns (obs x assets) -- N close to T,
# the classic regime where the sample covariance is dangerously noisy
rng = np.random.default_rng(0)
rets = rng.standard_normal((750, 500)) * 0.01

sample_cov = np.cov(rets, rowvar=False)
eigs_sample = np.linalg.eigvalsh(sample_cov)
print("sample cov smallest/largest eig:", eigs_sample[0], eigs_sample[-1])
# smallest eigenvalues pinned near zero -- pure noise, not real near-zero risk

lw = LedoitWolf().fit(rets)
shrunk_cov = lw.covariance_
print("shrinkage intensity chosen:", round(lw.shrinkage_, 3))

eigs_shrunk = np.linalg.eigvalsh(shrunk_cov)
print("shrunk cov smallest/largest eig:", eigs_shrunk[0], eigs_shrunk[-1])
# spectrum is compressed toward the target -- the optimizer has far less
# spurious near-zero risk to exploit`,
    trap: `"Fixing" the ill-conditioned matrix by adding a small constant to the diagonal, chosen by trial and error until the optimizer's weights look reasonable. That is shrinkage without a principled target or a data-driven intensity -- it works by accident for one dataset and needs re-tuning by eye every time the universe or window changes, whereas Ledoit-Wolf's intensity is derived to minimize expected estimation error and requires no manual tuning.`,
    followUp: `Your universe has clear sector structure. Would you shrink toward a constant-correlation target, or toward a factor-model-implied covariance instead, and what does each target assume that the other does not?`,
  },
  {
    id: "qr-portfolio-20260811-hrp",
    module: "portfolio",
    title: "Hierarchical Risk Parity: allocating without inverting",
    difficulty: "hard",
    question: `Your covariance matrix is already Ledoit-Wolf shrunk, but mean-variance optimization on a 200-stock universe still produces concentrated, unstable weights. A colleague suggests Hierarchical Risk Parity instead of any matrix-inversion-based optimizer. What is the core idea, and why does avoiding inversion actually help?`,
    thinking: `Trace the disease back to its mechanism: mean-variance optimization, even fed a shrunk covariance matrix, still needs the matrix's INVERSE, and matrix inversion is precisely the operation that amplifies estimation error along near-collinear or low-variance directions -- the same error-maximization mechanism from the earlier two-highly-correlated-assets card, just at 200-asset scale instead of two. Shrinkage helps by improving the matrix being inverted, but it does not remove the inversion step or its error-amplifying structure. Hierarchical Risk Parity, from Lopez de Prado, sidesteps inversion entirely with three steps: first, cluster the assets into a hierarchy (a dendrogram) using a correlation-based distance, so similar, substitutable assets group together; second, reorder the covariance matrix according to that hierarchy via quasi-diagonalization, placing similar assets near each other; third, allocate risk top-down through the tree via recursive bisection -- at each split, divide the current risk budget between the two child clusters in inverse proportion to their own variances, recursing down to individual assets. The only matrix operations used anywhere are variances of small sub-groups of assets, never a full-matrix inverse -- so noisy near-zero eigenvalues in the full covariance matrix never get the chance to blow up into extreme weights the way they do under direct inversion. The clustering step also uses only the RANK structure of correlations to decide groupings, which is more robust to estimation noise than trusting the exact magnitudes an inverted matrix depends on.`,
    answer: `Mean-variance still needs the covariance matrix's inverse even after shrinkage, and inversion is exactly what amplifies estimation error along noisy, near-collinear directions. HRP never inverts the full matrix at all: it clusters assets into a hierarchy by correlation-based distance, reorders the matrix to place similar assets together, then allocates risk top-down through the tree by recursive bisection -- splitting the budget between two clusters inversely to their own variances, all the way down to single assets. The only matrix operations are variances of small sub-groups, so a noisy near-zero eigenvalue in the full matrix never gets the chance to explode into an extreme weight the way direct inversion allows.`,
    python: `import numpy as np
import pandas as pd
from scipy.cluster.hierarchy import linkage

# rets: dates x assets returns; cov, corr computed as usual
rng = np.random.default_rng(3)
T, N = 500, 8
rets = pd.DataFrame(rng.normal(0, 0.01, size=(T, N)))
cov = rets.cov()
corr = rets.corr()

# step 1: correlation-based distance, then hierarchical clustering
dist = np.sqrt(0.5 * (1 - corr))                 # a valid distance from correlation
link = linkage(dist.values[np.triu_indices(N, 1)], method="single")

# steps 2-3: recursive bisection down the cluster tree -- simplified,
# illustrative version (no quasi-diagonal reordering shown)
def cluster_var(cov, items):
    sub = cov.loc[items, items]
    ivp = 1.0 / np.diag(sub)                     # inverse-variance WITHIN the cluster
    w = ivp / ivp.sum()
    return w @ sub.values @ w                     # cluster's own variance, no full inverse

def recursive_bisection(cov, items):
    w = pd.Series(1.0, index=items)
    clusters = [items]
    while not all(len(c) == 1 for c in clusters):
        clusters = [c[i:j] for c in clusters for i, j in
                    ((0, len(c) // 2), (len(c) // 2, len(c))) if len(c[i:j]) > 0]
        for i in range(0, len(clusters), 2):
            if i + 1 >= len(clusters):
                continue
            c0, c1 = clusters[i], clusters[i + 1]
            v0, v1 = cluster_var(cov, c0), cluster_var(cov, c1)
            alpha = 1.0 - v0 / (v0 + v1)          # more variance -> less budget
            w[c0] *= alpha
            w[c1] *= (1.0 - alpha)
    return w

weights = recursive_bisection(cov, list(cov.columns))
print(weights.round(3))`,
    trap: `Treating HRP as needing no covariance estimate at all, the same way naive risk parity is sometimes oversimplified to plain inverse-volatility weighting. HRP still uses the covariance matrix at every step -- for the correlation distances that build the clustering, and for the small sub-group variances used in the recursive bisection -- it is only the FULL-MATRIX inverse that is avoided, so garbage-in on the covariance estimate itself still degrades HRP, just less catastrophically than it degrades direct mean-variance.`,
    followUp: `How would you actually validate that HRP produces more stable out-of-sample weights than shrunk mean-variance, rather than taking the claim on faith? (Bootstrap resample the return history many times, build both sets of weights on each resample, and compare the variance of the resulting weight vectors across resamples -- Lopez de Prado's own methodology for demonstrating HRP's stability advantage.)`,
  },
  {
    id: "qr-portfolio-20260812-vol-targeting",
    module: "portfolio",
    title: "Volatility targeting with trailing realized vol",
    difficulty: "core",
    question: `Your strategy's raw signal produces a position, but its realized volatility swings between 8% and 25% annualized across different market regimes, making risk hard to budget for. You're asked to add volatility targeting so it runs at a steady 12% annualized vol. How do you implement it, and what's the main pitfall?`,
    thinking: `Vol targeting scales the position each period by target_vol divided by a trailing realized-vol estimate, so you lever up when recent vol has been low and delever when it's been high, aiming to hold forward-looking risk roughly constant. The estimate itself -- an EWMA or rolling std of past returns, annualized -- is necessarily backward-looking, and that is the core pitfall: on a sudden vol spike, you're still scaled up from yesterday's calm reading right as the spike hits, then you delever right as it subsides, a reactive rather than predictive pattern that can hurt most on the days that matter. A second, more mechanical pitfall: an unbounded scale factor. If trailing vol reads near zero during a quiet stretch, target_vol divided by it can produce an absurd leverage multiple, so the scale needs a hard cap.`,
    answer: `Scale the position each period by target_vol divided by a trailing realized-vol estimate (an EWMA or rolling std of past returns, annualized), so you lever up in calm regimes and delever in turbulent ones. Main pitfall: the estimate is backward-looking, so on a sudden vol spike you're still scaled up from yesterday's calm reading right as the spike hits, then you delever right as it subsides -- reactive, not predictive, and it can hurt most on the days that matter. Always cap the leverage multiplier too, or a quiet-period trailing vol near zero produces an absurd scale-up.`,
    python: `import pandas as pd
import numpy as np

rets = pd.Series(strategy_returns)   # raw strategy daily returns, unscaled

TARGET_VOL = 0.12
LOOKBACK = 20             # ~1 trading month; shorter = more reactive, noisier
MAX_LEVERAGE = 3.0         # hard cap -- prevents a near-zero vol reading from
                           # producing an absurd scale factor

# trailing realized vol, annualized; shift(1) so today's scale uses only
# information available BEFORE today's return is known
trailing_vol = (rets.rolling(LOOKBACK).std() * np.sqrt(252)).shift(1)

scale = (TARGET_VOL / trailing_vol).clip(upper=MAX_LEVERAGE)
scaled_rets = rets * scale

# check it actually worked: realized vol should now cluster near target,
# though never exactly -- the estimator always lags true regime changes
realized_after = scaled_rets.std() * np.sqrt(252)`,
    trap: `Forgetting the shift(1) on the vol estimate, so today's scale factor is computed using a rolling window that includes today's own return. That leaks today's realized outcome into today's sizing decision -- the backtest looks smoother and better than any live implementation could ever be.`,
    followUp: `During a sudden vol spike, your scaled strategy delevers a day late every time, and a colleague suggests switching from a rolling window to an EWMA with a short halflife to react faster. What does that trade away in calm periods?`,
  },
  {
    id: "qr-portfolio-20260813-long-only-corner-solution",
    module: "portfolio",
    title: "Long-only constraints and the corner solution problem",
    difficulty: "warmup",
    question: `Your unconstrained mean-variance optimizer wants to short several names to hedge the book, but the fund is long-only. You add the constraint weights >= 0 and re-optimize. The resulting portfolio holds a large position in just a handful of names and zero in most others, even though your alpha signal was smoothly graded across the whole universe. Why does that happen, and is it a bug?`,
    thinking: `Not a bug -- it is what a quadratic program with an inequality constraint does structurally. The unconstrained mean-variance solution is a smooth linear function of the expected-return vector, so a smoothly-graded alpha signal naturally produces smoothly-graded weights. Add weights >= 0 and the geometry changes: whenever the unconstrained optimum wants a negative weight on some name, most likely because it is a good short-side hedge for the rest of the book, the constrained optimum cannot honor that, so the solver pushes that weight to exactly its boundary, zero, rather than to some small positive compromise. With enough names hitting their zero boundary simultaneously, weight has to concentrate somewhere to satisfy the budget and risk targets, and it concentrates on whichever remaining names are most useful for risk reduction -- producing a small set of large positions even from smooth input alpha. This is the textbook "corner solution" of constrained quadratic optimization: the constraint doesn't gently dampen the extreme names, it clips them to a hard boundary, and the freed-up risk budget has to go somewhere.`,
    answer: `Not a bug -- it is the geometry of a quadratic program under an inequality constraint. The unconstrained optimum wanted negative weight on several names as hedges; long-only clips each of those to exactly zero rather than some smoothed-down small value, and the risk budget that would have gone to those hedges concentrates instead into whichever remaining names are most useful for reducing portfolio risk, even though the input alpha was smooth. This "corner solution" behavior is standard for constrained mean-variance and is a direct consequence of adding a hard boundary, not evidence something is broken.`,
    python: `import numpy as np
from scipy.optimize import minimize

rng = np.random.default_rng(0)
n = 8
alpha = np.linspace(-0.02, 0.03, n)          # smoothly graded, includes negatives
cov = 0.02 * np.eye(n) + 0.005 * np.ones((n, n))

def neg_utility(w, risk_aversion=5.0):
    return -(w @ alpha - 0.5 * risk_aversion * w @ cov @ w)

budget = {"type": "eq", "fun": lambda w: w.sum() - 1.0}

unconstrained = minimize(neg_utility, x0=np.full(n, 1 / n), constraints=[budget])
long_only = minimize(neg_utility, x0=np.full(n, 1 / n), constraints=[budget],
                      bounds=[(0, None)] * n)   # weights >= 0

print("unconstrained weights:", unconstrained.x.round(3))
print("long-only weights:    ", long_only.x.round(3))
# negative-alpha names go to exactly 0.0 under long-only, not a small
# damped value -- and the freed budget concentrates on the top few names`,
    trap: `Reading concentrated long-only weights as a sign the optimizer is broken or the covariance estimate is unstable, and reaching straight for shrinkage or position caps to "fix" it. The concentration here is a direct, correct consequence of the long-only constraint itself -- caps and shrinkage may still be worth adding for other reasons, but they are not fixing a bug.`,
    followUp: `Adding sector caps on top of the long-only constraint reduces the concentration somewhat but doesn't eliminate it. Why do sector caps only partially address a problem that is fundamentally about individual-name corner solutions, not sector-level ones?`,
  },
  {
    id: "qr-portfolio-20260814-gross-vs-net-exposure",
    module: "portfolio",
    title: "Gross exposure vs net exposure",
    difficulty: "core",
    question: `Your long-short book has weights summing to +0.08 net but the risk desk flags it as running 1.4x gross. Explain the difference between those two numbers to a risk manager who's only seen the net figure, and why both matter.`,
    thinking: `Net exposure is sum(weights) -- longs minus shorts, the book's directional tilt to the market. Gross is sum(abs(weights)) -- total capital deployed on both sides regardless of direction. A book can look nearly flat on net (+0.08 here) while running heavy gross (1.4x, meaning $1.40 of positions per $1.00 of capital via leverage), because a big long book and big short book cancel out in the net number but both still carry real single-name risk, financing cost, margin requirements, and squeeze/blowup exposure independent of market direction. Net tells you your directional market bet; gross tells you your total risk budget and leverage. A risk manager tracking only net can miss a book that's market-neutral but dangerously overlevered and concentrated.`,
    answer: `Net = sum(weights), the book's directional market tilt. Gross = sum(abs(weights)), total capital deployed long plus short regardless of direction. This book is nearly flat on net (+0.08) but running 1.4x gross -- $1.40 of positions per $1.00 of capital via leverage -- because large long and short books cancel in the net number while both still carry real single-name and financing risk. Net measures market-direction risk; gross measures total leverage and concentration risk.`,
    python: `import pandas as pd

weights = pd.Series({"AAPL": 0.15, "MSFT": 0.10, "TSLA": -0.20, "META": -0.05, "NVDA": 0.08})

gross = weights.abs().sum()   # total capital deployed, long + short, sign-blind
net = weights.sum()           # directional market exposure, longs minus shorts

print("gross:", round(gross, 3))   # 0.58
print("net:", round(net, 3))       # 0.08

# scaling to a gross target does NOT fix net -- it scales both sides together
target_gross = 1.0
scaled = weights * (target_gross / gross)
print("scaled gross:", round(scaled.abs().sum(), 3))   # 1.0, exactly on target
print("scaled net:", round(scaled.sum(), 3))            # 0.138, still proportionally biased`,
    trap: `Reporting only net exposure to a risk committee -- a book can be perfectly market-neutral on net while running dangerous leverage and single-name concentration that only shows up in gross.`,
  },
  {
    id: "qr-portfolio-20260815-tracking-error-constraint",
    module: "portfolio",
    title: "Tracking-error-constrained optimization vs a benchmark",
    difficulty: "hard",
    question: `You're building a long-only portfolio benchmarked against the S&P 500 under a mandate that caps annualized tracking error at 4%. How does adding that constraint change the optimization compared to a plain min-variance or max-Sharpe formulation, and what happens at the constraint boundary?`,
    thinking: `A plain min-variance or max-Sharpe optimization is about absolute risk and return. A tracking-error mandate is inherently relative: it cares about the variance of (your weights minus the benchmark's weights), using the same covariance matrix but applied to active weights instead of total weights. So the natural formulation maximizes expected active return -- active weights dotted with your alpha view -- subject to active-weight variance staying under TE^2. Now reason about the boundary, because that is where intuition pays off in an interview: when the constraint binds, the solution is the benchmark weights plus an alpha-driven tilt, scaled down uniformly until active variance exactly hits the cap. Tightening TE doesn't change which names you tilt toward or away from -- your alpha view sets the direction -- it just shrinks how far you can tilt, in the simplest case with no other binding constraints. It's the same mean-variance geometry as an unconstrained frontier, just re-centered on the benchmark instead of on cash.`,
    answer: `The objective and constraint both become benchmark-relative: maximize active-weight alpha (portfolio minus benchmark weights, dotted with your return forecast) subject to the variance of that active-weight vector staying under TE^2, using the same covariance matrix restricted to active weights. At a binding constraint, the optimal portfolio is the benchmark weights plus your alpha tilt, scaled down uniformly until active variance exactly hits the cap -- tightening TE shrinks the size of every bet proportionally rather than changing which names you're tilted toward.`,
    python: `import numpy as np

# active weights: how far the portfolio sits from the benchmark, per name
w, w_bench = np.array([0.05, 0.03, 0.02]), np.array([0.04, 0.04, 0.02])
active = w - w_bench
cov = np.array([[0.04, 0.01, 0.00],
                [0.01, 0.03, 0.01],
                [0.00, 0.01, 0.02]])

# tracking error: sqrt of active-weight variance, annualized by sqrt(252)
daily_te_var = active @ cov @ active
annualized_te = np.sqrt(daily_te_var * 252)

# the mandate's cap (e.g. 4%) bounds THIS quantity, not the portfolio's
# absolute (total) volatility
print(annualized_te)`,
    trap: `Capping tracking error and assuming that alone limits total portfolio risk. TE only measures co-movement with the benchmark, so the optimizer can satisfy a tight TE cap while still concentrating enormous idiosyncratic (stock-specific) risk in low-covariance names -- a TE constraint needs to be paired with absolute position or concentration limits, not used alone.`,
    followUp: `Once TE is fixed by mandate, what single ratio captures how efficiently you're using that risk budget, and how does it relate to the Sharpe ratio you'd compute on absolute returns?`,
  },
  {
    id: "qr-portfolio-20260816-pairs-hedge-ratio-cointegration",
    module: "portfolio",
    title: "Computing a hedge ratio for a pairs trade",
    difficulty: "core",
    question: `You want to trade a mean-reverting spread between two cointegrated stocks, A and B. How do you compute the hedge ratio, and why is regressing A on B different from regressing B on A -- does it matter which one you pick?`,
    thinking: `The hedge ratio beta answers "how many units of B do I short per unit of A I'm long, so the combination A minus beta times B is stationary -- mean-reverting -- rather than trending like each leg does on its own". The natural first move is OLS: regress A's price series on B's, and beta is the slope. But OLS regression is NOT symmetric -- regressing A on B minimizes vertical (A-direction) squared errors, while regressing B on A minimizes errors along the other axis, and the two give genuinely different slopes whenever the series aren't perfectly correlated, which they never are. For hedging purposes alone it usually doesn't matter enormously which leg is the dependent variable, but it matters a lot for TESTING whether the pair is actually cointegrated: the Engle-Granger result -- does the resulting spread pass an ADF stationarity test -- can differ by regression direction, so professional practice tests both directions, or better, uses the symmetric Johansen procedure, which doesn't force an arbitrary choice of dependent variable in the first place.`,
    answer: `The hedge ratio is the OLS slope from regressing one price series on the other; the resulting spread (A minus beta times B) should be stationary if the pair is cointegrated. Regression direction matters: A-on-B and B-on-A minimize errors along different axes and give different slopes, and can even disagree on whether the resulting spread passes an Engle-Granger/ADF stationarity test. In practice, test cointegration both directions, or use the symmetric Johansen procedure, which doesn't force an arbitrary choice of dependent variable.`,
    python: `import statsmodels.api as sm
from statsmodels.tsa.stattools import coint, adfuller

# price_a, price_b: aligned daily price series for the two names
X = sm.add_constant(price_b)
model_ab = sm.OLS(price_a, X).fit()
beta_ab = model_ab.params.iloc[1]         # long A, short beta_ab units of B
spread_ab = price_a - beta_ab * price_b

# the OTHER direction gives a different slope in general
X2 = sm.add_constant(price_a)
model_ba = sm.OLS(price_b, X2).fit()
beta_ba = model_ba.params.iloc[1]
spread_ba = price_b - beta_ba * price_a

# ADF null is "has a unit root" (non-stationary); a low p-value
# REJECTS that, supporting cointegration of the candidate spread
p_ab = adfuller(spread_ab)[1]
p_ba = adfuller(spread_ba)[1]

# statsmodels also ships a direct two-step Engle-Granger test:
eg_stat, eg_pvalue, _ = coint(price_a, price_b)`,
    trap: `Computing the hedge ratio once on the full history and using it statically forever. The true hedge ratio drifts as the two companies' businesses and capital structures evolve -- a production pairs strategy re-estimates beta on a rolling window and has to handle the common case where the pair quietly stops cointegrating altogether.`,
    followUp: `The spread passes the ADF test but its mean-reversion half-life (from an AR(1) fit) is 400 days. Is this pair tradeable? (Probably not economically -- reversion that slow ties up capital far too long relative to realistic holding-period costs and regime risk; tradeable pairs typically need half-lives of days to a few weeks.)`,
  },
  {
    id: "qr-portfolio-20260817-correlation-vs-covariance-inputs",
    module: "portfolio",
    title: "Correlation vs covariance in mean-variance inputs",
    difficulty: "warmup",
    question: `A junior on your team builds a portfolio optimizer that takes a correlation matrix as its risk input instead of a covariance matrix, reasoning that correlation is "cleaner" since it's bounded between -1 and 1. What breaks?`,
    thinking: `Correlation strips out each asset's own volatility -- it only tells you how two assets move together, not how MUCH either one moves. Mean-variance optimization needs to know both: portfolio variance is w' Sigma w where Sigma is the covariance matrix, and covariance between assets i and j is correlation(i,j) times stdev(i) times stdev(j). Feed the optimizer a correlation matrix instead and it implicitly treats every asset as having equal (unit) volatility, so a low-vol utility stock and a high-vol biotech with the same pairwise correlation to the rest of the book get sized as if they carried identical risk -- the optimizer will happily lever up the biotech position because nothing in its risk input says it's riskier. The fix is trivial once you see it: covariance equals D times correlation times D, where D is a diagonal matrix of each asset's stdev -- reconstruct covariance from correlation and a separate vector of volatilities before it ever reaches the optimizer.`,
    answer: `A correlation matrix has no information about each asset's own volatility, so an optimizer fed correlation directly implicitly assumes every asset is equally risky -- it'll oversize genuinely volatile names because nothing tells it they're riskier. Reconstruct the covariance matrix as D @ correlation @ D, where D is a diagonal matrix of each asset's standard deviation, before it goes into the optimizer.`,
    python: `import numpy as np

# corr: (n, n) correlation matrix; vols: (n,) per-asset stdev
corr = np.array([[1.0, 0.3], [0.3, 1.0]])
vols = np.array([0.10, 0.35])   # utility stock vs biotech -- very different vol

# WRONG: feeding correlation straight into a mean-variance optimizer
# implicitly assumes both assets have vol = 1.0

# RIGHT: rescale by each asset's actual volatility to recover covariance
D = np.diag(vols)
cov = D @ corr @ D
# cov[1,1] = 0.35**2 = 0.1225 vs cov[0,0] = 0.10**2 = 0.01 --
# the biotech now correctly looks ~12x riskier on its own, not equal`,
    trap: `Assuming this only matters for the optimizer's output weights. It also silently breaks any risk metric computed off the wrong matrix -- portfolio vol, VaR, risk contributions -- since they all flow from the same Sigma.`,
  },
  {
    id: "qr-portfolio-20260818-marginal-risk-contribution",
    module: "portfolio",
    title: "Marginal contribution to risk: which position is actually driving your vol?",
    difficulty: "core",
    question: `Your long-short book has 40 positions and an annualized portfolio vol of 18%. One position is only 3% of gross exposure but you suspect it's contributing far more than 3% of the risk. How do you actually compute each position's contribution to total portfolio volatility, and why doesn't weight alone tell you this?`,
    thinking: `Weight tells you exposure, not risk contribution, because risk contribution depends on how a position's returns move WITH the rest of the book, not just its size. A small, high-volatility position that's highly correlated with your other big positions can dominate total portfolio vol despite a tiny weight, while a similarly-sized position that's uncorrelated or hedges the book barely moves total vol at all. The clean decomposition: portfolio variance is w' Sigma w, and each position's MARGINAL contribution to portfolio vol is the i-th entry of (Sigma w) divided by total portfolio vol -- the sensitivity of portfolio vol to a small increase in that position's weight. Multiplying that marginal contribution by the position's own weight gives its contribution to TOTAL portfolio vol in the same units, and by construction these contributions sum exactly to total portfolio vol, so you get a full, additive risk breakdown across all 40 names rather than an ad hoc one-off calculation for the suspicious position.`,
    answer: `Weight only captures exposure, not how a position co-moves with the rest of the book -- risk contribution for position i is (Sigma w)_i * w_i / sigma_p, where Sigma is the covariance matrix, w the weight vector, and sigma_p total portfolio vol. This decomposition is exact: contributions sum to sigma_p across all positions, so a small-weight but highly-correlated position can show up with an outsized share of total risk even though its weight alone looks negligible.`,
    python: `import numpy as np
import pandas as pd

tickers = [f"T{i}" for i in range(5)]
weights = pd.Series([0.30, 0.25, 0.20, 0.03, 0.22], index=tickers)  # T3 is the small one

rng = np.random.default_rng(1)
returns = pd.DataFrame(rng.normal(0, 0.01, size=(500, 5)), columns=tickers)
# make T3 highly correlated with T0 (the biggest position) despite its tiny weight
returns["T3"] = 0.9 * returns["T0"] + 0.1 * returns["T3"]

cov = returns.cov() * 252   # annualize
w = weights.values
port_var = w @ cov.values @ w
port_vol = np.sqrt(port_var)

# marginal contribution: sensitivity of portfolio vol to each weight
marginal = (cov.values @ w) / port_vol
# total contribution: marginal * weight, sums exactly to port_vol
contribution_pct = (marginal * w) / port_vol

print(pd.Series(contribution_pct, index=tickers).round(3))
# T3 at 3% weight can easily show 8-10%+ of risk here due to the correlation`,
    trap: `Approximating risk contribution with weight times position volatility alone (ignoring correlation entirely). That number doesn't sum to total portfolio vol and can badly understate a correlated small position's true risk share -- the covariance term, not just the diagonal variance, is what makes the decomposition exact.`,
    followUp: `If you wanted to cut T3's risk contribution without just cutting its weight to zero, what's another lever? (Reduce its correlation-driving exposure directly -- e.g. hedge out the shared factor it has with T0, or size it against a risk budget rather than a notional target, so the position stays but its marginal risk contribution shrinks.)`,
  },
  {
    id: "qr-portfolio-20260819-eigenvalue-clipping",
    module: "portfolio",
    title: "Denoising a covariance matrix with Marchenko-Pastur eigenvalue clipping",
    difficulty: "hard",
    question: `You estimate a 500-asset sample covariance matrix from 750 days of returns for a mean-variance optimizer. Ledoit-Wolf shrinkage helps, but you want to understand mechanically WHY the sample covariance's eigenvalues are unreliable in the first place. Walk through the argument and an alternative fix.`,
    thinking: `With N=500 assets and T=750 observations, the ratio q = N/T is not tiny (about 0.67) -- and random matrix theory says that even if the TRUE covariance matrix were a plain scaled identity (all assets genuinely uncorrelated, equal variance), the SAMPLE covariance's eigenvalues would still spread out over a wide range purely from estimation noise, described by the Marchenko-Pastur distribution -- a known theoretical band that depends only on q and the true variance. Sample eigenvalues falling inside that band are statistically indistinguishable from pure noise; eigenvalues clearly outside it likely reflect genuine common factors (market-wide co-movement, sector clusters). The largest eigenvalues (dominated by real signal) are estimated relatively well; it's the BULK of smaller eigenvalues, individually mostly noise, that an optimizer mistakes for exploitable near-riskless combinations -- the familiar error-maximizer mechanism, now localized to which eigenvalues are the culprit. Fix: eigen-decompose the sample covariance, identify eigenvalues inside the Marchenko-Pastur band, and replace them with their average (preserving total variance) before reconstructing -- more surgical than Ledoit-Wolf's uniform shrinkage, since it treats the few genuinely informative eigenvalues differently from the many noise ones instead of shrinking everything toward the identity by the same amount.`,
    answer: `With N assets and T observations where N/T isn't small, Marchenko-Pastur random matrix theory predicts that even a purely noise covariance matrix produces sample eigenvalues spread across a known theoretical band -- so most of the SMALL eigenvalues of a 500x500 sample covariance are indistinguishable from pure estimation noise, not real risk structure, while only the few largest (market/sector factors) carry real signal. The optimizer treats those noisy small eigenvalues as real, exploitable low-risk directions. Fix: eigen-decompose, replace eigenvalues falling inside the Marchenko-Pastur band with their average, then reconstruct -- more surgical than Ledoit-Wolf's uniform shrinkage since it targets specifically the noisy directions.`,
    python: `import numpy as np

def marchenko_pastur_bounds(n_assets: int, n_obs: int, sigma2: float = 1.0):
    q = n_assets / n_obs
    lam_min = sigma2 * (1 - np.sqrt(q)) ** 2
    lam_max = sigma2 * (1 + np.sqrt(q)) ** 2
    return lam_min, lam_max

def denoise_covariance(cov: np.ndarray, n_obs: int) -> np.ndarray:
    n = cov.shape[0]
    # work in correlation space so the MP bound's sigma2=1 assumption applies
    std = np.sqrt(np.diag(cov))
    corr = cov / np.outer(std, std)

    eigvals, eigvecs = np.linalg.eigh(corr)
    lam_min, lam_max = marchenko_pastur_bounds(n, n_obs)

    # eigenvalues inside the noise band get replaced by their common average,
    # preserving total variance while removing their individually-noisy structure
    noise_mask = (eigvals >= lam_min) & (eigvals <= lam_max)
    if noise_mask.any():
        eigvals = eigvals.copy()
        eigvals[noise_mask] = eigvals[noise_mask].mean()

    corr_clean = eigvecs @ np.diag(eigvals) @ eigvecs.T
    return corr_clean * np.outer(std, std)     # back to covariance units

# usage: cov_clean = denoise_covariance(sample_cov, n_obs=750)`,
    trap: `Clipping eigenvalues to zero instead of to the band's average. Zeroing makes the reconstructed matrix singular or near-singular again -- exactly the invertibility problem denoising was supposed to fix -- while replacing noise eigenvalues with their average preserves the matrix's total variance (trace) and keeps it well-conditioned for the optimizer.`,
    followUp: `How does this interact with Ledoit-Wolf shrinkage -- are they competing techniques or can you use both? (Complementary in principle -- shrinkage pulls the whole matrix toward a structured target uniformly, denoising targets specifically the identified noise eigenvalues -- but stacking both is uncommon and mostly redundant in practice; pick one as your primary robustness layer and validate empirically on out-of-sample portfolio risk before adding the second.)`,
  },
  {
    id: "qr-portfolio-20260820-cvar-optimization",
    module: "portfolio",
    title: "CVaR optimization instead of mean-variance",
    difficulty: "hard",
    question: `Your desk runs a strategy with visibly negatively-skewed, fat-tailed returns (short-vol flavored), and mean-variance optimization -- which only cares about variance -- sizes it as if a 3% daily swing up and a 3% daily swing down were equally bad. A colleague proposes optimizing directly on CVaR (expected shortfall) instead of variance. What does that change about the optimization, and what makes it tractable despite CVaR looking like a much harder object to optimize than a quadratic variance term?`,
    thinking: `First articulate what mean-variance actually optimizes: a quadratic penalty on dispersion, symmetric by construction, so it is blind to skew exactly like the earlier Sharpe-vs-skew card described -- a position that boosts variance via big up-moves is penalized identically to one that boosts it via big down-moves, which is precisely wrong for a negatively-skewed book where the deep left tail is the thing you actually want to control. CVaR optimization instead directly penalizes the average of the worst alpha percent of outcomes -- asymmetric in exactly the way you want, since a symmetric-return asset's CVaR is no worse than its dispersion already implied, while a negatively-skewed asset's CVaR is much worse than its variance alone would suggest. The surprising tractability point: naively, CVaR looks like a hard, non-smooth order-statistic operation over a scenario set -- but Rockafellar and Uryasev showed CVaR minimization reformulates as a LINEAR PROGRAM by introducing one auxiliary threshold variable per scenario, so despite sounding exotic, the actual optimization is solved with the same off-the-shelf convex solvers as a quadratic program, once you have historical or simulated return scenarios to optimize over rather than a closed-form covariance matrix.`,
    answer: `Mean-variance penalizes dispersion symmetrically, so it under-penalizes negatively-skewed strategies relative to their true tail risk -- an up day and an equally-sized down day contribute identically to variance. CVaR optimization instead minimizes the average loss in the worst alpha percent of scenarios, asymmetric by construction and specifically targeting the deep left tail a short-vol book actually has. The surprising part: despite looking like a hard order-statistic optimization, Rockafellar-Uryasev showed CVaR minimization reduces to a LINEAR PROGRAM with one auxiliary variable per scenario -- solved with standard LP solvers over a historical or simulated scenario set, requiring no covariance matrix at all, which also sidesteps the covariance-estimation fragility that plagues mean-variance.`,
    python: `import numpy as np
import cvxpy as cp

# scenarios: T x N matrix of simulated/historical returns per asset
# (CVaR optimization works directly on scenarios, no covariance matrix needed)
T, N = 1000, 5
rng = np.random.default_rng(0)
scenarios = rng.standard_normal((T, N)) * 0.02
scenarios[:, 0] -= (rng.standard_normal(T) < -2.5) * 0.15   # asset 0: fat left tail

alpha = 0.05                      # worst 5% of scenarios define the tail
w = cp.Variable(N)
z = cp.Variable()                 # Rockafellar-Uryasev auxiliary variable (VaR proxy)
u = cp.Variable(T, nonneg=True)   # per-scenario shortfall beyond z

port_loss = -scenarios @ w         # losses (negative of returns) per scenario
constraints = [u >= port_loss - z, cp.sum(w) == 1, w >= 0]

# CVaR = z + (1/(alpha*T)) * sum(u) -- this IS the LP-equivalent objective
cvar = z + cp.sum(u) / (alpha * T)
prob = cp.Problem(cp.Minimize(cvar), constraints)
prob.solve()

print(w.value.round(3))    # underweights the fat-tailed asset far more than
                            # a variance-only optimizer would, at equal mean`,
    trap: `Building the scenario set from a short or non-representative history and treating the resulting CVaR-optimal weights as robust. CVaR optimization needs the tail scenarios to actually be IN your scenario set to protect against them -- if your historical window never contained the strategy's real crash mode, CVaR optimization on that data gives the same false confidence mean-variance would, just dressed in a fancier objective function.`,
    followUp: `Your CVaR-optimized portfolio and your variance-optimized portfolio have nearly identical weights. What does that tell you about the return scenarios you fed in, and what would you check before trusting either result? (It suggests the scenario set doesn't actually contain meaningfully skewed or fat-tailed outcomes for these assets -- check the scenario set's own skewness and kurtosis per asset; if it's close to Gaussian, CVaR and variance optimization are mathematically close to equivalent and you haven't actually tested the tail-robustness claim at all.)`,
  },
  {
    id: "qr-portfolio-20260821-max-diversification",
    module: "portfolio",
    title: "Maximum diversification portfolio vs risk parity",
    difficulty: "warmup",
    question: `You've built risk parity weights (equal risk contribution) for a multi-asset book. A colleague suggests trying the maximum diversification portfolio instead, saying it optimizes a genuinely different objective. What is the maximum diversification portfolio actually maximizing, and how is that different from what risk parity targets?`,
    thinking: `Define the diversification ratio first, since that's the actual objective: the weighted average of each asset's standalone volatility, divided by the portfolio's actual volatility once diversification benefits are netted out. If assets were perfectly correlated, diversification buys nothing and this ratio is 1; the more genuinely uncorrelated the book, the more the denominator shrinks relative to the numerator, and the ratio rises. The maximum diversification portfolio picks weights that maximize exactly this ratio -- it explicitly rewards low pairwise correlation, not just balanced risk contributions. Risk parity, by contrast, targets equal risk contribution from each asset regardless of how correlated they are with each other; two highly-correlated assets can both sit at their target risk-parity weight even though holding both barely diversifies you at all, because risk parity's equal-contribution constraint says nothing directly about the correlation structure being exploited. The two objectives coincide only when all pairwise correlations are equal; otherwise maximum diversification will underweight two assets that move together even if their individual volatilities suggest they deserve big weights, a distinction risk parity does not make.`,
    answer: `The diversification ratio is the volatility-weighted average of assets' standalone volatilities divided by the portfolio's actual netted volatility, and the maximum diversification portfolio picks weights to maximize that ratio directly -- explicitly rewarding low correlation between holdings. Risk parity instead targets equal risk CONTRIBUTION from each asset, which balances how much each position drives portfolio variance but says nothing directly about how correlated the assets are with each other. The two coincide only when all pairwise correlations are equal; otherwise maximum diversification will underweight two assets that move together even at equal standalone risk, because holding both isn't buying much real diversification benefit.`,
    python: `import numpy as np
from scipy.optimize import minimize

vol = np.array([0.15, 0.15, 0.30])                 # asset 3 much more volatile
corr = np.array([[1.0, 0.9, 0.1],                  # assets 1 and 2 highly correlated
                  [0.9, 1.0, 0.1],
                  [0.1, 0.1, 1.0]])
cov = np.outer(vol, vol) * corr

def port_vol(w):
    return np.sqrt(w @ cov @ w)

def diversification_ratio(w):
    return (w @ vol) / port_vol(w)   # standalone vols, weighted, over actual vol

cons = [{"type": "eq", "fun": lambda w: w.sum() - 1.0}]
bounds = [(0, 1)] * 3
w0 = np.array([1 / 3, 1 / 3, 1 / 3])

res = minimize(lambda w: -diversification_ratio(w), w0, bounds=bounds, constraints=cons)
w_maxdiv = res.x
print(w_maxdiv.round(3))
# expect it to lean AWAY from the two highly-correlated assets 1 and 2
# relative to a naive risk-parity weighting on their standalone vols alone`,
    trap: `Assuming maximum diversification is strictly better than risk parity because it directly targets diversification. Maximum diversification is far more sensitive to the estimated correlation matrix, exactly the noisy, hard-to-estimate quantity the portfolio-construction module keeps warning about -- an optimizer chasing low correlation is chasing an even noisier signal than one chasing low variance, so it typically needs shrinkage or a factor-model covariance even more urgently than risk parity does.`,
    followUp: `If two assets are perfectly correlated at 1.0, what happens to their combined weight in the max-diversification solution versus the equal-risk-contribution solution? (Maximum diversification pushes toward treating them as one redundant asset and puts nearly all the combined weight on whichever has lower standalone volatility, since holding both buys zero extra diversification; equal-risk-contribution still tries to give each its own target risk contribution and can end up holding both at meaningful weight, since it never directly penalizes their being redundant with each other.)`,
  },
  {
    id: "qr-portfolio-20260822-turnover-penalty",
    module: "portfolio",
    title: "Turnover penalty: trading off alpha capture against transaction costs in the optimizer",
    difficulty: "core",
    question: `Your mean-variance optimizer re-solves every day and, given noisy alpha estimates, wants to make large trades to chase small forecast changes -- realized transaction costs eat most of the paper alpha. How do you fix this inside the optimization itself, rather than by hand-tuning trade thresholds after the fact?`,
    thinking: `The un-penalized objective -- maximize expected return minus a risk-aversion term times variance -- treats reaching the theoretically optimal weight as free, but every unit of turnover has a real, quantifiable cost: spread, market impact, commissions. The mismatch is that the objective function is missing a term the real P&L actually pays. Fix it by adding that term back in: subtract a transaction-cost estimate, a cost rate times some norm of the trade vector, new weight minus current weight, directly from the objective, so the optimizer only trades when the expected alpha improvement exceeds the modeled cost of getting there. This naturally produces a no-trade region around the current portfolio for weak or noisy signals, with no separate hand-coded threshold needed, because the penalty term itself makes small trades unprofitable inside the same optimization. The harder part in practice is estimating that cost function honestly -- market impact is nonlinear and size-dependent, not the flat linear rate a first pass usually assumes -- and underestimating it hands back exactly the churn problem the penalty was meant to fix.`,
    answer: `Add a transaction-cost term directly to the objective: subtract a cost rate times the norm of the trade vector, new weight minus current weight, from expected return minus the risk penalty, so the optimizer only trades when expected alpha gain exceeds the cost of getting there. This creates an endogenous no-trade region around the current portfolio for weak or noisy signals, with no separate hand-tuned threshold needed. The catch: it only works if the cost function is realistic -- a flat linear cost estimate that's too low reproduces the same churn.`,
    python: `import numpy as np
from scipy.optimize import minimize

n = 5
alpha = np.array([0.02, -0.01, 0.03, 0.00, -0.02])   # noisy forecast returns
current_w = np.array([0.2, 0.2, 0.2, 0.2, 0.2])
cov = np.eye(n) * 0.04   # simplified diagonal risk for illustration
risk_aversion = 5.0
cost_rate = 0.003        # cost per unit of |trade|, e.g. spread + impact estimate

def objective(w, penalize_turnover: bool) -> float:
    ret = alpha @ w
    risk = risk_aversion * (w @ cov @ w)
    obj = ret - risk
    if penalize_turnover:
        turnover = np.abs(w - current_w).sum()   # L1 norm of the trade vector
        obj -= cost_rate * turnover
    return -obj   # minimize the negative

cons = {"type": "eq", "fun": lambda w: w.sum() - 1.0}
bounds = [(0.0, 1.0)] * n

no_penalty = minimize(objective, current_w, args=(False,), bounds=bounds, constraints=cons)
with_penalty = minimize(objective, current_w, args=(True,), bounds=bounds, constraints=cons)

print("turnover without penalty:", round(np.abs(no_penalty.x - current_w).sum(), 3))
print("turnover with penalty:   ", round(np.abs(with_penalty.x - current_w).sum(), 3))
# the penalized solve trades less, especially where alpha is small relative
# to the modeled cost of getting there`,
    trap: `Modeling transaction cost as a flat linear rate per unit traded when real market impact is concave and size-dependent, larger trades cost disproportionately more per share. A linear-cost optimizer still happily executes one giant trade instead of spreading it out, because linear cost carries no extra penalty for concentrating size the way real impact does.`,
  },
  {
    id: "qr-portfolio-20260823-risk-budgeting-across-strategies",
    module: "portfolio",
    title: "Risk budgeting across strategies: capital allocation by risk contribution, not dollar notional",
    difficulty: "core",
    question: `You run three sub-strategies with annualized volatilities of 5%, 12%, and 20%, and allocate them equal dollar notional (one-third each). Is each sub-strategy contributing roughly a third of the total portfolio's risk? If not, how would you size them so each one does?`,
    thinking: `Equal dollar notional is not equal risk the moment the sleeves have different volatilities -- the 20%-vol sleeve swings four times as much per dollar as the 5%-vol one, so at equal notional it dominates the realized variance of the combined book even before accounting for any correlation between sleeves. This is exactly the risk-parity idea applied one level up: instead of position weights within a single portfolio, the "assets" being risk-balanced are entire strategies, and the same marginal-contribution-to-risk math applies, weight times the covariance of that sleeve's returns with the total portfolio's returns, summed to reconstruct total variance. A clean first-pass approximation when sleeve correlations are modest and roughly similar to each other is inverse-vol weighting, size each sleeve inversely proportional to its own volatility, which by itself doesn't perfectly equalize risk contribution once correlations differ meaningfully across pairs, but gets close and is a reasonable starting point before iterating to exact equal-risk-contribution weights numerically.`,
    answer: `No -- equal notional gives risk contributions roughly proportional to each sleeve's own volatility (times its correlation with the total book), so the 20%-vol sleeve dominates realized risk even though all three got equal dollars. Fix with the same risk-parity math used within a single portfolio, but applied to strategy sleeves as the units: size initially by inverse volatility (a 20%-vol sleeve gets a quarter the notional of a 5%-vol sleeve) as a first approximation, then iterate to exact equal marginal risk contribution once sleeve correlations are known and matter.`,
    python: `import numpy as np

vols = np.array([0.05, 0.12, 0.20])          # annualized vol per sleeve
corr = np.array([[1.0, 0.1, 0.0],             # modest, uneven correlation across sleeves
                  [0.1, 1.0, 0.2],
                  [0.0, 0.2, 1.0]])
cov = np.outer(vols, vols) * corr

def risk_contributions(w: np.ndarray, cov: np.ndarray) -> np.ndarray:
    port_var = w @ cov @ w
    marginal = cov @ w                        # d(portfolio variance)/d(w_i), up to a factor of 2
    return w * marginal / port_var            # each sleeve's share of total variance

equal_notional = np.array([1 / 3, 1 / 3, 1 / 3])
print("equal-notional risk shares:", np.round(risk_contributions(equal_notional, cov), 3))
# the 20%-vol sleeve claims far more than a third of total risk

# first-pass fix: inverse-vol weighting, renormalized to sum to 1
inv_vol = (1 / vols) / (1 / vols).sum()
print("inverse-vol weights:       ", np.round(inv_vol, 3))
print("inverse-vol risk shares:   ", np.round(risk_contributions(inv_vol, cov), 3))
# much closer to equal, though not exact once correlations differ across pairs`,
    trap: `Assuming inverse-vol weighting is the finished answer rather than a first approximation. It only equalizes risk contribution exactly when every pairwise correlation between sleeves is identical; with realistic, uneven cross-strategy correlations (say two momentum-flavored sleeves correlated with each other but not with a mean-reversion sleeve), inverse-vol still leaves the more-correlated pair contributing a disproportionate share, and closing that gap needs an iterative equal-risk-contribution solve, not a one-shot formula.`,
  },
  {
    id: "qr-portfolio-20260824-epps-effect",
    module: "portfolio",
    title: "The Epps effect: why intraday correlation looks lower than daily",
    difficulty: "core",
    question: `You estimate the correlation between two similar large-cap tech stocks using 1-minute bars and get 0.35, but using daily bars over the identical period you get 0.75. Which number should you trust, and what's actually causing such a large gap?`,
    thinking: `Resist assuming one measurement is simply wrong -- this gap is a known, named phenomenon, the Epps effect: measured correlation between genuinely co-moving assets systematically shrinks as the sampling interval shrinks, for two compounding reasons. First, asynchronous trading: the two stocks don't print at exactly the same instant, so a 1-minute bar built from "whatever trade last printed at this clock tick" for each name embeds a small lead-lag mismatch -- one bar reflects information a few seconds staler than the other -- and that noise averages out over a full day but dominates over a single minute. Second, microstructure noise like bid-ask bounce is a much larger fraction of a 1-minute return's total variance than of a daily return's, and that noise is uncorrelated across the two names by construction, mechanically diluting any measured correlation between them. Neither effect implies the stocks are "less related" intraday -- it's an artifact of measuring co-movement on a clock too fine for how the two series actually get sampled and printed.`,
    answer: `This is the Epps effect, not a data error: measured correlation between two assets mechanically shrinks as the sampling interval shrinks, even between assets with genuinely stable co-movement. It's driven by asynchronous trading (bars built from whichever trade happened to print at each clock tick embed a lead-lag mismatch that averages away over a full day but dominates over a minute) and by microstructure noise like bid-ask bounce, which is a far larger share of a 1-minute return's variance than a daily return's, and is uncorrelated across names, diluting the measured correlation. The daily figure is closer to the true underlying co-movement; a real high-frequency number needs an asynchronous-aware estimator like Hayashi-Yoshida rather than naive same-clock returns.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 20_000

# a single shared factor drives both names -- TRUE underlying correlation
# is high and constant at every frequency, by construction of this simulation
factor = rng.normal(0, 1, n)
a = 0.9 * factor + rng.normal(0, 0.3, n)   # idiosyncratic noise added per name
b = 0.9 * factor + rng.normal(0, 0.3, n)

# stagger b's clock by a couple ticks to mimic asynchronous printing
b_async = np.roll(b, 2)

fine = pd.DataFrame({"a": a, "b": b_async})
coarse = fine.rolling(50).sum().dropna()   # coarser "bars" average the lag away

print(fine["a"].corr(fine["b"]))     # noticeably below the true 0.9-ish co-movement
print(coarse["a"].corr(coarse["b"])) # closer to the true correlation once staleness averages out`,
    trap: `Concluding from the low 1-minute correlation that the two names have "decoupled intraday" and building a hedge or a stat-arb entry rule on that number, when the gap is a mechanical artifact of sampling frequency and microstructure noise rather than a real change in how the two stocks move together.`,
    followUp: `You need a genuinely reliable high-frequency correlation estimate for a pairs strategy that trades intraday. What does the Hayashi-Yoshida estimator do differently from computing correlation on same-clock-time bars, and why does it avoid needing to choose a bar size at all?`,
  },
  {
    id: "qr-portfolio-20260825-multi-horizon-signal-blend",
    module: "portfolio",
    title: "Blending a fast mean-reversion signal with a slow momentum signal",
    difficulty: "core",
    question: `You have two working signals for the same universe: a 2-day mean-reversion signal that decays fast and a 6-month momentum signal that decays slowly. Naively averaging their z-scores into one combined alpha and feeding that straight into the optimizer produces way more turnover than either signal alone would need. Why does combining them this way blow up turnover, and how do you fix the construction?`,
    thinking: `Think about what each signal's own natural trading frequency is before combining anything. The 2-day signal's z-score genuinely changes a lot day to day -- that's not noise, it's the signal doing its job, and trading it fully every day is appropriate FOR IT ALONE, at whatever small size matches its own edge. The 6-month signal barely moves day to day and should barely trade day to day. Averaging the two z-scores into one number and feeding that single blended alpha through one turnover-unaware optimizer forces the SLOW signal's positions to get re-touched every time the FAST signal's z-score jiggles, because the optimizer sees one number and can't tell which part of it is supposed to be sticky and which part is supposed to move. The fix is to separate concerns instead of pre-blending: either size and trade each signal's sleeve through its own turnover-aware process before combining POSITIONS rather than raw z-scores, or keep one optimizer but give it a turnover penalty and let it discover on its own how much to let the fast component move the position versus how much to damp it -- combining at the position or the risk-allocation level, not at the raw-alpha level, is what actually preserves each signal's own trading cadence.`,
    answer: `Averaging the two signals' z-scores into one blended alpha erases the fact that they have different natural rebalancing cadences -- the fast signal's healthy day-to-day movement forces the optimizer to re-touch positions that the slow signal alone would have left untouched, because a single combined number can't tell the optimizer which part of the move is meant to be sticky. Fix by combining at the position level instead of the alpha level: size and trade each sleeve through its own cadence-appropriate process and sum the resulting target positions, or add an explicit turnover penalty to a single optimizer so it learns to damp the fast component rather than chasing every jiggle at full size.`,
    python: `import pandas as pd

fast_z = pd.Series([0.5, -0.3, 0.8, -0.6, 0.2])   # 2-day signal: noisy day to day, by design
slow_z = pd.Series([1.1, 1.15, 1.05, 1.2, 1.18])   # 6-month signal: barely moves, by design

# WRONG: naive average feeds one blended number through the optimizer,
# so every fast-signal jiggle drags the slow signal's position along with it
blended_wrong = (fast_z + slow_z) / 2
turnover_wrong = blended_wrong.diff().abs().sum()

# RIGHT: size each sleeve to ITS OWN target weight independently, matching
# each signal's own natural cadence, then sum POSITIONS not raw z-scores
fast_weight = 0.3 * fast_z    # small size, tolerate its natural churn
slow_weight = 0.7 * slow_z    # most of the risk budget, trades rarely
combined_position = fast_weight + slow_weight
turnover_right = combined_position.diff().abs().sum()

print("naive blend turnover:   ", round(turnover_wrong, 3))
print("position-level turnover:", round(turnover_right, 3))
# the fast sleeve still contributes its own churn, but the slow sleeve's
# large, stable weight no longer gets re-traded on every fast-signal wiggle`,
    trap: `Trying to fix the turnover problem by smoothing the combined blended alpha with a moving average after the fact. That damps the fast signal's genuine, valuable day-to-day information along with the unwanted churn -- you've fixed turnover by quietly deleting the fast signal's edge, not by respecting its cadence.`,
    followUp: `The slow signal's weight in the blend, 0.7, was picked by hand. How would you set the two sleeve weights systematically instead -- what does an IC-weighted or risk-parity-style combination of the two sleeves' positions look like here?`,
  },
  {
    id: "qr-portfolio-20260826-rebalance-frequency-tradeoff",
    module: "portfolio",
    title: "Choosing rebalance frequency: alpha decay vs transaction costs",
    difficulty: "core",
    question: `Your signal's information coefficient decays with roughly a 10-day half-life -- it's still somewhat predictive a week out but mostly stale after three weeks. Someone suggests rebalancing daily to capture the freshest signal at all times. What's the actual trade-off in choosing a rebalance frequency here, and would you actually rebalance daily?`,
    thinking: `Frame this as two things scaling with frequency in OPPOSITE directions: rebalancing more often keeps the portfolio closer to the freshest, least-decayed signal, but every rebalance that moves weights pays transaction costs, and more frequent rebalancing multiplies the NUMBER of costly trades, not just their size. With a 10-day half-life, daily rebalancing does capture freshness you'd lose by waiting -- but a lot of the day-to-day weight change at that frequency is re-trading around small, noisy wiggles in a signal whose true value barely moved, meaning you pay full transaction costs to chase noise, not alpha. The right approach is to model this trade-off explicitly (a turnover penalty or no-trade band in the optimizer) rather than picking a fixed calendar frequency by intuition, and confirm it empirically: compute realized NET-OF-COST Sharpe at a few candidate frequencies and let the data pick, since the answer depends on the actual cost-to-decay ratio for this universe.`,
    answer: `The trade-off is alpha capture versus transaction costs pulling in opposite directions as frequency increases: rebalancing more often keeps the portfolio closer to the freshest signal, but multiplies the count of costly trades, many of which just chase day-to-day noise in a signal that hasn't meaningfully changed. With a 10-day half-life, daily rebalancing isn't automatically right -- it depends on the actual cost-per-trade versus how much alpha decays per day. The better approach is explicit: use a turnover penalty or no-trade band so you only rebalance when the target weight move is worth its cost, and empirically compare net-of-cost Sharpe across a few candidate frequencies rather than assuming daily is best just because the signal updates daily.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_days = 500
halflife = 10   # signal has ~10-day half-life via AR(1)-style persistence
true_signal = np.zeros(n_days)
for t in range(1, n_days):
    true_signal[t] = np.exp(-1 / halflife) * true_signal[t - 1] + rng.normal(0, 1)

target_weight = pd.Series(true_signal / np.abs(true_signal).max())
cost_per_unit_turnover = 0.001   # 10 bps round-trip proxy

def net_sharpe_at_frequency(freq_days: int) -> float:
    # only update the traded weight every freq_days; hold it flat between
    rebalance_mask = np.arange(n_days) % freq_days == 0
    held_weight = target_weight.where(rebalance_mask).ffill().fillna(0)
    turnover = held_weight.diff().abs().fillna(0)
    fwd_ret = pd.Series(rng.normal(0, 0.01, n_days))
    pnl = held_weight.shift(1) * fwd_ret - turnover * cost_per_unit_turnover
    return pnl.mean() / pnl.std() * np.sqrt(252)

for f in [1, 3, 5, 10]:
    print(f"rebalance every {f}d -> net Sharpe {net_sharpe_at_frequency(f):.2f}")`,
    trap: `Comparing rebalance frequencies on GROSS returns instead of net-of-cost returns -- gross P&L always looks best at the highest frequency, since more frequent trading strictly captures more of the signal before it decays; the entire trade-off only shows up once realistic transaction costs are subtracted.`,
    followUp: `Your no-trade band successfully cuts turnover by 60% with only a small drop in gross Sharpe. But now your realized portfolio weights depend on the PATH of past signal values, not just today's target -- how does that complicate backtesting and live monitoring?`,
  },
  {
    id: "qr-portfolio-20260827-condition-number-diagnostic",
    module: "portfolio",
    title: "Checking a covariance matrix's condition number before it hits the optimizer",
    difficulty: "core",
    question: `Before feeding a 300-asset sample covariance matrix into a mean-variance optimizer, a colleague suggests checking its condition number first. What does the condition number tell you here, and what's a reasonable threshold for deciding the matrix needs shrinkage or denoising before you trust the optimizer's output?`,
    thinking: `The condition number is the ratio of the largest to smallest eigenvalue -- think about what a very large ratio implies for the optimization that follows. Mean-variance optimization inverts the covariance matrix (or solves an equivalent linear system), and matrix inversion amplifies whatever error sits in the small-eigenvalue directions by a factor related to the condition number -- a condition number of a million means a tiny amount of estimation noise in the least-informative direction gets blown up roughly a million-fold in the inverse, which is exactly where the optimizer places absurd, unstable long-short bets that are really just chasing sampling noise rather than real risk structure. A well-conditioned matrix built from ample independent data might sit in the tens to low hundreds; anything in the thousands or beyond, especially with more assets than time-series observations (guaranteeing singularity, an effectively infinite condition number), is a clear signal the raw sample covariance isn't safe to invert directly. There's no universal numeric cutoff -- what matters is checking it at all, and treating a high condition number as the trigger for shrinkage or eigenvalue clipping rather than skipping straight to optimization and discovering the instability only in absurd output weights.`,
    answer: `The condition number is the ratio of the largest to smallest eigenvalue, and a very large value means the covariance matrix is nearly singular in some direction -- inverting it for mean-variance optimization then amplifies estimation noise in that direction by roughly the condition number itself, producing wild, unstable weights that are really just noise-chasing. There's no fixed universal cutoff, but a condition number in the thousands, or an asset count approaching the observation count (guaranteeing singularity), is the signal to apply shrinkage or eigenvalue-clipping denoising before optimizing rather than inverting the raw sample matrix directly.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_assets, n_obs = 300, 260   # more assets than a year of daily observations

returns = rng.normal(size=(n_obs, n_assets)) * 0.01
sample_cov = np.cov(returns, rowvar=False)

eigenvalues = np.linalg.eigvalsh(sample_cov)   # ascending order for a symmetric matrix
condition_number = eigenvalues[-1] / eigenvalues[0]
print("condition number:", condition_number)
print("smallest eigenvalue:", eigenvalues[0])  # near zero -- n_obs < n_assets

# with more assets than observations the matrix is exactly singular in
# theory and numerically near-singular in practice -- np.cov still
# "succeeds" and returns a matrix, it just can't safely be inverted
try:
    np.linalg.inv(sample_cov)
except np.linalg.LinAlgError as e:
    print("inversion failed:", e)

# shrinkage pulls the smallest eigenvalues up toward the average,
# directly lowering the condition number before the optimizer sees it
shrinkage = 0.3
target = np.eye(n_assets) * sample_cov.trace() / n_assets
shrunk_cov = (1 - shrinkage) * sample_cov + shrinkage * target
shrunk_eigs = np.linalg.eigvalsh(shrunk_cov)
print("condition number after shrinkage:", shrunk_eigs[-1] / shrunk_eigs[0])`,
    trap: `Checking the condition number once at model-build time and never again. The condition number isn't a property of your code, it's a property of today's data -- it changes every time the estimation window rolls forward, and a regime shift that temporarily correlates a cluster of assets can spike it well above where it sat during backtesting, right when the optimizer is most likely to produce dangerous output.`,
  },
  {
    id: "qr-portfolio-20260828-leverage-gross-exposure-cap",
    module: "portfolio",
    title: "Bringing an optimizer back under a gross exposure cap: constrain, or just scale down?",
    difficulty: "warmup",
    question: `Your long-short book is capped at 200% gross exposure (longs plus the absolute value of shorts, at most 2x NAV) by fund policy. Your unconstrained mean-variance optimizer wants 340% gross to hit its target risk level. What's the correct way to bring it back under the cap, and why isn't uniformly scaling every position down by the same factor quite the same as re-optimizing?`,
    thinking: `The correct fix is adding gross exposure as an explicit constraint inside the optimization (sum of absolute weights <= 2.0), not solving unconstrained and rescaling afterward. Uniformly scaling every position by 200/340 is actually mathematically clean in one specific sense -- portfolio variance scales with the square of a uniform multiplier, so a uniform scale-down reduces expected return and risk by exactly the same ratio and preserves the unconstrained solution's Sharpe ratio exactly. But it is NOT what a properly re-run constrained optimizer would produce: a constrained solve reallocates capital away from your weakest-conviction names and toward whichever positions carry the most information ratio per unit of gross exposure, which generally achieves a BETTER risk-adjusted return at the same 200% gross than the naive uniform scale-down. So uniform scaling is a cheap, safe approximation that preserves the Sharpe ratio; re-optimizing captures the "which positions actually deserve to survive the cut" decision that a real mean-variance investor cares about.`,
    answer: `Add gross exposure as an explicit constraint in the optimizer (sum of absolute weights <= 2.0) rather than solving unconstrained and rescaling afterward. Uniformly scaling down to fit the cap does preserve the unconstrained solution's Sharpe ratio exactly, since portfolio variance scales with the square of a scalar multiplier -- but it isn't what a properly re-optimized 200%-gross portfolio looks like, because a constrained solve reallocates capital away from weakest-conviction names toward the highest information-ratio-per-unit-of-gross positions, which generally beats the naive scale-down at the same exposure level.`,
    python: `import numpy as np
from scipy.optimize import minimize

rng = np.random.default_rng(0)
n = 8
mu = rng.normal(0.05, 0.03, n)            # expected returns
cov = rng.normal(size=(n, n))
cov = cov @ cov.T / n + np.eye(n) * 0.01  # a valid covariance matrix

def neg_utility(w, risk_aversion=3.0):
    return -(w @ mu - risk_aversion * w @ cov @ w)

# unconstrained (no gross exposure limit) optimum
unconstrained = minimize(neg_utility, x0=np.zeros(n)).x
gross_unconstrained = np.abs(unconstrained).sum()

# (a) naive uniform scale-down to the 2.0 gross cap
scaled_down = unconstrained * (2.0 / gross_unconstrained)

# (b) properly re-optimized under an explicit gross exposure constraint
gross_cap = {"type": "ineq", "fun": lambda w: 2.0 - np.abs(w).sum()}
reoptimized = minimize(neg_utility, x0=scaled_down, constraints=[gross_cap]).x

print("gross:", np.abs(scaled_down).sum(), np.abs(reoptimized).sum())  # both ~2.0
print("utility, scaled vs reoptimized:", -neg_utility(scaled_down), -neg_utility(reoptimized))
# reoptimized utility is >= scaled_down's -- it reallocates, not just shrinks`,
    trap: `Assuming other constraints still hold after a uniform rescale. A uniform multiply keeps every position's SHARE of gross exposure identical, so if the unconstrained solve already sat exactly at a single-name position limit, scaling down moves it further from that limit while doing nothing to fix a different position that was already violating a sector cap in relative terms.`,
    followUp: `Now add a per-name position limit of 5% of NAV on top of the 200% gross cap. Can you still get away with a single uniform scale-down, or does the interaction between the two constraints force an actual re-optimization?`,
  },
  {
    id: "qr-portfolio-20260829-covariance-window",
    module: "portfolio",
    title: "Short vs long lookback window for estimating the covariance matrix",
    difficulty: "warmup",
    question: `You're choosing how many days of history to use for the covariance matrix that feeds a mean-variance optimizer -- 60 days, or 3 years. What's the actual tradeoff, and is there a reason to prefer neither extreme?`,
    thinking: `Estimation error in a covariance matrix shrinks as you add more observations -- a 3-year window gives you far more data per estimated entry than 60 days, which matters a lot given how many entries there are (roughly n-squared over 2 for n assets) relative to how many independent daily observations you actually get. But a long window also implicitly assumes covariance structure is stable over that whole period, which it isn't: correlations between, say, tech and financials genuinely shift across regimes, so a 3-year window is slow to reflect a real, recent change and keeps half-weighting stale relationships long after they've broken down. The tradeoff is precision (more data, less noise) against responsiveness (recent data, current regime) -- neither extreme dominates, which is exactly why exponentially-weighted covariance estimation with a moderate halflife, or a short window blended with a long-window shrinkage target, are common compromises rather than picking one fixed window and living with its failure mode.`,
    answer: `It's a precision-versus-responsiveness tradeoff, not a "which window is correct" question. A short window (60 days) is noisy -- too few observations relative to the number of covariance entries being estimated -- but reflects the current regime; a long window (3 years) is far more precise but assumes correlations are stable over that whole span, which they usually aren't, so it lags a real regime shift. Common compromises are exponential weighting with a moderate halflife, or shrinking a short-window estimate toward a longer-window target, rather than committing to either extreme.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
n_assets, n_days = 20, 750  # 3 years of daily data
returns = pd.DataFrame(rng.normal(scale=0.01, size=(n_days, n_assets)))

short_cov = returns.tail(60).cov()     # responsive, but noisy: 60 obs for 20*21/2=210 entries
long_cov = returns.cov()               # precise, but assumes 3 years of stability

# a simple shrinkage compromise: blend the noisy-but-current short estimate
# toward the stable-but-stale long-window estimate
shrinkage = 0.3   # weight on the long-window target
blended_cov = shrinkage * long_cov + (1 - shrinkage) * short_cov

print("condition number, short:", np.linalg.cond(short_cov))
print("condition number, long:", np.linalg.cond(long_cov))
print("condition number, blended:", np.linalg.cond(blended_cov))
# blended sits between the two -- less noisy than short-only, more current than long-only`,
    trap: `Picking a window length once during development based on whichever gives the best in-sample backtest Sharpe. That's just tuning a hyperparameter to the historical noise in that specific covariance estimate, and there's no guarantee the same window length reduces genuine estimation error out of sample rather than having accidentally fit the backtest period's particular correlation history.`,
    followUp: `You switch from a fixed 60-day window to exponential weighting with a 60-day halflife. Does that fully solve the responsiveness problem, or does it just change WHERE the tradeoff sits?`,
  },
  {
    id: "qr-portfolio-20260830-random-matrix-theory",
    module: "portfolio",
    title: "Cleaning a covariance matrix with the Marchenko-Pastur eigenvalue bound",
    difficulty: "hard",
    question: `You've already applied Ledoit-Wolf shrinkage to a 400-stock covariance matrix estimated from 3 years of daily data, but you want a more principled way to decide which of the matrix's eigenvalues represent real, tradeable common factors versus which are indistinguishable from pure sampling noise. What does Random Matrix Theory give you here, and how do you use it?`,
    thinking: `Random Matrix Theory answers a specific question: if you fed a completely random, uncorrelated N-by-T return matrix into a sample covariance estimator, what would the DISTRIBUTION of its eigenvalues look like purely from sampling noise, with zero real structure anywhere? The Marchenko-Pastur distribution gives exactly that null, and critically it has a known closed-form upper bound depending only on the ratio q = N/T -- any eigenvalue of your REAL covariance matrix below that bound is statistically indistinguishable from what pure noise alone would produce, even under zero true correlation. That gives a principled, data-driven cutoff instead of an ad hoc "keep the top K factors" choice: eigenvalues above the bound are treated as real structure and kept as estimated; everything below it is treated as noise and replaced with a single flat noise-floor value that preserves the matrix's total variance (its trace). This is more surgical than blanket Ledoit-Wolf shrinkage, which pulls ALL eigenvalues toward a target regardless of whether they're signal or noise -- RMT tells you WHERE the signal-to-noise boundary sits given your specific N and T, and the two are typically combined rather than treated as substitutes.`,
    answer: `The Marchenko-Pastur distribution gives the eigenvalue spectrum expected from a covariance matrix estimated on PURE noise, as a function only of the ratio q = N/T, with a known closed-form upper bound. Any eigenvalue of your real sample covariance matrix falling below that bound is statistically indistinguishable from noise even under zero true correlation, so you keep eigenvalues above the bound as real structure and replace everything below it with a single flat noise-floor value that preserves the matrix's trace. It's a more surgical, N/T-calibrated cutoff than blanket shrinkage, and the two are typically combined rather than treated as substitutes.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
N, T = 400, 750           # 400 stocks, 3 years of daily data
rets = rng.standard_normal((T, N)) * 0.01   # NO real correlation structure here

corr = np.corrcoef(rets, rowvar=False)
eigvals = np.linalg.eigvalsh(corr)[::-1]     # descending

# Marchenko-Pastur upper bound for a correlation matrix (unit variance per asset)
q = N / T
mp_upper = (1 + np.sqrt(q)) ** 2

n_above = int((eigvals > mp_upper).sum())
print("MP upper bound:", round(mp_upper, 3))
print("eigenvalues above the noise bound:", n_above, "of", N)
# on pure-noise input, only a handful survive the bound -- close to what
# pure sampling variation alone would produce, none of it real structure

# cleaning step: keep eigenvalues above the bound, flatten everything below
# it to a single noise-floor value that preserves total variance (trace)
kept = eigvals[eigvals > mp_upper]
remaining_trace = eigvals.sum() - kept.sum()
noise_floor_value = remaining_trace / (N - len(kept))
cleaned_eigvals = np.concatenate([kept, np.full(N - len(kept), noise_floor_value)])
print("cleaned spectrum preserves trace:", np.isclose(cleaned_eigvals.sum(), eigvals.sum()))`,
    trap: `Applying the Marchenko-Pastur bound to the sample COVARIANCE matrix's raw eigenvalues without first converting to (or accounting for) the correlation matrix's normalization -- the closed-form MP bound assumes unit variance per asset, so plugging in covariance eigenvalues directly, where assets have wildly different variances, gives a meaningless threshold.`,
    followUp: `Your universe has clear sector structure, so you'd expect more than one or two genuinely real eigenvalues (market plus several sector factors), not just the single largest one. How would seeing several eigenvalues above the bound change how you interpret the matrix's underlying factor structure? (Several eigenvalues above the bound suggests multiple real common factors beyond the market -- consistent with genuine sector or style structure -- while just one dominant eigenvalue above the bound is the classic signature of a single-factor, market-dominated structure with everything else genuinely noise.)`,
  },
  {
    id: "qr-portfolio-20260831-1n-naive-benchmark",
    module: "portfolio",
    title: "The 1/N equal-weight portfolio as a hard-to-beat benchmark",
    difficulty: "core",
    question: `You build a mean-variance optimized portfolio, estimate expected returns and a shrunk covariance matrix carefully, and backtest it against a naive equal-weight (1/N) portfolio of the same universe. The optimizer loses out-of-sample. Is that necessarily a sign of a coding bug?`,
    thinking: `Not necessarily -- this is a well-documented result (DeMiguel, Garlappi, Uppal 2009): naive 1/N is a genuinely hard benchmark to beat out-of-sample across many optimization strategies and datasets. The reason is that 1/N has zero estimation error, since it uses no estimated inputs at all, while mean-variance optimization is an error maximizer -- it concentrates weight precisely where estimation noise in expected returns and covariance is largest. With modest asset counts and limited history, estimation error in the mean vector typically dominates whatever genuine cross-sectional signal exists, so an unconstrained optimizer ends up betting heavily on noise rather than edge. This isn't proof optimization is useless; it's exactly why practitioners shrink inputs, add constraints, or blend optimized weights toward 1/N rather than trusting a raw unconstrained solve.`,
    answer: `Not necessarily a bug -- it's a well-documented result (DeMiguel, Garlappi, Uppal 2009) that naive 1/N is genuinely hard to beat out-of-sample precisely because it has zero estimation error, while mean-variance optimization amplifies whatever estimation error sits in your expected-return and covariance inputs. The fix isn't abandoning optimization, it's shrinking inputs, adding constraints, or blending the optimized weights toward 1/N so the optimizer can't over-commit to noisy estimates.`,
    python: `import numpy as np

rng = np.random.default_rng(1)
n_assets, n_obs = 20, 60   # short history -- realistic estimation error

true_mean = rng.normal(0.0004, 0.0003, n_assets)
true_cov = np.eye(n_assets) * 0.0004
sample_returns = rng.multivariate_normal(true_mean, true_cov, n_obs)

est_mean = sample_returns.mean(axis=0)          # noisy estimate of true_mean
est_cov = np.cov(sample_returns, rowvar=False)

# unconstrained mean-variance weights (no shrinkage, no constraints)
inv_cov = np.linalg.pinv(est_cov)
mv_weights = inv_cov @ est_mean
mv_weights /= np.abs(mv_weights).sum()          # scale to unit gross exposure

naive_weights = np.full(n_assets, 1 / n_assets)

# evaluate BOTH against the true (not estimated) inputs -- what actually
# happens out-of-sample if the true distribution really were this one
mv_true_sharpe = (mv_weights @ true_mean) / np.sqrt(mv_weights @ true_cov @ mv_weights)
naive_true_sharpe = (naive_weights @ true_mean) / np.sqrt(naive_weights @ true_cov @ naive_weights)

print("MV out-of-sample Sharpe:", round(mv_true_sharpe, 3))
print("1/N out-of-sample Sharpe:", round(naive_true_sharpe, 3))
# with only 60 observations for 20 assets, MV frequently loses to 1/N --
# its weights are chasing estimation noise in est_mean, not true signal`,
    trap: `Concluding "optimization doesn't work, just use equal weight." The actual lesson is that RAW unconstrained mean-variance with noisy inputs doesn't work -- shrinkage, constraints, or blending toward 1/N is the standard fix, not abandoning the optimizer entirely.`,
  },
  {
    id: "qr-portfolio-20260901-resampled-efficient-frontier",
    module: "portfolio",
    title: "Resampled efficient frontier (Michaud resampling): smoothing an unstable optimizer with bootstrap",
    difficulty: "hard",
    question: `Your mean-variance optimizer produces wildly different weights when you nudge the expected-return inputs by amounts well within their estimation error. A colleague suggests Michaud resampling. What does it actually do, and why would it help?`,
    thinking: `The instability isn't a bug in the optimizer -- it's doing exactly what it's told, treating point estimates of expected returns and covariance as if they were known exactly, then aggressively exploiting any perceived edge, including edge that's really just estimation noise. Michaud resampling addresses this by NOT trusting a single point estimate: bootstrap many alternative (mean, covariance) input pairs by resampling from the historical return series (or from a distribution around the estimated parameters), re-run the full optimization for EACH resampled input set to get many different "optimal" weight vectors, then average those weight vectors together into one final portfolio. The averaging is the whole trick -- an input draw that happens to make asset A look great gets offset by other draws where it doesn't, so idiosyncratic noise in any one estimate gets diversified away in the final averaged weights, producing something much closer to the equal-weight-ish, less concentrated portfolios that tend to be more robust out of sample. The honest caveat: it's a heuristic smoothing technique with real practitioner traction, not a provably optimal Bayesian solution the way, say, Black-Litterman is -- it trades some in-sample optimality for out-of-sample stability, and the choice of resampling scheme still has practitioner judgment baked into it.`,
    answer: `Michaud resampling bootstraps many alternative (expected return, covariance) input pairs from the historical data, re-optimizes for each one to get many different weight vectors, then averages all of those weight vectors into the final portfolio. The averaging is the key: an input draw that overstates one asset's edge gets offset by draws where it doesn't, so idiosyncratic estimation noise gets diversified away and the result is a less concentrated, more out-of-sample-robust portfolio than a single point-estimate optimization. It's a practical smoothing heuristic, not a provably optimal Bayesian method the way Black-Litterman is.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_assets, n_days = 5, 500

# simulate a return history to resample from
true_mean = rng.uniform(0.0002, 0.0008, n_assets)
cov = np.diag(rng.uniform(0.0001, 0.0004, n_assets))
returns = rng.multivariate_normal(true_mean, cov, size=n_days)

def min_variance_weights(mu: np.ndarray, sigma: np.ndarray, target_return: float) -> np.ndarray:
    # tiny closed-form mean-variance solve for illustration, not production-grade
    inv_sigma = np.linalg.inv(sigma)
    ones = np.ones(len(mu))
    a = ones @ inv_sigma @ ones
    b = ones @ inv_sigma @ mu
    c = mu @ inv_sigma @ mu
    lam = (c - target_return * b) / (a * c - b ** 2)
    gam = (target_return * a - b) / (a * c - b ** 2)
    w = lam * (inv_sigma @ ones) + gam * (inv_sigma @ mu)
    return w / w.sum()

target = true_mean.mean()

# single point-estimate optimization -- unstable, exploits noise in mu/cov
point_mu, point_cov = returns.mean(axis=0), np.cov(returns, rowvar=False)
point_weights = min_variance_weights(point_mu, point_cov, target)

# Michaud resampling: bootstrap the return history, re-optimize, average
n_resamples = 200
resampled_weights = []
for _ in range(n_resamples):
    idx = rng.integers(0, n_days, n_days)          # i.i.d. bootstrap of the daily returns
    boot_returns = returns[idx]
    boot_mu, boot_cov = boot_returns.mean(axis=0), np.cov(boot_returns, rowvar=False)
    resampled_weights.append(min_variance_weights(boot_mu, boot_cov, target))

michaud_weights = np.mean(resampled_weights, axis=0)

print("point-estimate weights:", point_weights.round(3))
print("Michaud-averaged weights:", michaud_weights.round(3))   # typically less concentrated`,
    trap: `Presenting the resampled weights as "the" optimal portfolio rather than a robustness-smoothed alternative. Michaud resampling trades in-sample optimality for stability by construction -- it will systematically look worse than the point-estimate optimizer on the exact historical sample it was resampled from, which is expected, not a bug.`,
    followUp: `If the resampled weights end up very close to equal-weight for every asset, what does that tell you about how much real signal was in your original mean and covariance estimates? (It suggests the estimation error dominates the perceived edge -- the bootstrap draws disagree enough about which asset is best that averaging washes almost everything out toward the no-information prior, equal weight.)`,
  },
  {
    id: "qr-portfolio-20260902-factor-exposure-caps",
    module: "portfolio",
    title: "Capping net style-factor exposure inside the optimizer",
    difficulty: "core",
    question: `Your optimizer, handed an alpha signal and a covariance matrix and left unconstrained, finds a portfolio with heavy net exposure to the momentum factor -- basically making a directional bet on momentum itself rather than expressing your stock-specific alpha. How do you stop that without gutting the optimizer's freedom?`,
    thinking: `An unconstrained mean-variance optimizer will happily load up on whatever combination of names best exploits the covariance structure to maximize alpha per unit of risk -- if the alpha signal happens to correlate with a common style factor like momentum, the optimizer will quietly turn stock-specific alpha into a directional bet on that factor, which isn't the strategy you set out to run. The standard fix is a linear constraint in the same QP: the portfolio's net loading on that factor (a risk model's per-stock factor betas dotted with weights) must sit within a symmetric band, not necessarily exactly zero. A tight cap forces closer to full neutrality but throws away any real alpha that happens to be correlated with the factor; a loose cap preserves more of that alpha but lets more of the factor bet back in. The right band width is a judgment call informed by how much you trust the alpha's correlation with the factor to be real skill versus a spurious side effect.`,
    answer: `Add a linear constraint to the optimizer: the portfolio's net loading on the style factor (factor-loading vector dotted with weights) must sit within a symmetric band around zero, not necessarily forced to exactly zero. This is a looser cousin of full neutrality -- tight enough to stop an unintended directional factor bet, loose enough to keep alpha that's genuinely, if partially, correlated with that factor.`,
    python: `import numpy as np
import cvxpy as cp

n = 6
alpha = np.array([0.02, -0.01, 0.015, 0.03, -0.02, 0.01])
mom_loading = np.array([1.8, -1.5, 0.2, 1.9, -1.7, 0.1])   # each stock's momentum factor beta
gross_cap = 1.0
mom_exposure_cap = 0.3   # net momentum exposure allowed, same units as loadings . weights

w = cp.Variable(n)
objective = cp.Maximize(alpha @ w)
constraints = [
    cp.sum(cp.abs(w)) <= gross_cap,        # gross exposure cap
    cp.sum(w) == 0,                         # dollar-neutral
    mom_loading @ w <= mom_exposure_cap,    # style-factor band, not full neutrality
    mom_loading @ w >= -mom_exposure_cap,
]
problem = cp.Problem(objective, constraints)
problem.solve()

print("weights:", np.round(w.value, 3))
print("net momentum exposure:", round(float(mom_loading @ w.value), 3))`,
    trap: `Reaching straight for full neutrality (constraining the exposure to exactly zero) as the default. If any real portion of the alpha's edge is legitimately correlated with the factor -- not just a side effect of construction -- zeroing it out entirely throws away real, tradable signal rather than just removing an unintended bet.`,
  },
  {
    id: "qr-portfolio-20260903-adv-cap-optimizer",
    module: "portfolio",
    title: "Baking an ADV-based position size cap directly into the optimizer",
    difficulty: "core",
    question: `Your mean-variance optimizer keeps proposing a position in a small-cap name that's 3x the stock's own 20-day average daily volume (ADV). You could just clip the weight after the fact, but your interviewer asks why that's worse than building the constraint into the optimization itself.`,
    thinking: `Think about what happens to the rest of the portfolio when a single name's weight gets clipped after solving. The unconstrained optimizer already solved for the jointly-best allocation across every name given the full covariance structure -- if you then manually shrink one name's weight post hoc, the freed-up capital has to go somewhere, and a naive reallocation (leave it in cash, or renormalize everyone else up proportionally) ignores every other name's marginal risk contribution and correlation with the rest of the book, throwing away the joint optimality the solver worked out. Building the ADV cap in as a linear inequality constraint -- weight_i times NAV at most k times ADV_i, for every name -- instead lets the solver find the best allocation subject to that constraint from the start, so the capital that can't go into the capped name gets redistributed to wherever it does the most good risk-adjusted, honoring the same covariance structure that produced the original solution rather than patching around it afterward.`,
    answer: `Clipping after the fact breaks the joint optimality the solver found -- the capital freed up from the clipped name has to go somewhere, and a manual reallocation ignores every other name's marginal risk contribution and correlation structure that the original solve accounted for. Adding the ADV cap as a linear inequality constraint (weight_i times NAV at most k times ADV_i) inside the optimization lets the solver redistribute that capital to wherever it's actually best risk-adjusted, in one consistent solve.`,
    python: `import cvxpy as cp
import numpy as np

n = 4
rng = np.random.default_rng(0)
raw = rng.uniform(-0.01, 0.03, (n, n))
cov = raw @ raw.T + np.eye(n) * 0.02   # PSD covariance
mu = np.array([0.02, 0.05, 0.03, 0.01])   # expected returns / signal

adv_usd = np.array([2_000_000, 50_000, 4_000_000, 1_500_000])   # name 1 is illiquid
nav = 10_000_000
k = 0.10   # cap: at most 10% of a name's own ADV

w = cp.Variable(n)
risk = cp.quad_form(w, cov)

# ADV cap enters directly as a linear constraint on dollar position size,
# not a post-solve clip -- the solver redistributes capital around it
constraints = [
    cp.sum(w) == 1,
    w >= 0,
    cp.multiply(w, nav) <= k * adv_usd,
]
prob = cp.Problem(cp.Maximize(mu @ w - 5 * risk), constraints)
prob.solve()

print("weights:", np.round(w.value, 4))
print("illiquid name capped at:", round(k * adv_usd[1] / nav, 4), "of NAV")`,
    trap: `Assuming a post hoc clip-and-renormalize is "close enough" to the constrained solve because the total weight still sums to 1. It reallocates the freed capital blindly, often just pro-rata across everyone else, rather than to whichever names actually deserve it given their own risk and correlation profile, quietly degrading the realized Sharpe versus what the properly constrained optimization would have delivered.`,
  },
  {
    id: "qr-portfolio-20260904-black-litterman",
    module: "portfolio",
    title: "Black-Litterman: why the posterior returns don't just equal your views",
    difficulty: "hard",
    question: `You have a market-cap-weighted equilibrium and a view that stock A will outperform stock B by 3%. Naively, you might think Black-Litterman just plugs your 3% view directly into the optimizer as stock A's expected return. Why doesn't it, and what does BL actually do differently from that naive approach?`,
    thinking: `Plain mean-variance optimization is notoriously sensitive to the input expected-return vector -- tiny changes to one stock's assumed return can flip the optimal weights dramatically, which is why naively plugging in a single confident view for stock A, leaving everything else at some placeholder, tends to produce wild, concentrated, unstable portfolios. Black-Litterman instead starts from the market-cap-weighted equilibrium returns -- what expected returns would need to be, given today's actual market weights, for the market portfolio to be the optimizer's answer under reverse-optimization -- as a stable, well-behaved prior. Your view then gets blended into that prior via a Bayesian update, weighted by how confident you are in the view versus how much you trust the equilibrium prior. The output is a posterior return vector that shifts partially toward your view, not all the way to it, and it also revises correlated assets' implied returns even though you expressed no view on them directly.`,
    answer: `BL doesn't replace market-implied equilibrium returns with your view -- it treats the reverse-optimized equilibrium returns as a Bayesian prior and blends in your view weighted by your confidence in it, producing a posterior that shifts partially toward the view, not fully, and that also nudges correlated assets you never expressed a view on, all while staying anchored to a stable, diversified starting point instead of the wild swings a naive plug-in produces.`,
    python: `import numpy as np

# 3-asset toy universe: market-cap weights and an implied covariance
w_mkt = np.array([0.5, 0.3, 0.2])
cov = np.array([[0.04, 0.01, 0.00],
                 [0.01, 0.03, 0.01],
                 [0.00, 0.01, 0.05]])
delta = 2.5   # market risk-aversion coefficient

# equilibrium returns: reverse-optimize what returns WOULD produce w_mkt
# as the optimal portfolio -- this is the Bayesian prior, not a guess
pi = delta * cov @ w_mkt
print("equilibrium prior:", np.round(pi, 4))

# view: asset 0 outperforms asset 1 by 3%, expressed with confidence tau*omega
P = np.array([[1, -1, 0]])          # "asset0 minus asset1"
Q = np.array([0.03])                # the 3% view
tau = 0.05
omega = P @ (tau * cov) @ P.T       # view uncertainty scaled off the prior's own covariance

# Bayesian blend of prior and view -- NOT a direct overwrite of pi
M_inv = np.linalg.inv(np.linalg.inv(tau * cov) + P.T @ np.linalg.inv(omega) @ P)
posterior = M_inv @ (np.linalg.inv(tau * cov) @ pi + P.T @ np.linalg.inv(omega) @ Q)
print("posterior returns:", np.round(posterior, 4))   # shifts toward view, not equal to it`,
    trap: `Setting the view confidence (omega) arbitrarily small to "make sure the view matters" -- an overconfident omega collapses the posterior almost entirely onto the view, reproducing the same instability BL was meant to avoid, just now anchored to your view instead of an unconstrained guess.`,
  },
  {
    id: "qr-portfolio-20260905-ledoit-wolf-target-choice",
    module: "portfolio",
    title: "Ledoit-Wolf shrinkage target: identity vs constant-correlation vs single-factor",
    difficulty: "core",
    question: `You're applying Ledoit-Wolf shrinkage to a 300-asset sample covariance matrix. The shrinkage intensity is only half the recipe -- you also need a shrinkage target, the structured matrix you're shrinking toward. What are the common choices and how do you pick one?`,
    thinking: `The whole point of shrinkage is pulling the noisy sample covariance toward something structured and low-variance, so the target matters as much as the intensity -- shrinking hard toward a bad target just confidently gives you the wrong answer. The identity matrix (scaled by average variance) is the simplest target: it assumes zero correlation between all assets, which is obviously wrong for equities but is maximally simple and well-conditioned, making it a reasonable default when you have no better structural prior. The constant-correlation target instead keeps each asset's own variance but assumes every pairwise correlation equals the same single average correlation -- a better prior for a broad equity universe, since real markets do have a nonzero baseline co-movement level, roughly right on average even though obviously wrong pairwise. A single-factor (e.g. market-model) target goes further, assuming covariance is entirely explained by each asset's beta to one common factor, which captures market-wide co-movement well but nothing about sector or style structure. In practice the constant-correlation target is the standard equity default because it's a genuinely better prior than identity without needing a factor model on hand, and Ledoit and Wolf's own most-cited paper uses exactly that target.`,
    answer: `The identity matrix (assumes zero correlation, simplest, most well-conditioned), the constant-correlation matrix (keeps individual variances but assumes one common average correlation across all pairs -- Ledoit-Wolf's own standard equity default), and a single-factor/market-model target (covariance driven entirely by a common factor). Constant-correlation is the usual default for a broad equity universe since it's a materially better prior than identity without requiring a factor model.`,
    python: `import numpy as np

def constant_correlation_target(sample_cov: np.ndarray) -> np.ndarray:
    std = np.sqrt(np.diag(sample_cov))
    corr = sample_cov / np.outer(std, std)
    n = corr.shape[0]
    # average pairwise correlation, excluding the diagonal (which is always 1)
    off_diag_sum = corr.sum() - n
    avg_corr = off_diag_sum / (n * (n - 1))

    target_corr = np.full((n, n), avg_corr)
    np.fill_diagonal(target_corr, 1.0)
    return target_corr * np.outer(std, std)   # rescale back using each asset's own variance

rng = np.random.default_rng(0)
returns = rng.multivariate_normal(np.zeros(5), np.eye(5) * 0.02, size=100)
sample_cov = np.cov(returns, rowvar=False)

target = constant_correlation_target(sample_cov)
shrinkage = 0.3   # intensity would normally come from the Ledoit-Wolf formula itself
shrunk_cov = shrinkage * target + (1 - shrinkage) * sample_cov
print(shrunk_cov)`,
    trap: `Assuming a "better" (more complex) target always shrinks toward a more accurate matrix -- a single-factor target is only a good prior if the single-factor assumption is actually close to true for your universe; forcing a multi-sector, multi-style universe toward a one-factor structure can shrink away real, persistent cross-sectional structure (like sector clustering) that the sample covariance was correctly picking up.`,
    followUp: `How would you validate which target actually performs better out-of-sample rather than picking one on intuition? (Compare realized out-of-sample portfolio variance -- or a Frobenius-norm loss against a later-period realized covariance -- across targets on a rolling walk-forward basis, not in-sample fit, since in-sample the least-shrunk matrix always looks best by construction.)`,
  },
  {
    id: "qr-portfolio-20260906-pairwise-complete-correlation-not-psd",
    module: "portfolio",
    title: "Pairwise-complete correlation matrices aren't guaranteed positive semi-definite",
    difficulty: "core",
    question: `You compute a correlation matrix across 500 assets with different listing histories using df.corr(), which by default uses pairwise-complete observations -- each pair's correlation is computed only from the dates both assets have data. Your mean-variance optimizer then fails with a Cholesky decomposition error. What's the connection, and how do you fix it?`,
    thinking: `A correlation or covariance matrix is guaranteed positive semi-definite only when every entry is computed from the SAME set of observations -- that shared sample is what makes the whole matrix representable as one consistent inner-product structure. Pairwise-complete correlation breaks that guarantee on purpose for convenience: pair (A, B) might use 1000 overlapping days, pair (A, C) only 200 because C listed recently, and pair (B, C) 800 -- three different underlying samples stitched into one matrix. Nothing requires a matrix assembled this way to stay PSD, and with enough listing-history heterogeneity across 500 names it usually isn't, which is exactly what a Cholesky failure -- needed by most optimizers and simulators -- is telling you. The fix isn't to trust the matrix as-is: either restrict to a common complete-observation window, losing history for newly-listed names, or project the pairwise-complete matrix onto the nearest true PSD matrix (eigenvalue clipping, or a shrinkage estimator like Ledoit-Wolf, which is PSD by construction).`,
    answer: `Pairwise-complete correlation is only guaranteed PSD when every pair is computed from the same underlying sample; using different overlapping windows per pair, as pairwise-complete does with staggered listing histories, can produce a matrix with negative eigenvalues, which is exactly why Cholesky fails. Fix by using a common complete-observation window if you can afford to drop history, or by projecting the pairwise-complete matrix onto the nearest true PSD matrix -- eigenvalue clipping, or a shrinkage estimator like Ledoit-Wolf, which is PSD by construction.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
dates = pd.date_range("2020-01-01", periods=1000, freq="B")
returns = pd.DataFrame(rng.normal(scale=0.01, size=(1000, 3)), index=dates, columns=["A", "B", "C"])
returns.loc[:dates[700], "C"] = np.nan   # C only listed for the last ~300 days

# pairwise-complete: each pair uses only the dates BOTH names have data --
# three different effective samples stitched into one matrix
corr = returns.corr()
eigvals = np.linalg.eigvalsh(corr.to_numpy())
print("min eigenvalue:", round(eigvals.min(), 6))   # can go slightly negative

def nearest_psd(matrix: np.ndarray) -> np.ndarray:
    # eigenvalue clipping: floor negative/near-zero eigenvalues, then
    # reconstruct -- a fast, standard first-pass fix for a near-PSD matrix
    vals, vecs = np.linalg.eigh(matrix)
    vals_clipped = np.clip(vals, 1e-8, None)
    return vecs @ np.diag(vals_clipped) @ vecs.T

fixed = nearest_psd(corr.to_numpy())
print("min eigenvalue after clipping:", round(np.linalg.eigvalsh(fixed).min(), 6))
np.linalg.cholesky(fixed)   # now succeeds`,
    trap: `Assuming any output of .corr() is automatically a valid correlation matrix just because each individual entry is a legitimate number between -1 and 1. Every pairwise entry can look perfectly reasonable in isolation while the assembled matrix as a whole is not PSD -- the problem only shows up when something downstream, like Cholesky, an optimizer, or a Monte Carlo simulator, actually needs that joint structure to be internally consistent.`,
    followUp: `If dropping to a common complete-observation window would throw away most of a newly-listed name's history, is there a way to keep more of its data without hitting the same PSD problem? (Estimate the covariance from a factor model instead of raw pairwise correlations -- a K-factor structure is PSD by construction for any K less than the number of assets, regardless of which names have staggered histories, sidestepping the pairwise-sample-mismatch problem entirely.)`,
  },
  {
    id: "qr-portfolio-20260907-inverse-variance-signal-combination",
    module: "portfolio",
    title: "Combining signals of different reliability with inverse-variance weighting",
    difficulty: "hard",
    question: `You have three alpha signals for the same universe, each already turned into a z-scored cross-sectional rank, but they have very different track records: signal A has a stable historical IC of 0.06, signal B has IC 0.03 but noisier month to month, and signal C is new with only 6 months of history. A naive average weights all three equally. How would you combine them more sensibly, and what's the risk with the new signal?`,
    thinking: `Equal-weighting three z-scored signals implicitly assumes they're equally informative, which throws away exactly the information you have about their differing reliability. The standard fix is inverse-variance weighting, borrowed from combining independent noisy estimates in classical statistics: weight each signal inversely proportional to the variance of its OWN estimation error (roughly, inversely proportional to the variance of its historical IC estimate, which itself shrinks with more history and a more stable IC), so a signal you're more confident in pulls more weight and a noisy or short-history one pulls less. The subtlety with signal C is that 6 months isn't just "less data, so lower weight" in a smooth sense -- the variance of an IC estimate from 6 months of data is large enough that its inverse-variance weight might reasonably be near zero, and worse, an IC estimated from a short, possibly unusually favorable window is itself likely to be optimistically biased, so blindly plugging a fresh 6-month IC into the weighting formula can overstate signal C's true reliability rather than correctly discounting it. The practical fix is a floor on minimum history before a signal enters the weighted blend at all, not just a smoothly shrinking weight.`,
    answer: `Use inverse-variance weighting: weight each signal proportional to 1 divided by the variance of its own historical IC estimate, so a stable, well-established signal (A) pulls more weight than a noisier one (B), rather than the naive equal-weight average. Signal C's short 6-month history is the real risk -- its IC estimate has high variance AND is likely optimistically biased from a short, possibly favorable window, so a smooth inverse-variance weight alone may overstate its reliability; require a minimum history length before including a new signal in the blend at all, rather than trusting the formula to discount it correctly on its own.`,
    python: `import numpy as np

# rolling monthly IC observations for each signal -- proxy for estimation
# uncertainty: more months and more STABLE IC both reduce variance
signal_a_ics = np.array([0.055, 0.062, 0.058, 0.061, 0.059, 0.064, 0.057, 0.060])   # stable, long history
signal_b_ics = np.array([0.010, 0.055, -0.010, 0.040, 0.020, 0.035, 0.015, 0.030])  # noisier, same length
signal_c_ics = np.array([0.09, 0.11, 0.08, 0.10, 0.07, 0.12])                        # only 6 months, looks GREAT

def inverse_variance_weight(ic_history: np.ndarray, min_months: int = 12) -> float:
    if len(ic_history) < min_months:
        # too short to trust the variance estimate itself -- exclude rather
        # than let a favorable short window earn a large weight
        return 0.0
    var = ic_history.var(ddof=1)
    return 1.0 / var if var > 0 else 0.0

raw_weights = {
    "A": inverse_variance_weight(signal_a_ics),
    "B": inverse_variance_weight(signal_b_ics),
    "C": inverse_variance_weight(signal_c_ics),   # excluded: only 6 months of history
}
total = sum(raw_weights.values())
normalized = {k: (v / total if total > 0 else 0.0) for k, v in raw_weights.items()}
print(normalized)   # A gets most of the weight, B some, C = 0.0 despite its flattering raw IC`,
    trap: `Computing signal C's inverse-variance weight from its 6-month sample the same way as A and B's from years of data, and letting its unusually high (and likely lucky) short-window IC earn it a large weight in the blend -- the formula has no built-in awareness that a short window's variance estimate is itself unreliable, so it needs an explicit minimum-history gate on top, not just the raw math.`,
    followUp: `How would you re-introduce signal C once it has enough history, without a discontinuous jump in the blended weights the day it crosses the minimum threshold? (Taper it in gradually -- e.g. scale its computed inverse-variance weight by min(months_of_history / min_months, 1.0) -- rather than a hard on/off switch, so the blend's weights move smoothly as confidence in the new signal accumulates.)`,
  },
  {
    id: "qr-portfolio-20260908-partial-signal-coverage",
    module: "portfolio",
    title: "Blending signals with different universe coverage",
    difficulty: "core",
    question: `You have two alpha signals to blend into one composite: signal A (a value ratio) covers your full 3,000-stock universe, signal B (an alternative-data sentiment score) only has usable data for about 500 large, heavily-covered names. A teammate proposes composite = (z_A + z_B) / 2 across the whole universe. What does that do to the 2,500 stocks B doesn't cover, and how should partial coverage be handled?`,
    thinking: `Averaging two columns where one is NaN for most rows does not do what it looks like -- in pandas, NaN plus anything is NaN, so a naive (z_A + z_B) / 2 silently sets the composite to NaN for every stock signal B doesn't cover, effectively DROPPING 2,500 stocks from the strategy entirely, not "giving them signal A's view with half weight" as the teammate probably intended. That is a real, consequential design decision hiding inside an arithmetic mistake: the strategy's actual investable universe just shrank by 83% because of a missing-data convention nobody chose on purpose. The fix requires deciding, explicitly, what a stock with no signal-B coverage should get: full weight on signal A alone, treating B as strictly additive where it exists, or a coverage-adjusted average that renormalizes per row based on which signals are actually present -- and whichever you choose, it must be a stated rule, not an accident of NaN arithmetic.`,
    answer: `Naive averaging with NaN plus anything equals NaN means every stock signal B doesn't cover gets a NaN composite score -- silently dropping 2,500 of 3,000 stocks from the tradable universe as a side effect of arithmetic, not a design choice. The fix is an explicit per-stock rule: use a fallback to give uncovered names signal A alone (B is additive where available), or compute a coverage-weighted average that renormalizes based on which signals are actually present for that row, rather than letting the composite formula silently redefine your universe.`,
    python: `import pandas as pd
import numpy as np

z_a = pd.Series([1.2, -0.5, 0.8, 2.1, -1.0], index=list("ABCDE"))   # full coverage
z_b = pd.Series([0.9, np.nan, np.nan, 1.5, np.nan], index=list("ABCDE"))  # sparse

# WRONG: NaN + anything = NaN -- silently drops 3 of 5 names from the composite
naive = (z_a + z_b) / 2
print(naive.tolist())   # [1.05, nan, nan, 1.8, nan]

# OPTION 1: treat B as purely additive -- fall back to A alone when B is missing
covered = z_b.notna()
composite_fallback = z_a.copy()
composite_fallback[covered] = (z_a[covered] + z_b[covered]) / 2
print(composite_fallback.tolist())   # every name keeps a real score

# OPTION 2: coverage-weighted average -- renormalize per row by how many
# signals actually exist for that stock, rather than always dividing by 2
signals = pd.DataFrame({"a": z_a, "b": z_b})
composite_weighted = signals.mean(axis=1)   # pandas .mean skips NaN automatically
print(composite_weighted.tolist())          # equivalent to option 1 here (2 signals)`,
    trap: `Believing pandas' own .mean(axis=1) call "already handles this correctly" without checking that it's being used instead of a manual (col_a + col_b) / 2 formula. The two look interchangeable in a code review but produce completely different results on partial coverage -- .mean skips NaN per row, plain arithmetic addition does not.`,
    followUp: `Signal B's coverage set (large, heavily-covered names) is not random -- it systematically excludes small caps. Even with the fallback fix, does blending A and B this way introduce an unintended size tilt into the composite, and how would you check?`,
  },
  {
    id: "qr-portfolio-20260909-no-trade-band-turnover",
    module: "portfolio",
    title: "No-trade bands: damping turnover from a noisy signal without an explicit optimizer penalty",
    difficulty: "core",
    question: `Your target weights are recomputed daily straight from a signal, and the signal is noisy enough that a position's target weight jitters up and down even when nothing fundamentally changed. Turnover and transaction costs are eating the strategy's edge. Without adding a full transaction-cost term to the optimizer, what's a simple fix?`,
    thinking: `A lot of the turnover isn't from real information changing your view, it's from measurement noise in the signal causing the target weight to wobble around its "true" level -- trading on every wobble pays real costs to chase fake signal. A no-trade band (deadband) says: only actually trade a position when its CURRENT weight has drifted far enough from the NEW target to be worth the cost of trading, e.g. only rebalance if abs(current - target) exceeds a threshold, otherwise leave the position where it is even though the target technically moved. This is a cheap, easily-explained heuristic substitute for a full cost-aware optimizer: it doesn't optimally trade off cost vs tracking error the way an explicit penalty term would, but it captures most of the benefit -- avoiding costly noise-chasing -- with none of the complexity of re-solving a constrained optimization with a transaction-cost term every day.`,
    answer: `Add a no-trade (deadband) rule: only actually rebalance a position when the gap between its current weight and the newly computed target exceeds some threshold; otherwise hold the existing position even though the raw target moved. This filters out noise-driven jitter that isn't worth trading on, without needing a full transaction-cost-penalized optimizer -- a blunter tool, but it captures most of the benefit cheaply.`,
    python: `import pandas as pd

current_weights = pd.Series({"AAPL": 0.050, "MSFT": 0.031, "GOOG": 0.020})
target_weights  = pd.Series({"AAPL": 0.054, "MSFT": 0.010, "GOOG": 0.021})

band = 0.01   # only trade if drift exceeds 1 percentage point

drift = (target_weights - current_weights).abs()
should_trade = drift > band

# where should_trade is False, KEEP the current weight instead of
# snapping to target -- that's the entire deadband mechanism
final_weights = target_weights.where(should_trade, current_weights)
print(final_weights)
# AAPL: 0.050 (drift 0.004, under band -- held)
# MSFT: 0.010 (drift 0.021, over band -- traded to target)
# GOOG: 0.020 (drift 0.001, under band -- held)`,
    trap: `Setting the band width once and never revisiting it as the signal's underlying noise level or the position's transaction cost profile changes. A band tuned for a liquid large-cap name is too wide for a genuine signal move and too narrow for a thin small-cap where costs are much higher per unit of turnover saved -- a single global threshold implicitly assumes uniform noise and uniform costs across the whole book.`,
    followUp: `How would you set the band width in a more principled way, e.g. relating it to the signal's own estimated noise (standard error) rather than picking a round number?`,
  },
  {
    id: "qr-portfolio-20260910-minvar-vs-maxdiv",
    module: "portfolio",
    title: "Minimum variance vs maximum diversification",
    difficulty: "warmup",
    question: `Two "risk-based" portfolio construction methods that don't need expected returns are minimum-variance and maximum-diversification. Both sound like "spread the risk around" - what is actually different about what each one optimizes?`,
    thinking: `Write down what each objective actually maximizes or minimizes and the difference becomes concrete. Minimum-variance solves for the single portfolio with the lowest possible total variance given the full covariance matrix -- it does not care about diversification for its own sake, it happens to end up diversified only because low-variance combinations usually require spreading across many assets, but if two assets are both low-vol and highly correlated, min-variance is perfectly happy concentrating in them. Maximum-diversification instead maximizes a specific ratio: the weighted average of individual asset volatilities divided by the portfolio's OWN volatility -- a direct measure of how much risk-reduction correlation is buying you. A max-diversification portfolio can and often does end up with HIGHER total variance than the min-variance portfolio, because it is willing to accept more absolute risk in exchange for a portfolio structure where that risk is more genuinely spread across uncorrelated sources rather than concentrated in whatever happens to have the lowest raw variance.`,
    answer: `Minimum-variance minimizes the portfolio's total variance directly and can concentrate in a pair of low-vol, highly-correlated assets if that happens to minimize variance -- diversification is a side effect, not the objective. Maximum-diversification instead maximizes the ratio of weighted-average individual volatilities to the portfolio's own volatility, directly rewarding low correlation; it can end up with HIGHER total variance than min-variance because it is explicitly paying for genuine diversification rather than just the lowest raw number.`,
    python: `import numpy as np
from scipy.optimize import minimize

# 3 assets: two nearly-identical low-vol assets, one higher-vol but uncorrelated
vol = np.array([0.08, 0.08, 0.20])
corr = np.array([
    [1.00, 0.95, 0.05],
    [0.95, 1.00, 0.05],
    [0.05, 0.05, 1.00],
])
cov = np.outer(vol, vol) * corr

def port_vol(w):
    return np.sqrt(w @ cov @ w)

cons = ({"type": "eq", "fun": lambda w: w.sum() - 1.0},)
bounds = [(0.0, 1.0)] * 3

# minimum variance: minimize portfolio vol directly
w_minvar = minimize(port_vol, x0=[1 / 3] * 3, constraints=cons, bounds=bounds).x

# maximum diversification: maximize (weighted avg vol) / (portfolio vol),
# i.e. minimize the NEGATIVE of that ratio
def neg_div_ratio(w):
    return -(w @ vol) / port_vol(w)

w_maxdiv = minimize(neg_div_ratio, x0=[1 / 3] * 3, constraints=cons, bounds=bounds).x

print("min-var weights:", np.round(w_minvar, 3), "vol:", round(port_vol(w_minvar), 4))
print("max-div weights:", np.round(w_maxdiv, 3), "vol:", round(port_vol(w_maxdiv), 4))
# min-var loads heavily on the correlated low-vol pair; max-div pulls
# weight toward the uncorrelated asset even though it's individually riskier`,
    trap: `Assuming "maximum diversification" is just a fancier name for equal-weighting or 1/N. It is a specific, correlation-aware optimization that can produce very concentrated weights of its own -- e.g. loading heavily on one truly uncorrelated asset -- if that is what the covariance structure says maximizes the diversification ratio.`,
    followUp: `Both methods need the full covariance matrix. Which one is more sensitive to estimation error in the CORRELATIONS specifically, as opposed to the individual variances? (Maximum diversification -- its objective is a direct function of the correlation structure, so noisy off-diagonal estimates feed straight into the ratio it is optimizing, whereas min-variance is driven more by the diagonal and only indirectly by correlations.)`,
  },
  {
    id: "qr-portfolio-20260911-regt-margin",
    module: "portfolio",
    title: "Converting a target gross exposure into buying power under Reg-T margin",
    difficulty: "hard",
    question: `Your optimizer outputs a target of 150% gross exposure (long 100%, short 50%) on a $10M long-short book. Before you can actually size the trades, your PM asks whether that's even achievable under Reg-T margin rules, and what the margin cushion looks like. Walk through the mechanics.`,
    thinking: `Reg-T governs a US margin account's initial margin requirement, and the two legs are financed differently, which is the detail people most often get wrong. On the long side, Reg-T lets you borrow up to 50% of the purchase value, so $1 of equity supports roughly $2 of long exposure at the initial margin limit. On the short side, you must post margin equal to the full value of the short PLUS an additional 50% of that value, because shorting involves borrowing shares to sell and the account needs collateral for both the borrowed shares and the requirement -- a more binding constraint per dollar than the long side. So gross exposure alone doesn't tell you if a book is fundable; you need the margin requirement computed leg by leg against account equity. A dollar-neutral long-short book is NOT margin-neutral, because the short side eats more margin per dollar than the long side frees up -- exactly why real books run meaningfully below their theoretical max leverage, and a common trap for anyone thinking purely in gross/net exposure terms.`,
    answer: `Reg-T requires roughly 50% initial margin on the long notional and roughly 150% of notional on the short side (the short's full value plus an extra 50%), so the two legs are NOT symmetric per dollar of exposure -- a dollar-neutral book is not margin-neutral. Required margin here is about 0.5 x $10M long + 1.5 x $5M short = $5M + $7.5M = $12.5M against $10M of equity, which exceeds the account's equity and is not directly fundable under standard Reg-T without more capital, portfolio margining (which nets correlated positions and is typically far more permissive), or trimming the gross target.`,
    python: `# a simplified Reg-T initial-margin check for a long-short book
equity = 10_000_000
long_notional = 10_000_000    # 100% gross long
short_notional = 5_000_000    # 50% gross short

LONG_INITIAL_MARGIN = 0.50    # Reg-T: borrow up to 50% of long purchase value
SHORT_INITIAL_MARGIN = 1.50   # Reg-T: full short value PLUS 50% extra collateral

required_margin = (long_notional * LONG_INITIAL_MARGIN
                    + short_notional * SHORT_INITIAL_MARGIN)
cushion = equity - required_margin   # negative means not fundable as-is
gross_leverage = (long_notional + short_notional) / equity

print(required_margin)            # 12,500,000 -- exceeds the 10,000,000 of equity
print(cushion)                    # -2,500,000: short of margin under standard Reg-T
print(round(gross_leverage, 2))   # 1.5x gross -- the headline number that hid this`,
    trap: `Sizing a long-short book off gross or net exposure alone and assuming the two legs finance symmetrically. The short leg's margin requirement (roughly 150% of notional) is three times as capital-hungry per dollar as the long leg's (roughly 50%), so a book that looks comfortably within a gross exposure limit can still be unfundable, or force unplanned deleveraging exactly when short positions are largest -- often during the volatile periods a short book is meant to hedge.`,
    followUp: `Your prime broker offers portfolio margining instead of standard Reg-T, which nets correlated long/short pairs against each other for a much lower requirement. What does that change about how aggressively you can size a market-neutral long-short book, and what new risk does relying on portfolio margin introduce?`,
  },
  {
    id: "qr-portfolio-20260912-cardinality-constraint",
    module: "portfolio",
    title: "Cardinality constraints: capping the number of names",
    difficulty: "hard",
    question: `Compliance or operational limits require your book to hold no more than 50 names at once, but your mean-variance optimizer naturally wants to spread risk across several hundred. Why does adding "hold at most K names" break the clean convex optimization you had, and what do practitioners actually do about it?`,
    thinking: `A plain mean-variance or minimum-variance problem with budget and box constraints is a convex quadratic program -- efficiently and exactly solvable, with a unique global optimum. A cardinality constraint, at most K of the N weights may be nonzero, introduces a combinatorial, discrete choice: for each name, an in-or-out decision, which turns the problem into a mixed-integer quadratic program. That class is NP-hard in general, and the feasible set is no longer convex -- it is a union of many lower-dimensional convex pieces, one per possible subset of K names -- so there is no guarantee of finding, or even efficiently verifying, the true global optimum past small N and K. Practitioners rarely solve the exact combinatorial problem at production scale. Instead: relax to an L1 penalty on the weights, which encourages sparsity continuously and keeps the problem convex, tuning the penalty strength until the solution happens to land near K nonzero names; or run a two-stage heuristic -- rank candidates by a cheap proxy for standalone attractiveness, pre-select the top K by that proxy, and only then optimize smoothly within that fixed, already-small universe; or use a greedy add-drop local search that is not provably optimal but usually good enough given how noisy the return and risk inputs already are. The pragmatic point worth saying out loud: chasing the exact combinatorial optimum on inputs this noisy rarely earns its computational cost over a good heuristic.`,
    answer: `A budget-and-box-constrained mean-variance problem is a convex QP with a unique, efficiently-found optimum. Adding "at most K nonzero weights" makes the choice of WHICH names to hold discrete and combinatorial -- a mixed-integer QP that is NP-hard and no longer convex, so an exact global solve becomes impractical past small N and K. In practice: relax to an L1 penalty that encourages sparsity while staying convex and tune it to roughly hit K names, or pre-select a candidate set of K names by a cheap attractiveness proxy and optimize smoothly within that fixed set, or use a greedy add-drop heuristic -- given how noisy the inputs already are, an exact combinatorial solve rarely earns its cost.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n, k = 500, 50
alpha = rng.normal(0.0, 0.02, n)          # noisy expected-return proxy per name
risk_proxy = rng.uniform(0.15, 0.45, n)   # annualized vol per name

# HEURISTIC 1: pre-select top-K by a risk-adjusted attractiveness score,
# THEN optimize (equal-risk-weight here) only within that fixed subset --
# cheap, and the discrete choice is made once, up front, not inside the QP
score = alpha / risk_proxy
top_k_idx = np.argsort(-score)[:k]
inv_vol = 1.0 / risk_proxy[top_k_idx]
weights_topk = np.zeros(n)
weights_topk[top_k_idx] = inv_vol / inv_vol.sum()
print("names held:", (weights_topk != 0).sum())

# HEURISTIC 2: L1 (soft-thresholding) shrinkage toward zero -- stays convex,
# tune LAMBDA until roughly K names survive, no combinatorial search needed
LAMBDA = 0.008
shrunk = np.sign(alpha) * np.maximum(np.abs(alpha) - LAMBDA, 0.0)   # soft threshold
weights_l1 = shrunk / np.abs(shrunk).sum() if shrunk.any() else shrunk
print("names held after L1 shrink:", (weights_l1 != 0).sum())
# raise/lower LAMBDA and re-run until this count lands near the target K`,
    trap: `Believing that simply taking the unconstrained optimizer's top-K largest-magnitude weights and renormalizing satisfies the cardinality constraint about as well as solving it properly. Truncating an unconstrained solution ignores how the DROPPED names were hedging or diversifying the kept ones -- the truncated, renormalized portfolio's actual risk profile can differ substantially from what the optimizer intended, because the covariance structure among the kept 50 was optimized assuming the other 450 were also there to lean on.`,
    followUp: `Your L1-shrinkage heuristic lands on exactly 50 names today, but tomorrow's re-optimization drops 8 of them and adds 8 new ones even though the underlying signal barely moved. What does that sensitivity tell you about combining a cardinality constraint with the turnover-control tools from earlier in this module?`,
  },
  {
    id: "qr-portfolio-20260913-tangency-portfolio",
    module: "portfolio",
    title: "Why maximizing Sharpe and minimizing variance for a target return land on the same weights",
    difficulty: "core",
    question: `Your optimizer has two modes: "maximize Sharpe ratio" and "minimize variance subject to a target expected return." A junior researcher is surprised that for every choice of target return, the minimum-variance solution turns out to be just a rescaled (leveraged up or down) version of the single portfolio that maximizes Sharpe. Why is that true, and what does it tell you about what the optimizer is actually doing?`,
    thinking: `Picture the mean-variance frontier with a risk-free asset available. Combining cash with any fixed mix of risky assets traces a straight line from the risk-free rate through that mix's risk/return point -- and the SLOPE of that line is exactly the Sharpe ratio of the risky mix. Only one risky mix maximizes that slope: the point where the line is tangent to the risky-only efficient frontier. Every other risky mix, blended with more or less cash, produces a line with a strictly lower slope, so it's dominated at every level of risk. That means there is exactly one risky-asset MIX that's ever optimal -- the tangency portfolio -- and every mean-variance-efficient portfolio at any target risk or return is just that same mix scaled by leverage, never a different set of relative weights. This is the two-fund separation theorem, and it tells you something diagnostic: an unconstrained optimizer retargeted to a different vol should only rescale, never reshuffle, your relative bets -- if the ratios between positions change as you retarget, some binding constraint elsewhere, not the mean-variance math, is doing that.`,
    answer: `With a risk-free asset available, every mean-variance-efficient portfolio is just a mix of cash and one specific risky portfolio -- the tangency portfolio, where the line from the risk-free rate is tangent to the risky-only frontier -- because any other risky mix blended with cash produces a strictly lower-slope (lower Sharpe) line at every risk level. That's the two-fund separation theorem: maximizing Sharpe and minimizing variance for a target return solve for the same relative risky weights, differing only in how much leverage or cash sits on top. If retargeting your vol changes the RATIOS between positions rather than just the scale, some constraint in the optimizer, not the underlying math, is responsible.`,
    python: `import numpy as np

mu = np.array([0.08, 0.05, 0.12])          # expected excess returns
cov = np.array([
    [0.04, 0.01, 0.02],
    [0.01, 0.03, 0.01],
    [0.02, 0.01, 0.05],
])

# closed-form tangency weights (unconstrained, up to scale): w ~ Sigma^-1 mu
raw = np.linalg.solve(cov, mu)
tangency = raw / raw.sum()          # normalize to a fully-invested mix

def scale_to_target_vol(weights: np.ndarray, target_vol: float) -> np.ndarray:
    port_vol = np.sqrt(weights @ cov @ weights)
    return weights * (target_vol / port_vol)   # pure leverage, same RATIOS

low_vol = scale_to_target_vol(tangency, 0.05)
high_vol = scale_to_target_vol(tangency, 0.15)

# the ratio between any two positions is identical at every vol target --
# only overall leverage differs, confirming two-fund separation
print(np.round(low_vol / low_vol.sum(), 3))
print(np.round(high_vol / high_vol.sum(), 3))   # same normalized weights`,
    trap: `Concluding that a real production optimizer's output should also be leverage-invariant in its ratios. It won't be, the instant you add a long-only constraint, position caps, sector limits, or a borrow cost -- two-fund separation is a property of the UNCONSTRAINED mean-variance problem with a risk-free asset, and every one of those real-world constraints breaks the clean geometry that makes it hold.`,
    followUp: `You add a long-only constraint and now retargeting vol from 5% to 15% DOES change the ratios between positions. Is that a bug in the optimizer, or exactly the expected behavior once a constraint is binding?`,
  },
  {
    id: "qr-portfolio-20260914-multi-asset-kelly-covariance",
    module: "portfolio",
    title: "Multi-asset Kelly sizing: why correlated bets need the covariance matrix, not just each strategy's own Sharpe",
    difficulty: "core",
    question: `You've sized a single strategy using fractional Kelly based on its own mean and variance. Now you're running three correlated strategies at once and want Kelly-optimal sizing for the BOOK, not each one in isolation. Can you just apply each strategy's own single-asset Kelly fraction independently and run them side by side?`,
    thinking: `Single-asset Kelly f-star = mu / sigma^2 is the special case of a general result: for a vector of correlated bets, the Kelly-optimal weight vector is f-star = Sigma inverse times mu, where Sigma is the full covariance matrix and mu is the vector of expected returns -- the inverse covariance matrix is doing real work here, not just scaling each position by its own variance, because it accounts for how much of each strategy's risk is already being carried by the others. Sizing each strategy independently by its own single-asset Kelly and running them side by side implicitly assumes zero correlation between them; when strategies are positively correlated, that overstates the book's true diversification and over-levers the combined portfolio relative to what the joint formula would prescribe, because it double-counts the shared risk each strategy is separately exposed to. This is the same intuition as mean-variance portfolio construction -- Kelly sizing IS a mean-variance-optimal solution for a specific utility function (log utility), so it inherits exactly the same need for the full covariance matrix that a Markowitz optimizer does.`,
    answer: `No -- independently applying each strategy's own single-asset Kelly ignores their correlation and over-levers the combined book, because it implicitly assumes zero correlation. The correct multi-asset Kelly weight vector is f-star = Sigma inverse times mu (inverse covariance matrix times the expected-return vector), which is the same object a mean-variance optimizer would produce, since Kelly sizing is itself the log-utility-optimal solution to that same problem. In practice, apply a fractional multiplier (half-Kelly or less) to f-star for the same overfitting and parameter-uncertainty reasons you'd fractional-Kelly a single strategy.`,
    python: `import numpy as np

mu = np.array([0.08, 0.05, 0.06])       # annualized expected excess return per strategy
vol = np.array([0.15, 0.10, 0.12])      # annualized volatility per strategy
corr = np.array([
    [1.00, 0.40, 0.30],
    [0.40, 1.00, 0.25],
    [0.30, 0.25, 1.00],
])
cov = np.outer(vol, vol) * corr

kelly_full = np.linalg.solve(cov, mu)   # Sigma^-1 @ mu, via solve rather than an explicit inverse
kelly_naive = mu / vol**2               # wrong for correlated bets: ignores off-diagonal covariance

print("multi-asset Kelly weights:", kelly_full.round(2))
print("naive single-asset Kelly: ", kelly_naive.round(2))
# the naive version overstates total sizing whenever the strategies
# are positively correlated, since it never nets out shared risk`,
    trap: `Running np.linalg.inv(cov) @ mu on a covariance matrix estimated from a short or highly correlated strategy history. A near-singular covariance matrix (common with few strategies and high pairwise correlation) makes the inverse wildly unstable -- prefer np.linalg.solve over an explicit inverse, and consider shrinking the covariance matrix the same way you would for a mean-variance portfolio.`,
    followUp: `Two of your three strategies are 90% correlated with each other. What does the Sigma-inverse-times-mu formula actually do to their weights relative to treating them independently, and why does that make intuitive sense?`,
  },
  {
    id: "qr-portfolio-20260915-correlation-breakdown-crises",
    module: "portfolio",
    title: "Correlation breakdown in crises: why a calm-period covariance matrix underestimates crash risk",
    difficulty: "core",
    question: `Your risk model estimates the covariance matrix from the trailing 2 years of daily returns, which happen to have been unusually calm. A colleague argues the portfolio is well-diversified because average pairwise correlation in that window is only 0.15. Why might that number be dangerously misleading for tail risk specifically?`,
    thinking: `Internalize that correlation is not a fixed physical constant of a pair of assets -- it's a regime-dependent statistic, and equity correlations are well-documented to rise sharply during market stress ("correlations go to 1 in a crash"), driven by common factors like liquidity spirals, forced deleveraging, and a flight to a small set of safe assets that dominate everything else during panics. A covariance matrix estimated over a calm window captures the calm-window correlation structure and nothing else -- it has no mechanism to anticipate a regime shift, because it's a backward-looking sample statistic, not a forward-looking model of how correlations behave conditional on a large market move. So a portfolio that looks diversified (low average correlation, spread bets) can behave, in a real crash, much more like a single concentrated bet than the risk model implied -- the diversification benefit the optimizer "bought" evaporates exactly when you need it most.`,
    answer: `Correlation is regime-dependent, not fixed, and equity correlations are well-documented to rise sharply during market stress as common factors (liquidity, forced deleveraging, flight-to-quality) dominate idiosyncratic drivers. A covariance matrix estimated purely from a calm window has no way to anticipate that shift, so a portfolio that looks diversified under 0.15 average correlation can behave far more like a single concentrated bet exactly when a tail event hits -- the diversification the risk model priced in is precisely what disappears during a crash. Stress-test with crisis-period correlations or a regime-conditional covariance estimate, not just the trailing sample.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(7)

# calm regime: low correlation between two "diversified" return streams
calm_corr = 0.15
calm = rng.multivariate_normal([0, 0], [[1, calm_corr], [calm_corr, 1]], size=500)

# crisis regime: same marginal vols, correlation spikes toward 1
crisis_corr = 0.85
crisis = rng.multivariate_normal([0, 0], [[1, crisis_corr], [crisis_corr, 1]], size=20)

calm_df = pd.DataFrame(calm, columns=["asset_a", "asset_b"])
crisis_df = pd.DataFrame(crisis, columns=["asset_a", "asset_b"])

print(round(calm_df.corr().iloc[0, 1], 2))    # ~0.15 -- what the risk model saw
print(round(crisis_df.corr().iloc[0, 1], 2))  # ~0.85 -- what actually happened in the tail

# portfolio vol computed with the calm-period matrix UNDERSTATES the vol
# realized during the 20-day crisis window, even with identical weights
w = np.array([0.5, 0.5])
calm_cov = calm_df.cov().values
crisis_cov = crisis_df.cov().values
print(round(np.sqrt(w @ calm_cov @ w), 3), round(np.sqrt(w @ crisis_cov @ w), 3))`,
    trap: `Treating a low measured correlation as proof of genuine diversification without asking over what regime it was measured. Backtesting risk purely on trailing sample covariance systematically understates tail risk, because the sample window is disproportionately likely to be a calm period (crises are rare by definition) relative to how much risk they actually contribute.`,
    followUp: `How would you build a covariance estimate that's less blind to this -- blending in a crisis-period sample, using a factor model with regime-switching, or something else -- and what's the cost of each approach?`,
  },
  {
    id: "qr-portfolio-20260916-nonzero-factor-tilt",
    module: "portfolio",
    title: "Targeting a deliberate factor tilt instead of full neutralization",
    difficulty: "core",
    question: `Your alpha signal has a natural positive correlation with the momentum factor, and the desk wants to keep a modest, deliberate momentum tilt rather than neutralizing it away entirely. How do you set that up in the optimizer, as opposed to the usual "constrain this exposure to zero"?`,
    thinking: `A full neutralization constraint is just an equality constraint pinning a factor exposure to exactly zero: w'B_momentum = 0, where B_momentum is each stock's momentum loading. Wanting a deliberate nonzero tilt is the same mechanism with a different right-hand side: w'B_momentum = target, for some target you choose rather than zero. The interesting part is choosing that target sensibly rather than arbitrarily. One approach: size it relative to the factor's own historical volatility, e.g. target a momentum beta that contributes some acceptable fraction of your total risk budget, so the tilt scales sensibly if the factor's volatility regime changes. Another: size it as a fraction of what the alpha signal would produce completely unconstrained, so you're deliberately keeping "some but not all" of the natural exposure rather than picking a number with no reference point. Either way, this stays a LINEAR equality constraint exactly like neutralization -- you haven't added anything the optimizer can't solve -- you've just moved the target off zero, and you should still cap it (an inequality band) so a regime shift in the signal's natural correlation doesn't silently blow the tilt past what was intended.`,
    answer: `Replace the zero-exposure equality constraint with a nonzero-target one: w'B_momentum = target instead of w'B_momentum = 0. It's the identical linear constraint mechanism as neutralization, just with the right-hand side moved off zero. Size the target with a reference point -- a fraction of the factor's risk contribution, or a fraction of the unconstrained signal's natural exposure -- rather than picking an arbitrary number, and wrap it in an inequality band so a shift in the signal's natural correlation with the factor can't silently drift the realized tilt away from what was intended.`,
    python: `import numpy as np
from scipy.optimize import minimize

n = 4
alpha = np.array([0.08, -0.02, 0.05, 0.01])       # expected returns
cov = np.diag([0.04, 0.03, 0.05, 0.02])           # simplified diagonal covariance
mom_loading = np.array([1.2, -0.5, 0.8, 0.1])     # each name's momentum factor beta

risk_aversion = 5.0

def neg_utility(w):
    return -(w @ alpha - 0.5 * risk_aversion * w @ cov @ w)

# a DELIBERATE tilt target instead of the usual zero-exposure neutralization
target_momentum_exposure = 0.15   # chosen relative to, e.g., the factor's own vol

constraints = [
    {"type": "eq", "fun": lambda w: w.sum() - 1.0},                       # fully invested
    {"type": "eq", "fun": lambda w: w @ mom_loading - target_momentum_exposure},
]
w0 = np.full(n, 1.0 / n)
result = minimize(neg_utility, w0, constraints=constraints)
weights = result.x

realized_tilt = weights @ mom_loading
assert abs(realized_tilt - target_momentum_exposure) < 1e-6`,
    trap: `Setting the target once and never revisiting it. If the alpha signal's natural correlation with momentum drifts over time (the signal's construction or the market regime changes), a fixed absolute target that was "modest" when set can become a much larger fraction of a shrunk risk budget, or the constraint can start fighting the optimizer's other constraints in ways that weren't true when it was calibrated.`,
    followUp: `The desk also wants a hard cap that the tilt never exceeds even if the equality target is loosened to a range. How do you express "somewhere between 0.05 and 0.20 momentum exposure" instead of a pinned target, and does that change how the optimizer's solution behaves at the boundary versus in the interior?`,
  },
  {
    id: "qr-portfolio-20260917-sector-neutral-optimizer",
    module: "portfolio",
    title: "Enforcing sector dollar-neutrality inside the optimizer, not after",
    difficulty: "core",
    question: `Your long-short portfolio is supposed to be sector neutral -- each sector's long dollar exposure roughly equal to its short dollar exposure. You currently run an unconstrained mean-variance optimization and then manually true up each sector's net exposure afterward by scaling that sector's positions. Why does that after-the-fact fix leave something on the table, or worse undo the optimizer's work, and how would you build the constraint into the optimization itself instead?`,
    thinking: `The optimizer picks weights to trade off expected return against risk across ALL positions jointly, using the full covariance matrix, which encodes how sectors co-move with each other. Scaling one sector's positions after the fact to force it to net zero is not re-solving that joint problem under a new constraint -- it's perturbing the already-computed solution without letting the optimizer respond anywhere else. Every other position's allocation was optimal relative to the UNCONSTRAINED sector exposure that existed before your adjustment; once you change one sector, the risk and return tradeoffs the optimizer worked out for every other name are now stale. The correct fix is to add the sector-neutrality rule as a linear equality constraint (sum of weights within each sector equals zero, or lies within a small band) directly inside the quadratic program, so the optimizer redistributes weight across every name and every sector simultaneously, subject to the constraint holding everywhere at once.`,
    answer: `Scaling positions within a sector after the optimizer has already run doesn't re-optimize anything -- it perturbs the solution away from the jointly optimal point without letting the optimizer compensate elsewhere, so the risk/return tradeoff it worked out for every other position is now stale relative to the adjusted portfolio. The fix is a linear equality constraint added directly to the quadratic program -- sum of weights within each sector equals zero (or lies within a small tolerance band) -- solved jointly with the objective, so the optimizer redistributes weight across every name and sector simultaneously under the constraint, rather than truing up one sector in isolation afterward.`,
    python: `import numpy as np
from scipy.optimize import minimize, LinearConstraint

rng = np.random.default_rng(0)
n = 6
sector = np.array([0, 0, 0, 1, 1, 1])   # two sectors, 3 names each
expected_ret = rng.normal(0.001, 0.002, n)
cov = np.eye(n) * 0.0004 + 0.0001   # toy covariance with some co-movement

def neg_utility(w, risk_aversion=5.0):
    return -(w @ expected_ret - risk_aversion * w @ cov @ w)

# one linear equality row PER SECTOR: sum of weights in that sector == 0,
# baked into the optimizer's constraint set, not applied after solving
sector_matrix = np.array([(sector == s).astype(float) for s in np.unique(sector)])
sector_neutral = LinearConstraint(sector_matrix, lb=0.0, ub=0.0)
gross_cap = LinearConstraint(np.eye(n), lb=-0.3, ub=0.3)   # per-name cap

result = minimize(
    neg_utility, x0=np.zeros(n), constraints=[sector_neutral, gross_cap], method="SLSQP"
)
w = result.x
print(np.round(w, 4))
print(sector_matrix @ w)   # both sector sums are ~0 by construction, not by truing up after`,
    trap: `Believing that scaling a sector's positions to net zero afterward is equivalent to solving the constrained problem, because the resulting exposures LOOK the same -- both are sector-neutral. They aren't equivalent: the jointly constrained optimum reallocates risk budget across every other sector too, which a post-hoc scale of only the violating sector never does.`,
    followUp: `What happens to this constraint if a stock's sector classification changes mid-quarter, a GICS reclassification, while your positions and the optimizer's sector matrix haven't been updated yet?`,
  },
  {
    id: "qr-portfolio-20260918-ledoit-wolf-shrinkage",
    module: "portfolio",
    title: "Ledoit-Wolf shrinkage for a noisy sample covariance matrix",
    difficulty: "hard",
    question: `You estimate a 500-stock covariance matrix from 2 years of daily returns -- about 500 observations for 500 assets. Your mean-variance optimizer produces wild, concentrated weights that look like they're exploiting estimation noise rather than real risk structure. What's going wrong numerically, and how does shrinkage address it?`,
    thinking: `Count degrees of freedom the way the optimizer effectively does: with p=500 assets and n=500 observations, you're estimating on the order of p(p+1)/2, over 125,000, distinct covariance entries from only 500 return vectors -- badly underdetermined, and the sample covariance matrix is at best barely full rank, often numerically close to singular. An optimizer inverts this matrix (or solves an equivalent linear system), and inverting a near-singular matrix amplifies its smallest, noisiest eigenvalues enormously -- the resulting weights aren't expressing a real view on risk, they're expressing extreme confidence in directions where the sample matrix happens to have the least genuine information. Ledoit-Wolf shrinkage blends the noisy sample covariance matrix with a simpler, well-conditioned target -- often a scaled identity or a constant-correlation matrix -- using a data-driven shrinkage intensity that trades off the sample matrix's unbiasedness against the target's stability. The result damps the extreme eigenvalues, so its inverse doesn't blow up, and the optimizer stops overreacting to noise.`,
    answer: `With p=500 assets and n=500 observations you're estimating over 125,000 covariance entries from 500 data points -- the sample covariance matrix is nearly singular, and the optimizer's matrix inversion massively amplifies its smallest, noisiest eigenvalues into extreme weights that reflect estimation error, not real risk. Ledoit-Wolf shrinkage blends the sample covariance toward a well-conditioned target (like a scaled identity or constant-correlation structure) using an analytically-derived optimal shrinkage intensity, which damps those noisy small eigenvalues and produces a matrix whose inverse -- and the resulting optimized weights -- is far more stable.`,
    python: `import numpy as np
from sklearn.covariance import LedoitWolf

rng = np.random.default_rng(0)
n_obs, n_assets = 500, 500
returns = rng.normal(0, 0.01, size=(n_obs, n_assets))   # p ~ n: exactly the danger zone

sample_cov = np.cov(returns, rowvar=False)
# condition number = ratio of largest to smallest eigenvalue -- huge means
# "invert me and I'll amplify noise enormously"
sample_cond = np.linalg.cond(sample_cov)

lw = LedoitWolf().fit(returns)
shrunk_cov = lw.covariance_
shrunk_cond = np.linalg.cond(shrunk_cov)

print(round(sample_cond, 1), round(shrunk_cond, 1))   # shrunk is dramatically smaller
print(round(lw.shrinkage_, 4))   # the data-driven blend weight toward the target`,
    trap: `Treating a wild, concentrated optimizer output as evidence of a genuine, exploitable risk-structure insight rather than a numerical symptom. When p is close to n, extreme optimized weights are a near-universal artifact of covariance estimation noise, not a signal the optimizer has found something real -- the fix is in the covariance estimate, not in adding ad hoc position caps to paper over it.`,
    followUp: `Shrinking toward a scaled-identity target assumes, at the shrinkage limit, that all assets are uncorrelated with equal variance. Why might a constant-correlation target be a more sensible shrinkage anchor for a broad equity universe than identity, given what you actually know about how stocks co-move?`,
  },
  {
    id: "qr-portfolio-20260919-trade-netting",
    module: "portfolio",
    title: "Netting offsetting trades from independent signals before execution",
    difficulty: "core",
    question: `Your book runs two independent signals, each producing its own target weights. Combined, signal A wants to buy 200bp of AAPL while signal B, independently, wants to sell 150bp of AAPL. If you send each signal's trades to execution separately, what goes wrong, and how should target weights actually reach the trading desk?`,
    thinking: `Think about what happens physically if each signal's desired trade is executed independently: you'd pay the spread and impact to BUY 200bp of AAPL, and separately pay the spread and impact to SELL 150bp of AAPL, when the two signals' actual combined view is only a 50bp net buy. That's not two smaller correct trades, it's needlessly crossing the spread twice for no net portfolio benefit -- you've paid full transaction costs on 350bp of gross trading to achieve a 50bp position change. The fix is to combine signals into ONE target weight per name at the portfolio level BEFORE any trade list is generated, so offsetting views net out automatically, and only the net trade ever reaches the desk. This also means signal combination has to happen upstream of, not downstream of, position and order generation -- if each signal's execution is scheduled through a separate pipeline, netting has to be engineered in explicitly, it won't happen for free.`,
    answer: `Sending each signal's trades separately makes you buy AND sell the same name in the same window, paying transaction costs twice for a position change you could've achieved once -- 350bp of gross trading to realize a 50bp net move. Combine signals into a single target weight per name at the portfolio level first (e.g. a weighted sum or IC-weighted blend of each signal's desired weight), generate ONE trade list from current weight to that combined target, and only send the net trade to execution.`,
    python: `# each signal's own desired weight change for AAPL, independently
signal_a_target = 0.020    # wants +200bp
signal_b_target = -0.015   # wants -150bp

current_weight = 0.0

# WRONG: execute each signal's trade separately
trade_a = signal_a_target - current_weight     # +200bp buy order
trade_b = signal_b_target - current_weight     # -150bp sell order
gross_traded_wrong = abs(trade_a) + abs(trade_b)   # 350bp of gross trading

# RIGHT: combine to one target weight BEFORE generating any trade
combined_weight = signal_a_target + signal_b_target      # or IC-weighted blend
net_trade = combined_weight - current_weight              # +50bp, ONE order
gross_traded_right = abs(net_trade)

savings_bps = (gross_traded_wrong - gross_traded_right) * 10_000
print(round(savings_bps, 1))   # 300bp of avoided round-trip trading cost`,
    trap: `Running each signal through its own fully separate execution pipeline "for modularity," which feels clean architecturally but silently removes the netting opportunity -- the cost shows up as unexplained transaction-cost drag in live trading that never appeared in either signal's own backtest, because each backtest only ever saw its own trades in isolation.`,
    followUp: `Signal A trades daily and signal B trades monthly. Netting requires knowing both signals' target weights at the same rebalance moment -- what do you do on days when only A has a fresh signal and B's last target is now stale?`,
  },
  {
    id: "qr-portfolio-20260920-vol-targeting",
    module: "portfolio",
    title: "Volatility targeting: scaling gross exposure to hit a target annualized vol",
    difficulty: "core",
    question: `Your raw signal produces a portfolio with realized annualized volatility that swings between 8% and 22% across different market regimes. Risk wants a strategy that runs at a steady 10% target vol. How do you scale exposure to get there, and what's the danger of estimating the scaling factor from too short a lookback window?`,
    thinking: `The mechanism is simple in principle: scale the whole position vector by target_vol divided by a rolling estimate of realized vol, so higher recent vol shrinks gross exposure and lower recent vol grows it, keeping realized risk closer to the target through time. The subtlety is entirely in the lookback window choice, and it's a genuine bias-variance tradeoff: a short window reacts fast to regime changes but is itself noisy, so the scaling factor whipsaws day to day, adding real turnover and cost for no risk benefit; a long window is stable but reacts slowly, so it's still sized for the OLD regime exactly when a vol spike hits -- the classic failure mode is a strategy that de-levers only after the crash, using a stale pre-crash vol estimate right through the worst days, then holds the reduced size well after calm returns. There's no free lunch here, only a tradeoff to size deliberately, often by blending a fast and slow estimate.`,
    answer: `Scale the position vector each day by target_vol divided by a rolling realized-vol estimate, so exposure shrinks in high-vol regimes and grows in calm ones. A short lookback reacts fast but is noisy, adding whipsaw and turnover; a long lookback is stable but reacts slowly, so it's still sized for the old regime exactly when a vol spike hits -- it de-levers only after the damage, not before. A common fix is blending a fast and slow vol estimate rather than picking one window.`,
    python: `import pandas as pd
import numpy as np

TARGET_VOL = 0.10  # annualized

raw_returns = (weights.shift(1) * returns).sum(axis=1)  # pre-scaling P&L

# rolling realized vol, annualized -- the lookback IS the design choice
realized_vol_fast = raw_returns.rolling(20).std() * np.sqrt(252)
realized_vol_slow = raw_returns.rolling(120).std() * np.sqrt(252)

# blend fast and slow so a single noisy window doesn't drive the
# whole scaling factor
blended_vol = (realized_vol_fast + realized_vol_slow) / 2
scale = (TARGET_VOL / blended_vol).clip(upper=3.0)  # cap leverage sanity check

# lag the scale by one day too -- day t's position can only be sized
# using vol estimated from data available strictly before day t
scaled_weights = weights.mul(scale.shift(1), axis=0)`,
    trap: `Using an unlagged same-day vol estimate to scale that same day's position -- a second, subtler form of the lookahead bug, since the scaling factor for day t must be computable from information strictly before day t, exactly like the raw signal itself.`,
    followUp: `During a sudden vol spike, your fast-window scale factor cuts gross exposure by 60% within three days. Is that risk management working as intended, or could it itself create a procyclical feedback loop if many funds run similar vol-targeting rules simultaneously?`,
  },
  {
    id: "qr-portfolio-20260921-active-vs-total-weights",
    module: "portfolio",
    title: "Active weights vs total weights: what actually counts as a bet in a benchmark-relative book",
    difficulty: "warmup",
    question: `Your long-only portfolio holds 3% of NAV in a stock, and someone asks "what's your bet on this name?" The benchmark also holds 2.5% in that same stock. Is 3% the right number to report as your bet size, and if not, why does it matter for how you think about risk?`,
    thinking: `For a long-only portfolio managed against a benchmark, the number that actually represents a directional VIEW is the ACTIVE weight -- portfolio weight minus benchmark weight -- not the raw total weight, because a big chunk of that 3% is just benchmark-tracking exposure you'd hold even with zero conviction. Here the active weight is only 0.5%, a fairly small bet, even though the raw 3% total weight looks large in isolation; conversely a stock the benchmark weights at 4% that you hold at only 1% is actually a big UNDERWEIGHT bet (active weight -3%) even though the raw total weight looks small and easy to overlook. Reporting and risk-budgeting off raw weights instead of active weights systematically misjudges which positions are actually driving tracking error and which ones are just passive benchmark exposure along for the ride -- active weights are what should drive both your conviction-sizing conversation and your risk model's marginal contribution to tracking error, not to total portfolio vol.`,
    answer: `For a benchmark-relative long-only book, the real bet size is the active weight -- portfolio weight minus benchmark weight -- not the raw total weight. Here that's 3% minus 2.5%, a 0.5% active bet, much smaller than the raw number suggests; a name you hold underweight can look small in raw terms but be a large active bet in the other direction. Risk budgeting and conviction sizing should be driven by active weights, since that's what actually generates tracking error against the benchmark.`,
    python: `import pandas as pd

portfolio_wt = pd.Series({"AAPL": 0.03, "MSFT": 0.01, "NVDA": 0.05})
benchmark_wt = pd.Series({"AAPL": 0.025, "MSFT": 0.04, "NVDA": 0.02})

active_wt = portfolio_wt.sub(benchmark_wt, fill_value=0)
print(active_wt)
# AAPL: +0.005 -- small bet despite a "large" 3% raw position
# MSFT: -0.030 -- large UNDERWEIGHT bet despite a "small" 1% raw position
# NVDA: +0.030 -- large overweight bet, raw and active weight agree here

# ranking by raw weight vs by |active weight| tells a different story
# about which positions are actually driving risk
print("by raw weight:", portfolio_wt.abs().sort_values(ascending=False).index.tolist())
print("by active weight:", active_wt.abs().sort_values(ascending=False).index.tolist())`,
    trap: `Sizing risk limits or reporting conviction off raw portfolio weight in a benchmark-relative mandate. A position with a large raw weight but near-benchmark active weight isn't really a bet at all, while a small raw weight far from the benchmark weight can be your largest source of tracking error.`,
    followUp: `You're managing the book against tracking-error limits, not just total-vol limits. How does the marginal contribution to risk formula change when you swap in active weights for total weights?`,
  },
  {
    id: "qr-portfolio-20260923-days-to-liquidate-position-cap",
    module: "portfolio",
    title: "Liquidity-adjusted position sizing: capping by days-to-liquidate, not a flat ADV fraction",
    difficulty: "core",
    question: `Your optimizer currently caps every position at 10% of the stock's average daily volume (ADV). A PM points out this treats a mega-cap and a small-cap identically even though unwinding the mega-cap position takes half a day and the small-cap takes a week, at the same dollar size. How would you fix the constraint, and why does a flat ADV-fraction rule fail here?`,
    thinking: `A flat percent-of-ADV cap controls one thing directly -- how much of a single day's volume you'd represent if you traded the whole position at once -- but that's not actually the risk the PM cares about, which is how many days of NORMAL trading it would take to fully exit without moving the market, i.e. days-to-liquidate = position size / (participation rate x ADV). Two names can have the identical 10%-of-ADV dollar cap yet wildly different days-to-liquidate once you also account for the position's dollar size relative to that ADV in dollar terms, not share terms -- a low-priced, high-share-count small-cap can look fine on a raw ADV-fraction basis while representing many days of controlled unwind. The fix is to make the constraint about time-to-exit directly: cap position size such that days-to-liquidate stays under some threshold at a fixed max participation rate, which naturally produces smaller dollar caps for illiquid names without needing a separate market-cap bucket rule bolted on.`,
    answer: `A flat ADV-fraction cap controls same-day participation, not how long a full unwind actually takes. Replace it with a direct days-to-liquidate constraint: cap each position so that position_dollars / (max_participation_rate x ADV_dollars) stays under a threshold, say 3 days. This naturally scales dollar position limits down for illiquid names and up for liquid ones, which a single flat ADV percentage can't do because it only looks at one day's turnover, not the position size relative to it.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "symbol": ["MEGA", "SMALL"],
    "target_dollars": [50_000_000, 50_000_000],   # same dollar size
    "adv_dollars": [2_000_000_000, 8_000_000],     # very different liquidity
})

MAX_PARTICIPATION = 0.10   # willing to be at most 10% of a day's volume
MAX_DAYS_TO_LIQUIDATE = 3

positions["days_to_liquidate"] = (
    positions["target_dollars"] / (MAX_PARTICIPATION * positions["adv_dollars"])
)
print(positions[["symbol", "days_to_liquidate"]])
# MEGA: 0.25 days -- trivial to exit. SMALL: 62.5 days -- wildly over any sane cap

max_dollars = MAX_PARTICIPATION * positions["adv_dollars"] * MAX_DAYS_TO_LIQUIDATE
positions["capped_dollars"] = positions[["target_dollars"]].values.clip(max=max_dollars.values.reshape(-1, 1))
print(positions[["symbol", "capped_dollars"]])`,
    trap: `Setting one flat percent-of-ADV cap "for simplicity" and assuming it's automatically conservative for illiquid names too. It caps same-day participation identically across names regardless of position size relative to ADV, so a large position in a name with merely moderate ADV can sail under the percentage cap while still representing a multi-week unwind.`,
    followUp: `During a volatility spike, ADV itself often jumps up temporarily (more panic trading), which would mechanically loosen a days-to-liquidate cap based on trailing ADV right when liquidity is actually worst. How would you guard against sizing off a temporarily-inflated ADV number?`,
  },
  {
    id: "qr-portfolio-20260924-l1-l2-turnover-penalty",
    module: "portfolio",
    title: "L1 vs L2 turnover penalty in the optimizer objective",
    difficulty: "core",
    question: `Your optimizer's objective currently penalizes turnover with lambda * sum((w - w_prev)^2), an L2 penalty. A colleague suggests switching to lambda * sum(|w - w_prev|), an L1 penalty, arguing it will produce a "cleaner" set of trades. What actually changes about the resulting trade list, and which cost model does each penalty implicitly assume?`,
    thinking: `The shape of the penalty determines the shape of the trades it produces, not just their total size. An L2 penalty has a derivative proportional to the trade size itself, so it shrinks every position's trade a little rather than eliminating any of them -- you end up trading a small amount in nearly every name, which matches a cost model where marginal cost grows smoothly with trade size, like square-root market impact. An L1 penalty has a constant-magnitude derivative regardless of trade size, the same structure that produces sparsity in LASSO regression -- it drives many trades to exactly zero rather than shrinking all of them a little, leaving a smaller number of full-sized trades untouched. That matches a cost model with a meaningful fixed cost per name traded, like ticket fees or operational overhead, where you'd rather trade fewer names by a full amount than nudge everyone. So the choice isn't really about "cleaner," it's about which cost structure the fund actually faces.`,
    answer: `L2 shrinks every trade a little, since its penalty grows with trade size, matching a smooth impact cost like sqrt-impact. L1 tends to zero out many trades entirely and leaves a smaller number of full-sized ones untouched -- the same sparsity mechanism as LASSO. Pick L1 when there's a meaningful fixed cost per name traded; pick L2 when cost genuinely scales continuously with size and you'd rather spread small adjustments across the whole book.`,
    python: `import numpy as np
from scipy.optimize import minimize

w_prev = np.array([0.10, 0.05, -0.08, 0.02, -0.04])
target = np.array([0.12, -0.02, -0.05, 0.03, 0.01])   # unconstrained optimal weights
lam = 2.0

def l2_objective(w):
    tracking_error = np.sum((w - target) ** 2)
    turnover_penalty = lam * np.sum((w - w_prev) ** 2)
    return tracking_error + turnover_penalty

def l1_objective(w):
    tracking_error = np.sum((w - target) ** 2)
    turnover_penalty = lam * np.sum(np.abs(w - w_prev))
    return tracking_error + turnover_penalty

w_l2 = minimize(l2_objective, w_prev).x
w_l1 = minimize(l1_objective, w_prev).x

# L2 nudges every position a bit; L1 tends to leave several trades near-zero
print("L2 trades:", np.round(w_l2 - w_prev, 4))
print("L1 trades:", np.round(w_l1 - w_prev, 4))`,
    trap: `Picking L1 purely because "sparse trades sound efficient" without checking whether the fund's actual cost structure has a fixed per-name component. If costs really are smooth and convex in size, forcing sparsity with L1 can concentrate a big trade into one name where a smooth cost model would have preferred spreading it, actually raising realized impact cost.`,
    followUp: `Can you blend the two with an elastic-net-style penalty, alpha*L1 + (1-alpha)*L2, and if so, what does the alpha knob actually let a PM control operationally?`,
  },
  {
    id: "qr-portfolio-20260925-stoploss-path-dependency",
    module: "portfolio",
    title: "A portfolio stop-loss rule changes the shape of the return distribution, not just its tail",
    difficulty: "warmup",
    question: `A PM wants a simple portfolio-level rule: if the book is down 5% from its high-water mark, cut gross exposure in half until it recovers. Backtested, this improves the Sharpe and shrinks max drawdown. Before recommending it, what should you check about HOW the rule changes the return distribution, beyond just "it cuts losses"?`,
    thinking: `Notice first that this rule is PATH-DEPENDENT: whether it triggers on any given day depends on the entire sequence of past returns via the running high-water mark, not just today's return in isolation. That means the strategy-with-the-stop is not simply "the strategy minus its worst days" -- it is a genuinely different, nonlinear payoff, closer to a short position in volatility than to a return filter. Think through the two regimes separately. In a sustained, one-directional decline, cutting exposure at minus 5% is exactly what you want: it avoids compounding further losses at full size. In a sharp selloff-and-V-shaped-recovery, the same rule is actively harmful: it locks in the loss right at the bottom and then only participates in the rebound at half size, giving back exactly the recovery a full-size book would have captured. Because the effect is regime-conditional, a single backtested improvement number is not enough evidence -- it might just mean the historical sample happened to contain more sustained declines than sharp whipsaws, a fact about that specific path, not a property of the rule.`,
    answer: `The rule is path-dependent -- its trigger depends on the sequence of past returns via the high-water mark, not today's return alone -- so it's not "the same strategy minus some bad days," it's a genuinely different, nonlinear payoff. It helps in a sustained one-directional decline but actively hurts in a sharp selloff-and-V-shaped-recovery, locking in the loss at the bottom and then only capturing half the rebound. Because it's path-dependent, check its behavior separately in sustained-decline versus V-shaped-whipsaw historical windows rather than trusting one blended backtest number, which mostly reflects which regime happened to dominate the sample.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)

def apply_stoploss(rets: pd.Series, trigger: float = -0.05) -> pd.Series:
    equity, hwm, gross = 1.0, 1.0, 1.0
    out = []
    for r in rets:
        pnl = r * gross
        equity *= (1.0 + pnl)
        hwm = max(hwm, equity)
        dd = equity / hwm - 1.0
        gross = 0.5 if dd <= trigger else 1.0   # halve exposure once in drawdown
        out.append(pnl)
    return pd.Series(out, index=rets.index)

# scenario 1: a SUSTAINED decline -- the rule should help
decline = pd.Series(rng.normal(-0.006, 0.01, 40))
stopped_decline = apply_stoploss(decline)
print("sustained decline -- raw:", round((1 + decline).prod() - 1, 3),
      "stopped:", round((1 + stopped_decline).prod() - 1, 3))

# scenario 2: a sharp V-SHAPE -- drop then snap back -- the rule should hurt
v_shape = pd.Series(np.r_[rng.normal(-0.02, 0.005, 8), rng.normal(0.025, 0.005, 8)])
stopped_v = apply_stoploss(v_shape)
print("V-shaped selloff+recovery -- raw:", round((1 + v_shape).prod() - 1, 3),
      "stopped:", round((1 + stopped_v).prod() - 1, 3))
# same rule, opposite verdict depending purely on the PATH shape`,
    trap: `Reporting only the full-sample Sharpe and max-drawdown improvement without decomposing by regime. A historical sample dominated by sustained declines (or dominated by V-shapes) will make the rule look uniformly good or uniformly bad, when its true behavior is regime-conditional and the historical mix of regimes is not evidence about what the strategy will actually face live.`,
    followUp: `Why 5% and not 4% or 7%? How would you redesign the evaluation so a single overfit threshold can't sneak an in-sample-lucky parameter into a rule that sounds principled on its face?`,
  },
  {
    id: "qr-portfolio-20260926-factor-mimicking-portfolio",
    module: "portfolio",
    title: "Factor-mimicking portfolios: isolating exposure to one factor",
    difficulty: "core",
    question: `You run a cross-sectional regression of stock returns on momentum, value, and size characteristics each month, and get back a monthly momentum coefficient -- "the momentum factor's return." Your PM wants an actual tradable portfolio whose realized returns track that factor cleanly, not just a number that falls out of a regression. How do you build it?`,
    thinking: `Separate two things that are easy to conflate: the regression coefficient is a NUMBER computed after the fact from realized returns and characteristics -- you cannot phone your broker and buy "the coefficient." A factor-mimicking portfolio is instead a specific set of PORTFOLIO WEIGHTS, fixed at the start of each period, such that if you had actually held those weights, your realized return would equal that regression coefficient by construction. Because a cross-sectional OLS regression's coefficients are literally a linear combination of the return vector (the standard normal-equations result, beta-hat equals a fixed weight matrix times the returns), the momentum coefficient's corresponding row of that weight matrix IS the momentum-mimicking portfolio -- this is linear algebra, not a design choice you get to make. In practice, most desks trade a simplified proxy instead of the exact regression weights: a dollar-neutral long-short decile spread (long the top momentum decile, short the bottom), which sacrifices some statistical purity relative to the exact OLS weights for lower turnover, easier borrow, and a portfolio a PM can actually reason about.`,
    answer: `The regression coefficient is just a number computed after the fact; a factor-mimicking portfolio is the specific weight vector that would have realized that same return if held from the start of the period. Because OLS coefficients are a fixed linear combination of the return vector, the exact mimicking weights are literally a row of the regression's normal-equations weight matrix (built from the characteristic matrix, computed once per date from data known at the start of the period) -- not something you tune, it falls out of the regression math. In practice most desks trade a simpler proxy instead: a dollar-neutral long-short decile spread, long the top-decile names and short the bottom decile on that characteristic, rebalanced each period.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "ticker":   ["A", "B", "C", "D", "E", "F"],
    "momentum": [1.8, 0.9, -0.2, -1.1, 0.3, -0.6],   # cross-sectional z-scored characteristic
    "ret_fwd":  [0.04, 0.02, -0.01, -0.03, 0.01, -0.005],  # NEXT period's realized return (label)
})

X = df[["momentum"]].assign(const=1.0).to_numpy()   # characteristic + intercept control
y = df["ret_fwd"].to_numpy()

# the mimicking weight vector IS a row of (X'X)^-1 X' -- not chosen, just linear algebra
weight_matrix = np.linalg.pinv(X)          # shape: (2, n_stocks)
mimic_weights = weight_matrix[0]           # the row corresponding to the momentum column

coef_momentum = mimic_weights @ y          # reproduces the OLS coefficient exactly
print(round(coef_momentum, 5))

# the simplified, commonly TRADED proxy instead: dollar-neutral decile spread
ranked = df.sort_values("momentum")
short_leg = ranked.iloc[:2]["ticker"].tolist()   # bottom decile-ish
long_leg = ranked.iloc[-2:]["ticker"].tolist()   # top decile-ish
print("long:", long_leg, "short:", short_leg)`,
    trap: `Assuming the monthly regression coefficient IS the return you personally earned by having exposure to momentum that month. You only earn something close to that number if you actually held the specific weight vector the regression implies, rebalanced every single period -- skip a rebalance, or trade the simplified decile-spread proxy instead of the exact weights, and your realized return diverges from the "factor return" quoted in the regression output.`,
    followUp: `You now want to combine factor-mimicking portfolios for momentum, value, and size into one multi-factor book. The pinv-based weights are not long-only and don't sum to a fixed gross exposure by default -- how do you reconcile that with a hard gross exposure cap the PM has set for the whole book?`,
  },
  {
    id: "qr-portfolio-20260927-portfolio-vol-quadratic-form",
    module: "portfolio",
    title: "Portfolio volatility as w' Sigma w, and why you can't just weight-average the individual vols",
    difficulty: "warmup",
    question: `Given a vector of position weights and a covariance matrix of asset returns, how do you compute the portfolio's volatility? Why can't you just take a weighted average of each position's own volatility?`,
    thinking: `Start from what portfolio variance actually sums over: not just each asset's own variance, but every PAIR of assets' covariance, because the portfolio return each period is the weighted sum of individual returns, and variance of a sum is not the sum of variances unless everything is uncorrelated. Written out, portfolio variance is w transpose Sigma w -- a quadratic form -- which expands into two kinds of terms: each weight squared times its own asset's variance (the diagonal of Sigma), plus, for every pair of distinct assets, twice their weights' product times their covariance (the off-diagonal entries). A weighted AVERAGE of individual vols throws away every one of those off-diagonal cross terms entirely, which is exactly the piece that determines whether a portfolio benefits from diversification (positive weights, imperfectly correlated assets: portfolio vol ends up LOWER than the weighted-average vol) or is riskier than that naive average suggests (a hedge book where you're short a highly-correlated pair, and their comovement makes the combination volatile in ways a simple average would never reveal). The covariance matrix is where all of a portfolio's diversification benefit -- or hidden concentration risk -- actually lives.`,
    answer: `Portfolio variance is the quadratic form w transpose Sigma w, where w is the weight vector and Sigma the covariance matrix; portfolio volatility is the square root of that. Expanding it shows why a weighted average of individual vols is wrong: the quadratic form includes every pairwise covariance term (off-diagonal entries of Sigma), not just each asset's own variance (the diagonal) -- and those cross terms are exactly what determines whether combining positions diversifies risk away or compounds it, information a simple weighted average discards completely.`,
    python: `import numpy as np

# w: 1-D array of position weights (can be long/short, doesn't
# need to sum to 1 for a dollar-neutral book).
# cov: N x N annualized covariance matrix of asset returns.

def portfolio_vol(w, cov):
    variance = w @ cov @ w     # the quadratic form w' Sigma w
    return np.sqrt(variance)

# Toy example: two assets, equal weight, moderately correlated.
w = np.array([0.5, 0.5])
vols = np.array([0.20, 0.30])          # 20% and 30% annualized vol
corr = 0.3
cov = np.array([
    [vols[0]**2,              corr * vols[0] * vols[1]],
    [corr * vols[0] * vols[1], vols[1]**2],
])

port_vol = portfolio_vol(w, cov)                  # ~0.204
naive_avg_vol = (w * vols).sum()                  # 0.25 -- WRONG

# The gap between them IS the diversification benefit: the true
# quadratic-form vol is lower than the naive weighted average
# because the assets aren't perfectly correlated (corr < 1).
# Flip the sign of one weight (a hedge book, short one leg) and
# rerun -- now the cross term flips sign too, and the true vol
# can end up HIGHER than either naive calculation suggests.
w_hedge = np.array([1.0, -1.0])
hedge_vol = portfolio_vol(w_hedge, cov)`,
    trap: `Using a weighted average of individual vols as a quick sanity-check number and treating it as roughly right. It is only exactly right in the special case of perfectly correlated assets (corr = 1); for anything less than perfect correlation it OVERSTATES true portfolio vol for a long-only book (missing the diversification benefit) and can badly UNDERSTATE it for a book with offsetting long/short positions in correlated names, which is the more dangerous direction to be wrong in.`,
    followUp: `You want to know which position is contributing the most to total portfolio risk, not just the total number. What's the formula for one position's marginal contribution to risk, and how does it relate to the w' Sigma w you just computed? (Marginal contribution to risk for position i is w_i times (Sigma w)_i divided by portfolio vol -- the derivative of portfolio vol with respect to that position's weight; summing all positions' contributions exactly reconstructs total portfolio vol, since the quadratic form is linear-homogeneous of degree one in vol terms.)`,
  },
  {
    id: "qr-portfolio-20260928-turnover-budget-partial-rebalance",
    module: "portfolio",
    title: "Partial rebalancing toward target weights under a turnover budget",
    difficulty: "core",
    question: `Your optimizer outputs a new target weight vector every day, but your desk caps turnover at 5% of gross notional per day for cost reasons. Today's target weights imply 12% turnover from your current holdings. How do you decide what to actually trade, and does simply scaling every trade down to 5/12 of its size solve the problem?`,
    thinking: `Think of today's target as a direction you want to move in, and the turnover cap as a budget on how far you're allowed to move today -- a constrained-step problem, not a one-shot optimization. Uniformly scaling every trade by 5/12 respects the budget and moves everything proportionally toward target, but it treats every trade as equally valuable, throwing away information the optimizer already computed: some trades close a large, high-conviction gap, others are marginal touch-ups. A better use of a limited budget prioritizes by contribution to the objective per unit of turnover spent, roughly biggest expected-alpha-per-dollar-of-cost first, so the 5% you spend buys the most portfolio improvement rather than an equal slice of everything. Either way, keep tomorrow's target reflecting the TRUE optimum, not "today's partial trade plus friction" -- the gap that didn't get closed today should roll forward and compete again tomorrow on its own merits.`,
    answer: `Scaling every trade by 5/12 respects the budget but spends it uniformly, ignoring that some gaps matter more than others. Better: prioritize which gaps to close first by expected improvement per unit of turnover (roughly largest alpha times gap size, smallest cost), spend the 5% budget on the highest-priority trades, and let the rest of the gap persist into tomorrow's optimization rather than pretending it's closed. Keep the optimizer's true target unconstrained by yesterday's partial trade so the shortfall competes fairly again next day.`,
    python: `import pandas as pd

current = pd.Series({"AAPL": 0.05, "MSFT": 0.03, "TSLA": 0.02})
target = pd.Series({"AAPL": 0.08, "MSFT": 0.01, "TSLA": 0.06})
alpha = pd.Series({"AAPL": 0.002, "MSFT": 0.0005, "TSLA": 0.004})  # per-name conviction

gap = target - current
gross_turnover_needed = gap.abs().sum()   # 0.03 + 0.02 + 0.04 = 0.09 -> 9% of this sleeve
budget = 0.05

# naive: scale every trade equally -- ignores which gap matters more
naive_trade = gap * (budget / gross_turnover_needed)

# better: rank by |alpha * gap| (improvement per unit of turnover), spend
# the budget on the highest-priority names first, leave the rest for tomorrow
priority = (alpha * gap.abs()).sort_values(ascending=False)
trade = pd.Series(0.0, index=gap.index)
remaining = budget
for name in priority.index:
    step = min(abs(gap[name]), remaining) * (1 if gap[name] > 0 else -1)
    trade[name] = step
    remaining -= abs(step)
    if remaining <= 0:
        break`,
    trap: `Letting yesterday's partial trade change what you feed into today's optimizer as the "target," rather than always re-optimizing from the true unconstrained target. That conflates "what we could afford to trade" with "what we actually want," and a persistently turnover-capped book slowly drifts from the optimizer's real objective without anyone noticing, since each day's decision looks locally reasonable.`,
    followUp: `Two different signals both want to trade AAPL today, one buying and one selling, netting to a small residual trade. Should the turnover budget be charged for the gross two-way flow or just the net? What does each choice do to a multi-strategy book's incentives?`,
  },
  {
    id: "qr-portfolio-20260929-idio-risk-floor",
    module: "portfolio",
    title: "Flooring idiosyncratic risk in a factor-model covariance so illiquid names don't get implausibly tiny variance",
    difficulty: "hard",
    question: `Your factor-model covariance matrix is built as Sigma = B F B' + D, where B is factor exposures, F is the factor covariance, and D is a diagonal matrix of idiosyncratic variances estimated by regressing each stock's returns on the factors. For one thinly-traded name, the estimated idiosyncratic variance comes out near zero. The optimizer responds by piling into it far past any reasonable position limit. What went wrong with D, and how do you fix it?`,
    thinking: `A near-zero idiosyncratic variance estimate for a thin, stale-priced name is almost always an artifact of how it was measured, not a real property of the stock -- if a name barely trades, its observed returns are mostly stale/forward-filled prices that show near-zero day-to-day variation, so a regression of those flat returns on the factors leaves an equally tiny unexplained residual. The optimizer, which is only ever as good as its inputs, correctly (from its perspective) treats "near-zero variance" as "near-free risk" and loads up on it, since mean-variance optimization is famously an error maximizer that hunts for exactly this kind of input mispricing. The fix is to floor D at some minimum idiosyncratic variance -- often set relative to the cross-sectional distribution of D across liquid names, or blended with a shrinkage target -- so a measurement artifact can't masquerade as genuinely low risk; the floor should probably scale with a liquidity or staleness signal so the worst offenders get floored hardest.`,
    answer: `A near-zero idiosyncratic variance for a thinly-traded name usually reflects stale, forward-filled prices rather than genuinely low risk -- flat observed returns produce a flat regression residual. Since the optimizer treats low variance as cheap risk, this measurement artifact gets exploited into an oversized position. Floor each name's idiosyncratic variance at some minimum (e.g. a percentile of the cross-sectional D distribution, or shrunk toward a liquidity-scaled target) so stale pricing can't be read as free risk.`,
    python: `import numpy as np

# idiosyncratic variances estimated per name; the illiquid name's
# near-zero value is a data artifact, not real low risk
idio_var = np.array([0.015, 0.022, 0.0009, 0.031, 0.018])  # name[2] = illiquid

# floor at a percentile of the CROSS-SECTIONAL distribution of the
# liquid names, not an arbitrary constant -- ties the floor to what
# "normal" idio risk looks like in this universe right now
floor = np.percentile(idio_var, 25)
idio_var_floored = np.maximum(idio_var, floor)
# array([0.015 , 0.022 , 0.0165, 0.031 , 0.018 ])  <- name[2] pulled up

D = np.diag(idio_var_floored)
# Sigma = B @ F @ B.T + D, now with a floor that keeps a stale-priced
# name from reading as free risk to the optimizer`,
    trap: `Leaving idiosyncratic variance unfloored and trusting the regression's output at face value -- the optimizer isn't wrong given its inputs, the input itself is broken, and a position-size cap treats the symptom while the covariance matrix keeps generating the same false signal for every other stale name in the universe.`,
  },
  {
    id: "qr-portfolio-20260930-horizon-mismatch-cov-alpha",
    module: "portfolio",
    title: "Horizon mismatch: feeding a daily covariance matrix and a monthly-horizon alpha into the same optimizer",
    difficulty: "hard",
    question: `Your covariance matrix is estimated from daily returns over the trailing year and feeds a mean-variance optimizer, but your expected-return forecast (alpha) is generated at monthly horizon and represents "expected return over the next month" directly, un-annualized. You plug both straight into the optimizer's w = Sigma^-1 * mu. What's wrong with combining them this way, and how do you fix it?`,
    thinking: `Mean-variance weights are only sensible when mu and Sigma are measured on the SAME time horizon, because the optimizer is implicitly solving "what allocation maximizes expected return per unit of variance over one period," and if mu is a monthly quantity while Sigma is a daily quantity, the resulting weights are off by roughly a scale factor tied to the horizon mismatch -- not economically meaningless, but not doing what you think either. Under a rough iid-returns assumption, variance scales linearly with horizon (annualizing multiplies daily variance by the number of trading days), so the fix is to put both inputs on a common horizon: either scale the daily covariance matrix up to match the alpha's monthly horizon, or convert the monthly alpha into an implied daily rate and keep the daily covariance as-is. Either direction works; what doesn't work is silently mixing them, which is easy to do because neither number is labeled with its horizon anywhere in the code.`,
    answer: `Mean-variance optimal weights (proportional to Sigma^-1 * mu) are only correct when mu and Sigma share the same measurement horizon -- combining a monthly-horizon alpha with a daily covariance matrix scales the resulting weights by roughly the horizon mismatch, distorting position sizes even though nothing in the code errors. Fix by scaling one input to match the other's horizon: under a rough iid assumption, multiply the daily covariance by the number of trading days in a month (roughly 21) to get a monthly covariance, or convert the monthly alpha to an equivalent daily figure -- either way, document which horizon every input is actually on.`,
    python: `import numpy as np

# daily covariance matrix, estimated from trailing daily returns
daily_cov = np.array([
    [0.00040, 0.00010, 0.00005],
    [0.00010, 0.00030, 0.00008],
    [0.00005, 0.00008, 0.00025],
])

# alpha forecast at MONTHLY horizon -- expected return over next month
monthly_alpha = np.array([0.015, 0.010, 0.008])

# WRONG: horizons mismatched -- monthly mu against daily Sigma
w_wrong = np.linalg.solve(daily_cov, monthly_alpha)

# RIGHT: scale the covariance to the SAME horizon as alpha first
# (rough iid scaling: variance grows linearly with horizon length)
trading_days_per_month = 21
monthly_cov = daily_cov * trading_days_per_month

w_right = np.linalg.solve(monthly_cov, monthly_alpha)

# w_wrong is roughly trading_days_per_month times LARGER in magnitude
# than w_right -- not a rounding difference, a full horizon-scale error
# baked silently into every position size the optimizer outputs
print(np.round(w_wrong, 1))
print(np.round(w_right, 1))`,
    trap: `Treating "the optimizer ran without error and produced weights" as evidence the inputs were compatible. A horizon mismatch produces perfectly well-formed, plausible-looking weights that are simply scaled wrong -- there's no NaN or crash to flag it, only oversized or undersized positions relative to what the alpha and risk actually justify.`,
    followUp: `Your covariance estimate also mixes data from a calm regime and a volatile regime over the trailing year. Does fixing the horizon-scaling issue above do anything to address that separate problem? (No -- horizon scaling and regime non-stationarity are independent issues; a covariance matrix can be perfectly horizon-matched to your alpha and still be a stale, wrong estimate of current risk if the estimation window spans a regime change.)`,
  },
  {
    id: "qr-portfolio-20261001-ledoit-wolf-shrinkage",
    module: "portfolio",
    title: "Ledoit-Wolf shrinkage: taming covariance-matrix estimation error when names outnumber observations",
    difficulty: "hard",
    question: `You estimate a sample covariance matrix from 500 names using 2 years of daily returns (about 500 observations). The optimizer that consumes it produces extreme, concentrated, high-turnover weights that look nothing like a sensible risk allocation. The number of names is comparable to the number of observations. What's the statistical problem, and how does shrinkage fix it?`,
    thinking: `A sample covariance matrix from n names needs roughly n independent observations just to be estimated at all without being singular, and even well above that threshold, estimation error in each individual entry is large when n is comparable to the observation count -- here 500 names and about 500 observations is close to the breaking point. A mean-variance optimizer takes Sigma^-1 and inverting a noisily-estimated, near-singular matrix massively amplifies that noise: the optimizer effectively bets heavily on the covariance matrix's own estimation error rather than genuine diversification structure, producing extreme concentrated weights that look like overfitting because they are. Shrinkage addresses this directly: blend the noisy sample covariance matrix with a simpler, lower-variance (but biased) target structure -- commonly a constant-correlation or single-factor matrix -- using a weight chosen to minimize expected estimation error (the Ledoit-Wolf method derives this weight analytically rather than picking it by hand). The shrunk matrix trades a little bias for a large reduction in variance, and critically, it's always well-conditioned and invertible, so the optimizer stops amplifying estimation noise into extreme positions.`,
    answer: `When the number of names is comparable to the number of return observations, the sample covariance matrix is estimated with high variance and is nearly singular, and a mean-variance optimizer inverting it amplifies that estimation error into extreme, unstable weights -- the optimizer is overfitting to noise in the covariance estimate itself. Ledoit-Wolf shrinkage blends the noisy sample covariance with a simpler, low-variance target (like a constant-correlation matrix) using an analytically-derived optimal shrinkage intensity, trading a little bias for much lower variance and a well-conditioned, invertible result that produces far more stable, sensible portfolio weights.`,
    python: `import numpy as np
from sklearn.covariance import LedoitWolf

rng = np.random.default_rng(0)
n_names, n_obs = 500, 500  # names comparable to observations -- the danger zone

true_factor = rng.normal(size=(n_obs, 1))
loadings = rng.normal(0.5, 0.2, size=(n_names, 1))
returns = loadings @ true_factor.T + rng.normal(scale=1.0, size=(n_names, n_obs))
returns = returns.T  # shape (n_obs, n_names)

sample_cov = np.cov(returns, rowvar=False)
cond_sample = np.linalg.cond(sample_cov)  # condition number: huge = near-singular

lw = LedoitWolf().fit(returns)
shrunk_cov = lw.covariance_
cond_shrunk = np.linalg.cond(shrunk_cov)

print(round(cond_sample, 1), round(cond_shrunk, 1))
# shrunk matrix's condition number is dramatically smaller --
# much better-behaved for Sigma^-1 inside an optimizer
print(round(lw.shrinkage_, 3))  # the analytically-chosen blend weight, in [0, 1]`,
    trap: `Fixing extreme optimizer weights by adding ad-hoc position caps or turnover constraints without addressing the underlying covariance estimation error. Caps hide the symptom but leave the optimizer still working from a noisy, nearly-singular Sigma -- shrinkage fixes the actual input, which tends to produce sensible weights even without needing aggressive constraints layered on top.`,
    followUp: `If you had 10 years of daily data instead of 2 for the same 500 names, would shrinkage still matter as much? (Less so -- the Ledoit-Wolf optimal shrinkage intensity shrinks toward zero as the observation count grows large relative to the number of names, since the sample covariance itself becomes a reliable estimator on its own; shrinkage is specifically a small-sample / high-dimensionality fix, not a universal improvement.)`,
  },
  {
    id: "qr-portfolio-20261002-robust-optimization-worst-case",
    module: "portfolio",
    title: "Robust optimization: hedging the optimizer against its own return-forecast error",
    difficulty: "hard",
    question: `Your mean-variance optimizer takes point estimates of expected returns and the covariance matrix as if they were known exactly, then produces weights that can swing wildly if you perturb the return forecast by a tiny, statistically insignificant amount. A colleague proposes robust optimization: instead of optimizing against one point estimate, optimize against the WORST CASE return vector within some uncertainty set around your estimate. What problem does this actually fix, and what's the tradeoff?`,
    thinking: `The classical mean-variance optimizer is often called an "error maximizer" precisely because it will aggressively lever up on whichever asset has the highest estimated return, and since estimation error in returns is typically much larger relative to the signal than estimation error in the covariance matrix, the optimizer ends up betting heavily on its own noise. Robust optimization reframes the problem as a min-max: choose weights that do well even against the worst plausible return vector inside an uncertainty region around your estimate, which mathematically acts like an automatic, principled shrinkage -- it pulls weights away from assets whose estimated edge is least statistically reliable, without needing to hand-tune an ad-hoc shrinkage parameter. The tradeoff is real: a wider uncertainty set produces a more conservative, closer-to-equal-weight portfolio that captures less of any genuine edge, so you're trading expected return for robustness to estimation error, and the size of the uncertainty set itself becomes a judgment call -- essentially the same bias-variance tradeoff as shrinkage, just parameterized differently.`,
    answer: `It directly targets the optimizer's hypersensitivity to small return-forecast errors by optimizing against the worst case inside an uncertainty region around the estimate rather than trusting the point estimate outright -- this mathematically behaves like automatic shrinkage, pulling weight away from positions whose apparent edge is least statistically reliable. The tradeoff: a larger uncertainty set gives a more conservative, more equal-weight-like portfolio, trading away some expected return capture for robustness -- and choosing the uncertainty set size is itself a judgment call, structurally the same bias-variance tradeoff as any shrinkage estimator, just reparameterized.`,
    python: `import numpy as np

# toy example: one signal estimate per asset, with a per-asset confidence
# radius (tighter for well-estimated names, wider for noisy ones)
mu_hat = np.array([0.08, 0.05, 0.12])   # estimated expected returns
radius = np.array([0.01, 0.015, 0.06])  # uncertainty: name 3 is noisiest

# naive mean-variance would chase name 3's high 0.12 estimate hardest --
# exactly the "error maximizer" behavior, since 0.12 is also the LEAST
# reliable estimate here (widest radius)

# robust reformulation: for a long-only portfolio, the worst case within
# an uncertainty box is each mu shifted down by its own radius --
# optimizing against mu_worst_case instead of mu_hat directly
mu_worst_case = mu_hat - radius
print(np.round(mu_hat, 3))
print(np.round(mu_worst_case, 3))
# name 3's effective worst-case edge (0.06) is now barely ahead of name 1's
# (0.07) despite its much higher point estimate -- the optimizer naturally
# backs off the least-reliable "best-looking" asset without any ad-hoc cap`,
    trap: `Treating robust optimization as a free lunch that removes estimation-error sensitivity without cost. It's a genuine bias-variance tradeoff dressed in different math than shrinkage -- a poorly-chosen (too wide) uncertainty set can over-conservatively flatten the portfolio toward equal weight and throw away real, well-estimated edge along with the noisy part.`,
    followUp: `How does the choice of uncertainty set shape (a box vs an ellipsoid reflecting the covariance of your estimation error) change the robust solution, and why would an ellipsoidal set generally be preferred for correlated return estimates? (A box treats each asset's estimation error as independent, which overstates the true worst case when errors are correlated; an ellipsoidal set sized from the actual estimation-error covariance avoids being needlessly conservative against joint error patterns that can't actually co-occur.)`,
  },
  {
    id: "qr-portfolio-20261003-portfolio-variance-quadratic-form",
    module: "portfolio",
    title: "Portfolio variance as a quadratic form: why you can't just average individual variances",
    difficulty: "warmup",
    question: `A new analyst computes portfolio volatility by taking a weighted average of each holding's individual standard deviation. Why is that wrong, and what's the correct formula?`,
    thinking: `Variance of a sum of random variables is not the sum, or weighted average, of their individual variances unless they're uncorrelated -- and asset returns are essentially never uncorrelated, which is the entire reason diversification exists as a concept. The correct object is the quadratic form w-transpose Sigma w, where w is the vector of portfolio weights and Sigma is the full covariance matrix, not just the diagonal of individual variances. Expand that quadratic form for two assets and you see why: it's w1-squared times var1, plus w2-squared times var2, plus a CROSS term of 2 times w1 times w2 times the covariance between them -- and that cross term is precisely what a naive weighted-average-of-stdevs formula throws away entirely. When two assets are negatively correlated, that cross term is negative, so true portfolio variance can land well below either asset's individual variance -- the mathematical statement of diversification, invisible to anyone only looking at a weighted average of individual vols.`,
    answer: `Weighted-averaging individual standard deviations ignores correlation entirely, and correlation is exactly what diversification exploits. The correct formula is the quadratic form w-transpose Sigma w, where Sigma is the full covariance matrix: expanding it for two assets gives each asset's weighted variance PLUS a cross term of 2 times the two weights times their covariance. That cross term can be negative for anti-correlated assets, which is why a well-diversified portfolio's true volatility often sits well below any naive weighted average of its holdings' individual volatilities.`,
    python: `import numpy as np

w = np.array([0.6, 0.4])               # portfolio weights
vols = np.array([0.20, 0.30])          # individual annualized vols
corr = -0.5                             # meaningfully negatively correlated

cov_matrix = np.array([
    [vols[0] ** 2,               corr * vols[0] * vols[1]],
    [corr * vols[0] * vols[1],   vols[1] ** 2],
])

# WRONG: naive weighted average of individual vols -- ignores correlation
naive_vol = w @ vols
print(f"naive (wrong) weighted-average vol: {naive_vol:.3f}")

# RIGHT: quadratic form w' Sigma w gives portfolio VARIANCE, then sqrt for vol
port_var = w @ cov_matrix @ w
port_vol = np.sqrt(port_var)
print(f"true portfolio vol (w' Sigma w):    {port_vol:.3f}")
# true vol is noticeably BELOW the naive average -- the negative-correlation
# cross term (2 * w0 * w1 * cov) pulls variance down, not just averages it`,
    trap: `Building a covariance matrix but then accidentally using only its diagonal (the individual variances) in a vectorized formula, forgetting the off-diagonal cross terms. The code runs and returns a plausible positive number, so the bug -- silently assuming zero correlation between every pair of assets -- never raises an error, it just quietly overstates the benefit of adding uncorrelated-seeming positions and understates diversification between genuinely offsetting ones.`,
    followUp: `As you add more assets to the portfolio, the number of off-diagonal covariance terms grows roughly with the square of the asset count while the diagonal variance terms grow only linearly. What does that imply about how much of a large portfolio's total variance comes from pairwise co-movement versus each asset's own individual variance?`,
  },
  {
    id: "qr-portfolio-20261004-overlay-shared-exposure-cap",
    module: "portfolio",
    title: "Running a market-neutral overlay alongside a core long-only book under one shared exposure cap",
    difficulty: "hard",
    question: `The fund runs a core long-only equity book (always net long, no shorting) and wants to add a market-neutral long-short overlay on top, funded by the same capital base, under one firm-wide gross exposure cap. What's the right way to think about combining these two books so the cap actually constrains total risk, rather than each book just assuming it owns the whole limit?`,
    thinking: `The failure mode is treating the two books as independent, each sized as if it alone had the full gross cap -- then the combined book silently runs at up to 2x the intended limit the moment both are live simultaneously. The cap has to be allocated, not duplicated: decide up front what fraction of gross exposure the core book uses (for an unlevered long-only book, its gross is just its net asset value by definition) and what's left over for the overlay's long and short legs combined. Net and gross need separate bookkeeping too -- the long-only book contributes its full value to both net and gross, while the market-neutral overlay by construction is near-zero net but still consumes real gross (a long leg and a short leg both count toward gross even though they offset in net). Sizing the overlay as "whatever's left under the shared gross cap after the core book's gross" keeps the combined book within the firm limit without either side needing to know the other's day-to-day exposure.`,
    answer: `Allocate the shared gross cap explicitly rather than letting each book assume it owns the whole thing: the long-only core book's gross is just its net asset value, and the overlay's long and short legs both consume gross even though they roughly cancel in net exposure. Size the overlay's target gross as the firm cap minus the core book's current gross, recomputed whenever either book's exposure changes, so the combined book never silently exceeds the limit even though neither book alone appears to violate it.`,
    trap: `Each desk independently checking "am I under the cap?" using only their own book's exposure. The combined book can breach the firm limit even when every individual book reports itself compliant, because gross exposure isn't something you can check in isolation when capital is shared.`,
    followUp: `If the core book's long-only exposure fluctuates daily with the market (no explicit gross target of its own), how would you design the overlay's sizing rule to stay responsive without constantly whipsawing the overlay's positions?`,
  },
  {
    id: "qr-portfolio-20261005-factor-drift-between-rebalances",
    module: "portfolio",
    title: "Factor exposure drift between rebalances: a beta-neutral book that isn't, by the next rebalance",
    difficulty: "core",
    question: `You rebalance a market-neutral book monthly, targeting exactly zero net beta at each rebalance date using that day's estimated betas. A risk report mid-month shows the book running a meaningfully positive net beta, even though you haven't traded anything since the last rebalance. How does that happen with zero new trades, and what does it imply about how often you should be checking exposure versus how often you trade?`,
    thinking: `Net beta at the rebalance date is a weighted sum of each position's dollar weight times its beta, built to net to zero at that instant -- but both halves of that product can move after the rebalance with no trading at all. Prices drift unevenly across the book between rebalances, so dollar WEIGHTS drift even though share counts are fixed (a position that rallies becomes a bigger dollar weight without you buying a single additional share), and some names' estimated betas themselves update as new return history rolls into the trailing beta-estimation window. Either channel alone can push net beta away from zero purely through the passage of time; together, in a volatile month, the drift can be substantial. The practical implication is that exposure MONITORING needs to run more frequently than your TRADING cadence -- checking exposure only at rebalance dates means you're blind to a month's worth of accumulated, unintended risk that a full rebalance would have reset to zero, but that a no-trade band or a smaller hedge-only trade could correct without the cost of a full rebalance.`,
    answer: `Net beta is a weighted sum of dollar weight times beta per position, and both factors can move with zero trading: differential price moves since the rebalance drift dollar weights away from their target proportions, and rolling beta estimates themselves update as new return history enters the window. Either effect alone, and especially together over a volatile month, can push a book that was beta-neutral at the rebalance date meaningfully away from zero by mid-cycle. The fix isn't necessarily trading more often -- it's monitoring exposure more often than you rebalance, and using a smaller hedge-only trade (futures overlay or a partial rebalance) to correct drift without paying full rebalance costs.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "ticker": ["A", "B", "C"],
    "shares": [1000, -800, -500],          # fixed since the rebalance -- no new trades
    "price_at_rebalance": [50.0, 60.0, 80.0],
    "price_today": [58.0, 59.0, 79.0],     # A rallied hard, B and C barely moved
    "beta": [1.1, 0.9, 1.0],
})

# dollar weight AT rebalance -- built to be beta-neutral
positions["dollar_at_rebalance"] = positions["shares"] * positions["price_at_rebalance"]
net_beta_at_rebalance = (positions["dollar_at_rebalance"] * positions["beta"]).sum()
print(f"net beta at rebalance:  {net_beta_at_rebalance:,.0f}")

# dollar weight TODAY -- same share counts, different prices -- no trading happened
positions["dollar_today"] = positions["shares"] * positions["price_today"]
net_beta_today = (positions["dollar_today"] * positions["beta"]).sum()
print(f"net beta today (drift): {net_beta_today:,.0f}")
# meaningfully nonzero, purely from A's price rally changing its dollar weight`,
    trap: `Checking exposure only on rebalance dates and concluding the book is "basically neutral most of the time" because it IS neutral at every snapshot you actually look at. The drift between snapshots is exactly the risk a monitoring cadence mismatched to the trading cadence will never catch.`,
    followUp: `If you added a rule to trigger an off-cycle hedge trade whenever net beta drifts past a threshold, what's the tradeoff in setting that threshold too tight versus too loose?`,
  },
  {
    id: "qr-portfolio-20261006-kelly-fractional-sizing",
    module: "portfolio",
    title: "Full Kelly sizing maximizes long-run growth but is rarely tradeable -- why funds run fractional Kelly instead",
    difficulty: "hard",
    question: `A strategy has a known edge: 55% win probability, symmetric 1:1 payoff per bet. The Kelly criterion says the growth-optimal fraction of capital to bet each time is 2p - 1 = 0.10, or 10% of capital per bet. A PM running this strategy at full Kelly says the realized drawdowns are unacceptable even though the strategy is working exactly as modeled. What's the disconnect between "growth-optimal" and "acceptable to actually run," and why does running a FRACTION of Kelly fix it disproportionately?`,
    thinking: `Kelly maximizes the EXPECTED LOG of terminal wealth, which is the growth-optimal criterion over a long enough horizon, but growth-optimal says nothing about the VARIANCE of the path getting there -- full Kelly is famously still associated with large, genuinely painful drawdowns even when every assumption in the model is exactly correct, because maximizing expected log growth tolerates a lot of path volatility as the price of that growth rate. The key asymmetry that makes fractional Kelly attractive: betting a fraction f of full Kelly costs you only a small, roughly second-order amount of the theoretical growth rate (the growth-vs-size curve is flat right at its peak), while it cuts the VARIANCE of the path by much more, since variance keeps falling off as you size down even where growth loss is still tiny near the optimum. Half-Kelly, for instance, gives up a relatively modest amount of the theoretical growth rate while cutting the typical drawdown's depth substantially -- a much better trade than it sounds, precisely because the growth-vs-size curve is flat (first-order-optimal) near its peak while the variance-vs-size relationship is not.`,
    answer: `Kelly maximizes expected log growth, which says nothing about path VARIANCE -- full Kelly is correctly growth-optimal and still produces large, real drawdowns purely from bet-sizing variance, even with a perfectly correct model. Because the growth rate is flat (first-order optimal) right at the full-Kelly fraction while drawdown risk keeps falling as you size down, cutting to a fraction of Kelly gives up only a small, second-order amount of growth while cutting variance and drawdown depth by much more -- which is why funds run fractional (often half) Kelly rather than full.`,
    python: `import numpy as np

rng = np.random.default_rng(2)
p, payoff = 0.55, 1.0
full_kelly = 2 * p - 1  # 0.10

def simulate_path(fraction_of_kelly: float, n_bets: int = 2000) -> np.ndarray:
    f = fraction_of_kelly * full_kelly
    wealth = [1.0]
    for _ in range(n_bets):
        win = rng.random() < p
        wealth.append(wealth[-1] * (1 + f * payoff) if win else wealth[-1] * (1 - f * payoff))
    return np.array(wealth)

def max_drawdown(wealth: np.ndarray) -> float:
    running_peak = np.maximum.accumulate(wealth)
    return float(((wealth - running_peak) / running_peak).min())

for frac in [1.0, 0.5, 0.25]:
    paths = [simulate_path(frac) for _ in range(200)]
    terminal_growth = np.mean([np.log(p[-1]) for p in paths])
    avg_max_dd = np.mean([max_drawdown(p) for p in paths])
    print(f"fraction={frac:.2f}  avg log-growth={terminal_growth:.3f}  avg max drawdown={avg_max_dd:.3%}")
# half-Kelly gives up a modest slice of growth for a much shallower typical drawdown`,
    trap: `Treating "growth-optimal" as synonymous with "best to actually run." The two criteria (expected log growth vs path smoothness/drawdown tolerance) are genuinely different objectives, and Kelly only optimizes the first one -- a real fund has to answer to investors and risk limits that care enormously about the second.`,
    followUp: `The 55%/1:1 edge estimate itself has estimation error -- the true win probability might really be anywhere from 52% to 58%. How does parameter uncertainty in p interact with the choice of how far below full Kelly to size, and why does that argue for fractional Kelly even beyond the drawdown argument?`,
  },
  {
    id: "qr-portfolio-20261007-joint-neutralization-projection",
    module: "portfolio",
    title: "Dollar- and sector-neutral at once: why sequential neutralization isn't the same as joint",
    difficulty: "hard",
    question: `You need a portfolio that's both dollar-neutral (net exposure zero) and sector-neutral (zero net exposure within each sector). A teammate first demeans weights to zero sum overall, then demeans again within each sector. Does that sequence actually deliver both constraints simultaneously, and if not, what does?`,
    thinking: `Two constraints enforced in sequence can work by luck: demeaning overall first, then demeaning within each sector, actually leaves BOTH satisfied, because each sector summing to zero automatically forces the grand sum to zero too -- the second step's constraint doesn't undo the first's. That luck runs out with a third constraint. Demean for beta-neutrality last and it can reintroduce nonzero sector sums, because nothing about forcing beta exposure to zero preserves "each sector sums to zero" as a side effect -- each sequential step only guarantees its OWN constraint, at the expense of any earlier one it isn't designed to respect. The general fix is projection: stack every constraint as a row of a matrix C (an all-ones row for dollar-neutral, a one-hot row per sector for sector-neutral, the beta vector for beta-neutral), then project the raw weights onto C's null space at once: w_adj = w - C'(CC')^{-1}Cw. All constraints hold simultaneously by construction, with no dependence on step order.`,
    answer: `For exactly two constraints in this order it happens to work -- each sector summing to zero forces the grand sum to zero too, so the sector step doesn't undo the dollar-neutral step. That stops holding once you add a third orthogonal constraint (say beta-neutrality) sequentially, since each demean only protects its own constraint and can reintroduce violations of earlier ones. The general, order-independent fix is projection: stack every constraint as a row of a matrix C and project weights onto its null space with w_adj = w - C'(CC')^{-1}Cw, which satisfies all constraints simultaneously rather than relying on the order of sequential demeans to commute.`,
    python: `import numpy as np
import pandas as pd

tickers = ["A", "B", "C", "D", "E", "F"]
sector = pd.Series(["tech", "tech", "fin", "fin", "fin", "energy"], index=tickers)
beta = pd.Series([1.2, 0.9, 0.8, 1.0, 1.1, 0.7], index=tickers)
raw_w = pd.Series([0.3, 0.1, -0.2, 0.4, -0.3, 0.2], index=tickers)

# build constraint matrix C: one row per constraint, one column per name
dollar_row = np.ones(len(tickers))                                 # sum(w) = 0
sector_rows = pd.get_dummies(sector).to_numpy().T                   # sum per sector = 0
beta_row = beta.to_numpy()                                          # sum(w*beta) = 0

C = np.vstack([dollar_row, sector_rows, beta_row])                  # shape (k, n)

# project raw weights onto the null space of C -- satisfies EVERY row of C at once
w = raw_w.to_numpy()
proj = C.T @ np.linalg.solve(C @ C.T, C @ w)
w_adj = pd.Series(w - proj, index=tickers)

print("dollar sum:", w_adj.sum())                        # ~0
print("sector sums:\\n", w_adj.groupby(sector).sum())     # each ~0
print("beta exposure:", (w_adj * beta).sum())             # ~0`,
    trap: `Assuming that because sequential demeaning worked for two constraints, it will keep working as you bolt on a third, fourth, or fifth (sector, beta, size, country). Each additional sequential step only guarantees ITS OWN constraint and offers no guarantee about the others -- the "it worked last time" evidence is really just evidence about a special two-constraint case, not a general property of the technique.`,
    followUp: `What happens to this projection if two of your constraints are redundant or nearly collinear (for instance "sector-neutral" and "country-neutral" when every sector happens to map to exactly one country in your universe)? What does that do to (CC')^{-1}?`,
  },
  {
    id: "qr-portfolio-20261008-unconstrained-mv-corner-solution",
    module: "portfolio",
    title: "An unconstrained minimum-variance optimizer piles into one low-vol name",
    difficulty: "warmup",
    question: `You run a basic minimum-variance optimization (minimize w'Sigma w subject only to sum(w)=1) on 50 stocks, and the output puts 80% of the portfolio in one utility stock with unusually low historical volatility. Is the optimizer malfunctioning?`,
    thinking: `No -- it's doing exactly what you asked, which is the real problem. With no per-name bound, minimizing w'Sigma w carries no penalty for concentration at all; it will always prefer whichever single name (or tiny cluster) has the lowest variance and lowest covariance with everything else, pushing weight toward it until the first-order conditions balance, regardless of whether that allocation is sensible. A name whose low historical vol comes from being THINLY TRADED (stale, infrequently-updated prices) looks even more attractive to the optimizer than a genuinely low-vol liquid name, because mechanically-measured variance understates true risk for an illiquid name -- so the "malfunction" is often the optimizer correctly exploiting a measurement artifact, not a bug in the math. The fix is never "the optimizer is broken," it's "the objective as stated doesn't encode the constraints you actually care about" -- position caps, a liquidity floor, or risk-budget limits, which is what separates a textbook min-variance portfolio from a desk's deployed one.`,
    answer: `The optimizer isn't malfunctioning -- an unconstrained min-variance objective has zero penalty for concentration, so it always pushes weight toward whichever name has the lowest variance and covariance with everything else, however extreme that looks. It's especially prone to over-weighting a thinly-traded name, since stale, infrequently-updated prices mechanically understate that name's true variance, making it look artificially attractive. The fix is adding the constraints you actually care about -- position caps, sector caps, a liquidity floor -- rather than treating the raw unconstrained solution as broken.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 50
# one thinly-traded name with artificially low measured vol (stale prices)
true_vols = np.full(n, 0.02)
true_vols[0] = 0.002   # looks "safe" only because it barely updates
corr = np.full((n, n), 0.3)
np.fill_diagonal(corr, 1.0)
cov = np.outer(true_vols, true_vols) * corr

ones = np.ones(n)
# closed-form unconstrained min-variance weights: w = Sigma^-1 1 / (1' Sigma^-1 1)
inv_cov = np.linalg.inv(cov)
w_unconstrained = inv_cov @ ones / (ones @ inv_cov @ ones)
print("weight on the thinly-traded name:", w_unconstrained[0])
print("sum of all other weights:       ", w_unconstrained[1:].sum())

# WITH a per-name cap of 5%, re-solve via simple iterative clipping-and-renormalizing
w_capped = np.clip(w_unconstrained, -0.05, 0.05)
w_capped /= w_capped.sum()
print("capped weight on the same name:  ", w_capped[0])`,
    trap: `Responding to a concentrated optimizer output by re-estimating the covariance matrix hoping for a "better" number, when the real issue is a missing constraint -- a cleaner covariance estimate on the same unconstrained objective will still find and exploit whichever name looks cheapest to hold, just possibly a different one.`,
    followUp: `Suppose you add a plain 5% position cap, as above, and the optimizer now piles the freed-up weight into a SECOND thinly-traded name instead. What constraint would actually address the underlying issue, rather than just playing whack-a-mole with position caps one name at a time?`,
  },
  {
    id: "qr-portfolio-20261009-idle-cash-net-exposure-drift",
    module: "portfolio",
    title: "Idle cash from unfilled or trimmed orders quietly turns a 'dollar-neutral' book net long",
    difficulty: "core",
    question: `Your target weights are built to sum to exactly zero every rebalance -- textbook dollar-neutral. But several short-leg orders get partially filled or skipped entirely (thin borrow, a risk-check reject), while the long leg fills completely. The desk ends the day holding more long notional than short, funded by cash that was never actually deployed into the missing shorts. Is the "dollar-neutral" target weight file wrong, or is something else going on?`,
    thinking: `The target weight file isn't wrong -- it correctly specifies what SHOULD be dollar-neutral -- but "target weights sum to zero" is a statement about intent, not a guarantee about the realized book, and the gap between the two is exactly the execution layer the target never models. Every short that fails to fill leaves its allocated capital sitting as literal uninvested cash rather than as the short position it was meant to fund, and uninvested cash has a market beta of zero while the long leg you DID fill still has its full positive beta -- so the realized portfolio's net market exposure drifts positive by precisely the dollar amount of unfilled shorts, with no single line of the target file showing any error. This is a reconciliation problem, not a construction problem: the fix is tracking REALIZED weights (what actually got filled) separately from target weights at every rebalance, computing realized net exposure from the former, and feeding any persistent fill-rate gap back into the optimizer as an explicit, asset-specific availability constraint next time rather than re-submitting the same unfillable short and hoping.`,
    answer: `The target file is correct -- the problem is that "target weights sum to zero" describes intent, not the realized book, and nothing in the target automatically enforces it once some orders don't fill. Every unfilled short leaves its capital sitting in cash, which has zero market beta, while the long leg you did fill keeps its full beta, so the realized book drifts net long by exactly the unfilled short notional. Track realized weights (from actual fills) separately from target weights, compute net exposure off the realized side, and feed a persistent fill-rate gap back into the optimizer as an explicit availability constraint rather than re-targeting the same unfillable short.`,
    python: `import pandas as pd

target_weights = pd.Series({"AAPL": 0.30, "MSFT": 0.20, "XYZ_short": -0.30, "ABC_short": -0.20})
print("target net exposure:", target_weights.sum())   # 0.0 -- textbook dollar-neutral

# fills: both longs filled completely; XYZ_short couldn't be borrowed at all,
# ABC_short only partially filled (60% of target size)
fill_rate = pd.Series({"AAPL": 1.0, "MSFT": 1.0, "XYZ_short": 0.0, "ABC_short": 0.6})
realized_weights = target_weights * fill_rate

realized_net = realized_weights.sum()
print("realized net exposure:", round(realized_net, 4))   # meaningfully net LONG, not zero

idle_cash_fraction = (target_weights.abs() * (1 - fill_rate))[target_weights < 0].sum()
print("capital stranded as idle cash from unfilled shorts:", round(idle_cash_fraction, 4))

# the realized book's true beta uses REALIZED weights, never the target --
# reporting risk off the target file here would miss a real net-long bet entirely`,
    trap: `Reporting portfolio risk and net exposure off the TARGET weight file because "that's what the optimizer produced" and treating fill confirmations as a pure operations/back-office concern unrelated to risk. Any day with a meaningful fill-rate gap between legs, the target file's net-zero exposure is simply false for the actual book being carried, and a risk report built from targets instead of fills will miss a real directional bet that is sitting on the desk's actual P&L.`,
    followUp: `If the borrow shortfall on XYZ_short is persistent rather than a one-off, how should that change what the optimizer is even allowed to target for XYZ_short at the NEXT rebalance, rather than just re-submitting the same order?`,
  },
  {
    id: "qr-portfolio-20261010-inverse-vol-vs-risk-parity",
    module: "portfolio",
    title: "Inverse-volatility weighting as a risk-parity shortcut -- and where it quietly breaks",
    difficulty: "core",
    question: `Someone proposes a quick risk parity portfolio: weight each asset by 1 divided by its own volatility, normalized to sum to one, with no covariance matrix needed. When does this actually achieve risk parity -- equal risk contribution from each asset -- and when does it miss?`,
    thinking: `True risk parity means every asset contributes the SAME share of total portfolio variance, and each asset's contribution to variance depends not just on its own vol but on its covariance with everything else it's held alongside. Inverse-vol weighting only uses each asset's standalone volatility and completely ignores correlation structure. Work through the special case where it's exact: if every pairwise correlation is identical, inverse-vol weights happen to equalize risk contributions, because the off-diagonal terms scale uniformly and cancel out of the comparison. The moment correlations differ across pairs -- a cluster of highly-correlated tech names next to a lone uncorrelated commodity -- the tech cluster's risk contributions mutually reinforce each other through their shared covariance, so the inverse-vol portfolio ends up risk-dominated by that correlated cluster even though each individual position's vol looks balanced. Genuine risk parity needs the full covariance matrix to solve for weights that actually equalize marginal risk contributions.`,
    answer: `Inverse-vol weighting gives exact risk parity only when all pairwise correlations are equal -- then correlation cancels symmetrically out of every risk-contribution comparison. With realistic, uneven correlations, a cluster of mutually correlated assets reinforces its own risk contribution through shared covariance, so the inverse-vol portfolio ends up risk-dominated by that cluster even though each asset's standalone vol is balanced. Genuine risk parity requires solving against the full covariance matrix, not just the diagonal.`,
    python: `import numpy as np

vols = np.array([0.10, 0.10, 0.20])   # two correlated techs, one uncorrelated commodity
corr = np.array([
    [1.0, 0.9, 0.0],   # tech A vs tech B: highly correlated
    [0.9, 1.0, 0.0],
    [0.0, 0.0, 1.0],   # commodity: independent of both
])
cov = np.outer(vols, vols) * corr

# the naive shortcut: weight purely by inverse of EACH asset's own vol
inv_vol_w = (1 / vols) / (1 / vols).sum()

# actual risk contribution of each asset = w_i * (Sigma @ w)_i / (w' Sigma w)
port_var = inv_vol_w @ cov @ inv_vol_w
risk_contrib = inv_vol_w * (cov @ inv_vol_w) / port_var

print("inverse-vol weights:      ", np.round(inv_vol_w, 3))
print("actual risk contributions:", np.round(risk_contrib, 3))
# the two correlated techs end up contributing FAR more than a third each,
# even though their standalone vols look perfectly balanced against the commodity`,
    trap: `Using inverse-vol weighting as a "good enough" risk parity proxy for a book with concentrated sector or factor exposure -- the whole point of risk parity, not letting correlated exposures dominate, is exactly what inverse-vol weighting fails to control for.`,
    followUp: `How would you solve for the actual equal-risk-contribution weights numerically when the covariance matrix has meaningfully different pairwise correlations?`,
  },
  {
    id: "qr-portfolio-20261011-turnover-constrained-trade-list",
    module: "portfolio",
    title: "Converting optimal target weights into a trade list under a hard turnover budget",
    difficulty: "core",
    question: `Your optimizer outputs a new target weight vector each rebalance. Today's turnover from current weights to the new targets would be 40% of NAV, but the desk has a hard cap of 15% turnover per rebalance (transaction cost budget). A junior quant proposes just scaling every trade by 15/40 proportionally. What's wrong with that shortcut, and what would you do instead?`,
    thinking: `Proportional scaling implicitly assumes every trade contributes equally to what the optimizer was actually trying to achieve, but the optimizer's objective traded off expected return against risk for a SPECIFIC combination of moves -- some trades are there mostly to reduce risk (closing out a crowded, highly-correlated position), others mostly to capture alpha, and a few might be near-free-lunches the optimizer only included because turnover was unconstrained in its original solve. Scaling everything by the same factor treats a critical risk-reducing trade and a marginal, low-conviction tweak identically, which generally leaves a worse risk-adjusted outcome than a 15%-turnover budget actually allows for. The right approach re-solves the optimization WITH the turnover constraint built in as an explicit constraint or penalty, so the solver itself decides which trades earn their place in a scarce budget -- prioritizing the highest marginal improvement to the objective per unit of turnover spent, rather than deciding that uniformly in advance with one scalar.`,
    answer: `Proportional scaling treats every trade as equally important, when the optimizer actually traded off risk and return differently trade by trade -- some moves were mostly risk-reduction, others mostly alpha capture, and uniformly shrinking all of them throws away exactly that prioritization the optimizer computed. Instead, re-solve the optimization with turnover as an explicit constraint (or a turnover-cost penalty in the objective) so the solver itself picks which trades deliver the most improvement per unit of scarce turnover, rather than imposing a single uniform scalar after the fact.`,
    python: `import numpy as np

current = np.array([0.30, 0.10, -0.20, -0.20])    # current weights
target_unconstrained = np.array([0.10, 0.35, -0.40, -0.05])  # optimizer's free solution

trades = target_unconstrained - current
gross_turnover = np.abs(trades).sum()
print("unconstrained one-way turnover:", round(gross_turnover / 2, 3))

# WRONG: uniform scaling treats every trade as equally valuable
scale = 0.15 / (gross_turnover / 2)   # match one-way turnover to the 15% budget
naive_scaled_trades = trades * scale
print("naive scaled one-way turnover:", round(np.abs(naive_scaled_trades).sum() / 2, 3))

# RIGHT (conceptually): re-optimize with a turnover constraint baked in,
# e.g. maximize expected_return - risk_penalty - turnover_cost * abs(trades).sum()
# subject to abs(trades).sum() / 2 <= 0.15
# so the SOLVER ranks trades by marginal objective improvement per unit
# of turnover spent, rather than shrinking every trade by the same factor`,
    trap: `Benchmarking the "fix" only by checking that total turnover now equals the 15% cap, without checking whether the resulting portfolio's risk profile still resembles what the optimizer actually wanted. Uniform scaling can satisfy the turnover number exactly while leaving the riskiest, most-crowded original position barely trimmed, because it only partially executed EVERY trade instead of fully executing the ones that mattered most.`,
    followUp: `If the turnover-constrained re-optimization is too slow to run at rebalance time, what's a reasonable heuristic for ranking trades by "objective improvement per unit of turnover" without a full re-solve?`,
  },
  {
    id: "qr-portfolio-20261012-overlapping-returns-covariance-dof",
    module: "portfolio",
    title: "Overlapping multi-day returns inflate the apparent sample size behind a covariance estimate",
    difficulty: "core",
    question: `To get more "data" for a covariance matrix with only 2 years of daily history, a teammate computes 5-day overlapping rolling returns (each day's trailing week) instead of daily returns, giving roughly 5x as many rows. Does this actually give you a more reliable covariance estimate?`,
    thinking: `No -- overlapping windows manufacture ROWS without manufacturing independent INFORMATION. Each 5-day overlapping return shares 4 of its 5 underlying daily returns with its neighbor, so consecutive rows are heavily autocorrelated by construction, not because the market is actually autocorrelated. A covariance (or correlation) estimator's precision depends on the number of INDEPENDENT observations behind it, and overlapping rows inflate the apparent sample size while the effective sample size barely moves -- you've padded the count, not the information. The honest fix if you want lower-frequency returns is NON-overlapping 5-day blocks, genuinely independent but now only 1/5 as many rows as daily, or stick with daily returns and accept daily-return noise properties, or explicitly adjust standard errors for the induced autocorrelation if you insist on using the overlapping version for anything beyond description.`,
    answer: `No -- overlapping windows add rows without adding information. Each 5-day return shares 4 of 5 underlying daily returns with its neighbor, so the rows are mechanically autocorrelated, and the covariance estimator's true precision tracks the number of INDEPENDENT observations, which barely increased. Either use non-overlapping blocks, genuinely independent at 1/5 the row count, or stick with daily returns; using the overlapping series as if it had 5x the sample size understates estimation uncertainty.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
daily = pd.Series(rng.normal(0, 0.01, 500))

overlapping_5d = daily.rolling(5).sum().dropna()            # ~496 rows, heavily autocorrelated
nonoverlapping_5d = daily.groupby(daily.index // 5).sum()    # ~100 rows, genuinely independent

print(len(overlapping_5d), len(nonoverlapping_5d))
# 496 vs 100 -- the overlapping version LOOKS like 5x the data, isn't

# the giveaway: lag-1 autocorrelation of the overlapping series is large
# and mechanical (shared days), not a real market property
print(overlapping_5d.autocorr(lag=1))      # close to 0.8, by construction
print(nonoverlapping_5d.autocorr(lag=1))   # near zero, as it should be for iid-ish daily returns`,
    trap: `Reporting a covariance matrix's standard errors or confidence interval as if it were built from the full overlapping row count. The row count is real, but the effective sample size behind it is roughly 1/5 of that, so any uncertainty estimate computed naively is overconfident by a similar factor.`,
    followUp: `Could you still use the overlapping series for something, if not for sizing confidence intervals? What would that be?`,
  },
  {
    id: "qr-portfolio-20261013-leverage-sharpe-invariance",
    module: "portfolio",
    title: "Why scaling a portfolio's leverage doesn't change its Sharpe ratio (ignoring financing costs)",
    difficulty: "warmup",
    question: `Your strategy runs at 1x gross exposure with a Sharpe of 1.2. An interviewer asks: if you doubled every position size to 2x gross (same relative weights, just scaled up), what happens to the Sharpe ratio, ignoring borrowing costs for a moment?`,
    thinking: `Sharpe is a RATIO of mean excess return to volatility, and both the numerator and denominator scale by the exact same constant when you uniformly scale every position: doubling every weight doubles both the portfolio's expected return and its standard deviation, and the factor of 2 cancels exactly in the ratio. So leverage alone, absent financing cost, is Sharpe-neutral by construction -- it's a dial that trades return for risk at a fixed exchange rate, not a way to improve risk-adjusted performance. This is exactly why Sharpe ratio comparisons across strategies running different leverage are fair (you're comparing the shape of the return distribution, not its scale), and why the real lever for improving Sharpe is changing the WEIGHTS (the strategy itself), not the gross exposure dial. The catch the interviewer wants you to name next is that real leverage isn't free: financing cost on borrowed capital is a drag that doesn't scale away, so Sharpe does degrade with leverage once it's included.`,
    answer: `Nothing, in theory -- uniformly scaling every position multiplies both expected return and volatility by the same constant, which cancels exactly in the Sharpe ratio. Leverage trades return for risk at a fixed rate; it doesn't change risk-adjusted performance by itself. In practice it does degrade Sharpe once financing cost on the borrowed capital is included, since that cost is a drag that doesn't scale away with the rest of the portfolio.`,
    python: `import numpy as np

np.random.seed(0)
daily_ret_1x = np.random.normal(0.0004, 0.01, 2000)  # a strategy's 1x daily returns

def sharpe(returns, annualize=252):
    return returns.mean() / returns.std(ddof=1) * np.sqrt(annualize)

sharpe_1x = sharpe(daily_ret_1x)
sharpe_2x = sharpe(daily_ret_1x * 2)   # uniformly scaled, no financing cost yet
print(sharpe_1x, sharpe_2x)  # identical -- the factor of 2 cancels in mean/std

# now add a financing drag proportional to the EXTRA borrowed leverage (the 2x case only)
financing_drag_annual = 0.03
daily_drag = financing_drag_annual / 252
sharpe_2x_financed = sharpe(daily_ret_1x * 2 - daily_drag)
print(sharpe_2x_financed)  # strictly lower than sharpe_1x once the real-world cost is included`,
    trap: `Concluding that leverage is therefore "free" or that running more leverage is riskless because Sharpe is unchanged. Sharpe ignores the ABSOLUTE size of drawdowns and position limits -- a 2x book can breach margin or a risk limit that a 1x book never would, even with an identical Sharpe ratio.`,
    followUp: `If leverage alone doesn't change Sharpe, what is the actual mechanism by which running a fractional-Kelly book (less than full Kelly leverage) is said to improve a strategy's long-run geometric growth rate, compared to full Kelly?`,
  },
  {
    id: "qr-portfolio-20261014-binding-constraint-diagnosis",
    module: "portfolio",
    title: "Diagnosing which constraint is actually binding: sector cap vs single-name cap",
    difficulty: "core",
    question: `Your optimizer has both a single-name position cap (no more than 5% gross in any one name) and a sector cap (no more than 25% gross in any one sector). The portfolio comes back looking underweight its highest-conviction tech names. A PM asks: is that the name cap or the sector cap doing that? How do you actually answer that, rather than guess?`,
    thinking: `The two caps interact, so eyeballing the output weights alone can't tell you which constraint is the one actually forcing names down -- a name could be capped at exactly 5% because of its own limit, or capped at something less than 5% because the whole sector bucket is already full and the optimizer is rationing space across several good names in it. The rigorous way to tell them apart is to look at the constraint's dual value (shadow price, i.e. the Lagrange multiplier) from the optimizer's solution: a binding constraint has a nonzero dual value telling you exactly how much the objective would improve per unit of relaxing that cap, while a non-binding constraint's dual value is zero. If the sector cap's dual value is nonzero and several tech names are sitting below their individual 5% cap simultaneously, that's your answer -- it's the sector limit rationing, not any one name's own ceiling.`,
    answer: `Don't infer it from the weights alone -- read the constraint's dual value (shadow price) from the optimizer's solution. A binding constraint has a nonzero dual value quantifying how much the objective would improve if you relaxed it by one unit; a non-binding one has a dual value of zero. If several tech names sit below their individual 5% cap at once while the sector cap's dual value is nonzero, the sector limit is doing the rationing, not any single name's own cap.`,
    python: `import cvxpy as cp
import numpy as np

n = 5
mu = np.array([0.08, 0.07, 0.06, 0.05, 0.04])  # expected returns, 3 are "tech"
is_tech = np.array([1, 1, 1, 0, 0])

w = cp.Variable(n, nonneg=True)
name_cap = cp.Parameter(nonneg=True, value=0.05)
sector_cap = cp.Parameter(nonneg=True, value=0.25)

name_constraint = w <= name_cap
sector_constraint = is_tech @ w <= sector_cap
budget_constraint = cp.sum(w) == 1.0

prob = cp.Problem(cp.Maximize(mu @ w), [name_constraint, sector_constraint, budget_constraint])
prob.solve()

print(w.value)                         # some tech names sit below 0.05 even though mu favors them
print(name_constraint.dual_value)      # near zero for those names -- their OWN cap isn't binding
print(sector_constraint.dual_value)    # nonzero -- the sector cap is the thing rationing them`,
    trap: `Trying to diagnose this by relaxing one constraint at a time and re-solving, then eyeballing whether the weights changed. That works but wastes a solve and can mislead near a boundary where relaxing either constraint slightly changes the answer; the dual value from a single solve gives you the same answer for free and quantifies the magnitude, not just the direction.`,
    followUp: `The sector cap's dual value turns out to be small relative to the name cap's, even though tech names are visibly rationed. What does a small-but-nonzero dual value tell the PM about whether it's worth the operational cost of loosening that sector cap?`,
  },
  {
    id: "qr-portfolio-20261015-naive-inverse-vol-correlated-cluster",
    module: "portfolio",
    title: "Naive inverse-vol weighting hides concentration within a correlated cluster",
    difficulty: "core",
    question: `You build a "risk parity" portfolio across 10 individual tech stocks by weighting each one inversely to its own volatility, so every name contributes roughly equal risk on a standalone basis. Your PM looks at it and says it isn't actually risk parity at all. What did the naive approach miss?`,
    thinking: `Inverse-vol weighting equalizes each position's STANDALONE variance contribution, but that's not the same as each position's contribution to total PORTFOLIO risk once correlations are in the picture. If several names are highly correlated with each other -- same supply chain, same macro factor -- their risks stack instead of diversifying away, so a cluster of names each "contributing equally" in isolation can collectively dominate total portfolio variance. True risk parity needs to equalize each position's MARGINAL contribution to portfolio risk, which depends on its covariance with the whole book (weight times cov(position, portfolio), normalized by portfolio vol) -- not its variance taken alone. That naturally down-weights a crowded, correlated cluster relative to naive inverse-vol, which has no way to see the cluster at all.`,
    answer: `Inverse-vol weighting only equalizes each position's standalone variance; it's blind to correlation. A cluster of highly correlated names can each look like they contribute equal risk alone while collectively dominating total portfolio variance because their risks stack rather than diversify. Genuine risk parity equalizes each position's marginal contribution to portfolio risk -- weight times its covariance with the whole book, normalized by portfolio vol -- which naturally down-weights a crowded correlated cluster that naive inverse-vol can't see.`,
    python: `import numpy as np
import pandas as pd

tickers = ["T1", "T2", "T3", "T4", "T5"]  # T1-T3 are correlated semis, T4-T5 are unrelated
vols = np.array([0.30, 0.30, 0.30, 0.30, 0.30])  # identical standalone vols by construction
corr = np.array([
    [1.00, 0.85, 0.80, 0.05, 0.00],
    [0.85, 1.00, 0.82, 0.02, 0.05],
    [0.80, 0.82, 1.00, 0.00, 0.03],
    [0.05, 0.02, 0.00, 1.00, 0.10],
    [0.00, 0.05, 0.03, 0.10, 1.00],
])
cov = np.outer(vols, vols) * corr

# naive "risk parity": inverse vol, renormalized -- since vols are EQUAL here,
# this collapses to plain equal weight, which already hints at the problem
w_naive = (1 / vols) / (1 / vols).sum()

port_var = w_naive @ cov @ w_naive
marginal_contrib = cov @ w_naive                       # d(port_var)/d(w_i), up to a factor of 2
risk_contrib = w_naive * marginal_contrib / port_var    # each name's SHARE of total portfolio variance

print(pd.Series(risk_contrib, index=tickers))
# T1, T2, T3 each contribute far MORE than 1/5 of total risk despite "equal"
# inverse-vol weights -- their correlation with each other means they stack
# instead of diversifying`,
    trap: `Confirming risk parity by checking that each position's OWN standalone volatility times its weight looks equal across names. That's necessary for naive inverse-vol weighting by definition -- it's circular, and it never tests whether those risks are actually independent or a stacked, correlated bet in disguise.`,
    followUp: `How would you adjust the weights so each name's TRUE marginal contribution to portfolio variance -- not just its standalone vol -- comes out equal, given the correlation structure above?`,
  },
  {
    id: "qr-portfolio-20261016-ledoit-wolf-shrinkage-covariance",
    module: "portfolio",
    title: "Ledoit-Wolf covariance shrinkage vs the raw sample covariance when the number of names approaches the number of observations",
    difficulty: "hard",
    question: `You're building a minimum-variance portfolio over 400 names using 500 days of returns. The sample covariance matrix inverts without error, but the optimizer's weights look extreme and swing wildly if you add just one more day of data. What's actually going on, and how does shrinkage fix it?`,
    thinking: `With N=400 names and T=500 observations, the sample covariance matrix is only barely full rank, and its SMALLEST eigenvalues in particular are dominated by estimation noise rather than genuine structure -- there simply isn't enough data per name to pin those directions down precisely. A minimum-variance optimizer's entire job is to seek out and heavily overweight whatever combination of assets APPEARS lowest-variance, which is exactly the direction where a noisy small eigenvalue is most likely to have UNDERSTATED true risk by chance. The optimizer is therefore optimizing against noise, not signal, which is why the resulting weights are extreme and unstable to small data changes. Ledoit-Wolf shrinkage pulls the sample covariance toward a simpler, lower-variance-to-estimate target (a scaled identity matrix, or a factor-model covariance), trading a controlled amount of bias for a large reduction in estimation variance -- precisely the bias-variance tradeoff, concentrated where the optimizer is most dangerously sensitive: the smallest eigenvalues.`,
    answer: `The sample covariance is dominated by estimation noise once N is close to T, especially in its smallest eigenvalues, and a min-variance optimizer specifically seeks out and overweights those noisy, spuriously-low-variance directions -- so the "optimal" weights are really overfitting noise, which is why they're unstable across small data changes. Ledoit-Wolf shrinkage pulls the sample covariance toward a structured target like a scaled identity or factor-model covariance, trading a little bias for a large cut in estimation variance, which stabilizes exactly the smallest eigenvalues the optimizer is most sensitive to.`,
    python: `import numpy as np
from sklearn.covariance import LedoitWolf

rng = np.random.default_rng(2)
n_assets, n_obs = 400, 500
# simulate returns with a simple one-factor structure plus idiosyncratic noise
factor = rng.normal(0, 0.01, n_obs)
loadings = rng.normal(1, 0.3, n_assets)
idio = rng.normal(0, 0.015, (n_obs, n_assets))
returns = idio + np.outer(factor, loadings)

sample_cov = np.cov(returns, rowvar=False)
lw_cov = LedoitWolf().fit(returns).covariance_

sample_eigs = np.linalg.eigvalsh(sample_cov)
lw_eigs = np.linalg.eigvalsh(lw_cov)

print("smallest sample eigenvalue:", sample_eigs[0])
print("smallest Ledoit-Wolf eigenvalue:", lw_eigs[0])
# the shrunk matrix's smallest eigenvalue sits meaningfully higher --
# exactly the direction a min-variance optimizer would otherwise chase`,
    trap: `Checking that the sample covariance matrix inverts cleanly (no error, a finite condition number) and treating that as proof it's safe to feed directly into a min-variance optimizer -- invertibility only means the matrix is technically full rank, not that its smallest eigenvalues are estimated with any real precision.`,
    followUp: `How would you choose the shrinkage intensity instead of trusting Ledoit-Wolf's automatic estimate, and what would make you want MORE shrinkage than its default?`,
  },
  {
    id: "qr-portfolio-20261017-pairwise-covariance-missing-data-psd",
    module: "portfolio",
    title: "Computing covariance pairwise over each pair's own overlapping dates can produce a matrix that isn't positive semi-definite",
    difficulty: "warmup",
    question: `You build a covariance matrix for 50 names by computing each pairwise covariance using only the dates where BOTH of those two names have a return (some names have gaps from different listing dates and halts). Your optimizer then throws an error about a non-positive-semi-definite matrix. Why does computing it this way break that property?`,
    thinking: `A real covariance matrix, computed the standard way from one shared, complete data matrix (same dates for every column), is guaranteed to be positive semi-definite (PSD) -- that's a mathematical property of the formula itself, not something you have to check for separately. The moment you compute each pairwise entry using a DIFFERENT subset of dates, because different pairs of names have different overlapping gaps, the resulting matrix is no longer built from one consistent underlying dataset -- it's a patchwork of estimates, each individually valid on its own two columns, that don't collectively have to satisfy the PSD property anymore. This is exactly the kind of bug that doesn't show up until something downstream, like a mean-variance optimizer needing a Cholesky decomposition, tries to do something that REQUIRES PSD-ness and throws a hard error instead of a wrong-but-silent number -- which, honestly, is the best-case outcome, since a silent wrong number is worse. The standard fixes: restrict to the common date window for all names at once (fewer dates, but one consistent sample), use a missing-data-aware estimator designed for this, or apply shrinkage afterward, which pulls the matrix back toward a target that IS guaranteed PSD.`,
    answer: `A covariance matrix is only guaranteed positive semi-definite when every entry comes from one consistent, shared sample of dates. Computing each pairwise entry over that pair's own overlapping dates breaks that guarantee, because the resulting matrix is a patchwork of estimates from different underlying samples rather than one coherent dataset. Fix it by restricting all names to one common date window, using a missing-data-aware estimator, or applying shrinkage toward a target that's PSD by construction.`,
    python: `import pandas as pd
import numpy as np

returns = pd.DataFrame({
    "A": [0.01, 0.02, np.nan, -0.01, 0.015],
    "B": [np.nan, 0.015, 0.005, -0.008, 0.01],
    "C": [0.012, 0.018, 0.004, np.nan, 0.009],
})

# pairwise: pandas' default .cov() computes each entry over that PAIR's own
# overlapping non-NaN dates -- different entries can come from different date sets
pairwise_cov = returns.cov()
eigenvalues = np.linalg.eigvalsh(pairwise_cov)
print("pairwise min eigenvalue:", eigenvalues.min())   # can go negative -> not PSD

# fix: use one common window so every entry comes from the SAME dates
common = returns.dropna()
common_cov = common.cov()
print("common-window min eigenvalue:", np.linalg.eigvalsh(common_cov).min())   # >= 0`,
    trap: `pandas' DataFrame.cov() defaults to exactly this pairwise behavior (min_periods applies per pair, not globally) -- it's the convenient default, not a safe one, and it will run without complaint right up until something downstream needs the matrix to actually be PSD.`,
    followUp: `You switch to the common-window approach and now only have 60 overlapping days for a 50-name universe -- fewer observations than names. What specifically goes wrong with the resulting covariance matrix's rank, and why does that also break a mean-variance optimizer?`,
  },
  {
    id: "qr-portfolio-20261018-portfolio-beta-weighted-average-vs-regression",
    module: "portfolio",
    title: "Portfolio beta as the weighted average of position betas vs regressing portfolio returns directly",
    difficulty: "warmup",
    question: `You need your book's overall beta to the market. One analyst computes it as the weight-weighted average of each position's own individually-estimated beta. Another regresses the portfolio's own daily returns directly against the market. Do these two methods give the same number, and if not, which one should you trust more?`,
    thinking: `In exact theory, portfolio beta IS the weighted average of the individual betas -- that's just linearity of covariance, true by construction with no approximation. In practice the two numbers usually differ, and the gap tells you something real: it comes from ESTIMATION error in each individual beta. Every single-name beta is itself a noisy regression estimate with its own standard error; weight-averaging n noisy estimates together doesn't obviously cancel their errors the way averaging n independent noise terms would, because those errors are often correlated across names (shared estimation window, shared market-return history) and can be systematically biased in the same direction. Regressing the portfolio's own returns directly against the market, by contrast, only has ONE regression's worth of estimation noise, not n of them summed up, and automatically captures a true consequence of weighted averaging that individual-beta estimation can miss: covariances and idiosyncratic noise partially cancel across positions in exactly the right proportion, because the portfolio return series IS that already-netted-out signal.`,
    answer: `Mathematically they're identical if betas are known exactly, since portfolio beta is just the weight-weighted average by linearity of covariance. In practice they diverge because each single-name beta carries its own estimation noise, and those noise terms don't independently cancel across n names (they often share the same estimation window and market history). Direct regression of the portfolio's own realized returns against the market has only one regression's worth of noise and is generally the more reliable number to report.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
market = rng.normal(0, 0.01, 500)
names = ["A", "B", "C"]
true_betas = {"A": 1.2, "B": 0.8, "C": 1.0}
weights = {"A": 0.5, "B": 0.3, "C": 0.2}

returns = pd.DataFrame({
    name: true_betas[name] * market + rng.normal(0, 0.015, 500)  # idiosyncratic noise
    for name in names
})

# method 1: weighted average of each name's OWN estimated beta (n noisy regressions)
est_betas = {name: np.polyfit(market, returns[name], 1)[0] for name in names}
weighted_avg_beta = sum(weights[n] * est_betas[n] for n in names)

# method 2: one regression of the PORTFOLIO's own return series against the market
port_returns = sum(weights[n] * returns[n] for n in names)
direct_beta = np.polyfit(market, port_returns, 1)[0]

print(round(weighted_avg_beta, 3), round(direct_beta, 3))
# close, not identical -- the gap is purely estimation noise across n betas vs one`,
    trap: `Assuming any gap between the two methods must mean one of them has a bug -- both are valid estimators of the same true quantity, and a small, persistent gap is expected estimation variance, not a sign something is broken.`,
    followUp: `You have 3 names here, with a shared 500-day estimation window. If you instead had 300 names, would you expect the weighted-average-of-betas method to get noisier, less noisy, or stay about the same relative to the direct-regression method, and why?`,
  },
  {
    id: "qr-portfolio-20261019-dollar-neutral-vs-beta-neutral",
    module: "portfolio",
    title: "Dollar-neutral vs beta-neutral long-short construction",
    difficulty: "core",
    question: `You run a long-short equity book and want zero net market exposure. One version of "neutral" is making the dollar value of your longs exactly equal to your shorts (dollar-neutral). Another is making the weighted beta of your longs equal the weighted beta of your shorts (beta-neutral). Are these the same thing, and what actually happens to your book in a sharp market selloff if you only did the first one?`,
    thinking: `Dollar-neutral only guarantees that the DOLLAR AMOUNTS on each side match -- it says nothing about how sensitive those dollars are to the market. If your long book happens to be full of high-beta names (growth, small-cap) and your short book happens to be full of low-beta names (utilities, staples) -- which can happen entirely by accident, just from which names your signal liked on each side -- then a dollar-neutral book still has meaningfully positive NET beta exposure: it isn't "market neutral" in any exposure sense, even though the two legs are the same size in dollars. Beta-neutral directly targets the thing that actually matters in a selloff: weighting each side so the portfolio's overall sensitivity to the market factor nets to roughly zero, a genuinely different constraint from matching dollar amounts, and the two only coincide by coincidence rather than by construction. In practice most books target both simultaneously, but if forced to pick one as the real hedge against a broad selloff, beta-neutral is the one doing the actual work.`,
    answer: `They're different constraints that only coincide by coincidence. Dollar-neutral matches the dollar size of longs and shorts but says nothing about market sensitivity; if the long book skews high-beta and the short book low-beta, a dollar-neutral portfolio still carries real net market exposure. Beta-neutral directly targets zero weighted-average beta across the two legs, which is the constraint that actually protects against a broad selloff. Most books aim for both, but beta-neutral is the one doing the real hedging work.`,
    trap: `Treating "dollar-neutral" as a synonym for "market-neutral" -- a common shorthand in casual conversation, but the two can diverge meaningfully whenever the long and short legs have systematically different average betas, which happens often since a long-short signal frequently sorts on characteristics (value, momentum, size) that are themselves correlated with beta.`,
    followUp: `You rebalance to beta-neutral using betas estimated over the trailing year. A month later, several of your short names' betas have drifted up sharply after a sector-wide re-rating. Does yesterday's beta-neutral portfolio stay beta-neutral today without a fresh beta estimate, and how would you detect the drift between rebalances?`,
  },
  {
    id: "qr-portfolio-20261020-mean-variance-error-maximizer",
    module: "portfolio",
    title: "Mean-variance optimizers as 'error maximizers': tiny changes in expected-return estimates produce wildly different optimal weights",
    difficulty: "core",
    question: `You run a textbook mean-variance optimizer on 50 names using your best estimates of expected return and covariance. A colleague points out the resulting weights are wildly concentrated in just 3-4 names with the highest estimated expected returns, and warns this isn't really "optimal" in any sense you should trust. What's the actual mechanism behind that warning?`,
    thinking: `Mean-variance optimization is mathematically correct given its inputs, but it has no way to distinguish a genuinely higher expected return from a return estimate that's simply noisier or happens to be higher due to estimation error -- and the optimizer's objective actively SEEKS OUT whichever combination of inputs looks best, which means it disproportionately latches onto exactly the names whose expected-return estimates have the largest positive estimation error. This is Michaud's "error maximization" critique: optimization amplifies estimation noise rather than averaging it out, because unlike a simple average, an optimizer's job is specifically to find and exploit whatever inputs look most favorable. The practical fix isn't abandoning mean-variance, it's making it less sensitive to any single noisy estimate: shrinking expected returns toward a common prior (Black-Litterman is the standard version), constraining weight concentration, or resampling inputs and averaging many optimizations together instead of trusting one single-shot optimization on point estimates.`,
    answer: `A mean-variance optimizer doesn't know which inputs are noisy -- it just finds whatever weights the GIVEN numbers say are best, which means it disproportionately bets on names whose expected-return estimate happens to have the largest positive estimation error, not necessarily the names with the truly highest expected return. This is Michaud's "error maximization": optimization amplifies estimation noise instead of averaging it away. The fix is making the optimizer less sensitive to any single point estimate -- shrink expected returns toward a common prior (Black-Litterman), constrain concentration, or average over many resampled optimizations rather than trusting one single-shot result.`,
    python: `import numpy as np

rng = np.random.default_rng(9)
n = 50

true_mu = np.full(n, 0.06)          # every name genuinely has the SAME true expected return
noisy_mu = true_mu + rng.normal(0, 0.03, n)   # but your ESTIMATES are noisy around that truth
cov = np.eye(n) * 0.04**2           # simple uncorrelated-risk case for clarity

# naive mean-variance: weights proportional to cov^-1 @ mu -- here cov is
# diagonal, so weight_i is proportional to mu_i / var_i
raw_weights = np.linalg.solve(cov, noisy_mu)
weights = raw_weights / raw_weights.sum()

print("top 4 weights:", np.sort(weights)[-4:])
print("sum of top 4 weights:", np.sort(weights)[-4:].sum())
# concentrated almost entirely in names whose NOISE happened to push the
# estimate up -- even though every name's TRUE expected return is identical

shrunk_mu = 0.5 * noisy_mu + 0.5 * true_mu.mean()   # shrink toward the cross-sectional prior
shrunk_weights = np.linalg.solve(cov, shrunk_mu)
shrunk_weights /= shrunk_weights.sum()
print("top 4 shrunk weights:", np.sort(shrunk_weights)[-4:])
# noticeably less concentrated once expected returns are pulled toward a common prior`,
    trap: `Treating a concentrated, high-conviction-looking optimizer output as evidence the optimizer "found real alpha" in those names, rather than checking whether the concentration is just tracking which expected-return inputs happened to carry the most favorable estimation noise.`,
    followUp: `Black-Litterman shrinks toward the market-implied equilibrium return rather than a flat cross-sectional average. Why might that specific choice of prior be more defensible than shrinking toward a simple average, especially once names have genuinely different risk characteristics?`,
  },
  {
    id: "qr-portfolio-20261021-sector-neutral-country-exposure-leak",
    module: "portfolio",
    title: "A sector-neutral optimizer with no country constraint can quietly build a large net country bet in a global universe",
    difficulty: "hard",
    question: `Your long-short equity optimizer is constrained to be dollar-neutral and sector-neutral across a global developed-markets universe. After a rebalance, the book ends up net long Japan and net short Europe by a sizeable margin, even though nothing in the signal or the optimizer explicitly targets country. How did that happen, and is it a bug?`,
    thinking: `Sector-neutral only constrains net exposure WITHIN each sector bucket -- it says nothing about how that bucket's longs and shorts are distributed geographically. If the signal happens to rank Japanese financials higher than European financials this month, the optimizer can satisfy sector-neutrality perfectly (net zero in Financials) while still being long Japan and short Europe inside that one bucket, and if the same pattern repeats across several sector buckets, the uncontrolled dimension accumulates into a real, unintended net country bet. This isn't a bug -- the optimizer did exactly what it was told. It's a missing constraint: you only neutralized the risk dimensions you explicitly listed, and any dimension correlated with the signal but not explicitly constrained is fair game for the optimizer to load up on. The fix is either an explicit country or region neutrality constraint alongside sector, or at minimum checking after the fact whether the signal carries an unintentional geographic tilt worth knowing about.`,
    answer: `Sector-neutral only zeroes net exposure within each sector bucket -- it says nothing about how the longs and shorts in that bucket split across any other dimension, like country. If the signal ranks one country's names higher within several sector buckets this month, that unconstrained dimension accumulates into a real net country bet even though the optimizer did exactly what it was told. Add an explicit country or region neutrality constraint, since neutralizing one dimension never implies neutralizing a correlated one you didn't list.`,
    python: `import numpy as np
import pandas as pd

names = pd.DataFrame({
    "name": ["JP_Bank", "JP_Tech", "EU_Bank", "EU_Tech"],
    "sector": ["Financials", "Tech", "Financials", "Tech"],
    "country": ["Japan", "Japan", "Europe", "Europe"],
    "signal": [2.0, 1.0, -2.0, -1.0],   # signal happens to favor Japan in both sectors
})

# naive equal-and-opposite weighting within each sector bucket -- sector-neutral by construction
names["weight"] = names.groupby("sector")["signal"].transform(lambda s: s - s.mean())

by_sector = names.groupby("sector")["weight"].sum()
by_country = names.groupby("country")["weight"].sum()

print("net by sector: ", by_sector.to_dict())   # ~0 in every sector
print("net by country:", by_country.to_dict())  # large, unconstrained net Japan vs Europe`,
    trap: `Treating this as an optimizer bug and trying to "fix" it by re-running with different solver settings, instead of recognizing it as a genuinely missing constraint -- any risk dimension you didn't explicitly list is fair game for the optimizer to load up on if it's even weakly correlated with the signal.`,
    followUp: `You add the country constraint and the unintended bet disappears, but gross turnover goes up noticeably at every rebalance. Why would adding ONE more neutrality constraint, on top of sector, systematically increase turnover rather than just reshuffling the same trades?`,
  },
  {
    id: "qr-portfolio-20261022-hhi-effective-number-of-names",
    module: "portfolio",
    title: "Measuring portfolio concentration with the Herfindahl-Hirschman Index and effective number of names, not just a position count",
    difficulty: "warmup",
    question: `Two long-only portfolios both hold exactly 50 names. Is "number of positions" actually telling you how concentrated they are? What's a better single number, and how do you compute it?`,
    thinking: `A raw position count treats a portfolio that's 2% in every one of 50 names identically to one that's 90% in a single name and a sprinkle of 2% positions in the other 49 -- both "have 50 positions," but they carry wildly different concentration risk. The Herfindahl-Hirschman Index (HHI) fixes this by summing the squared weight of every position, sum(w_i^2), which punishes large weights disproportionately because squaring amplifies them relative to small ones. HHI alone is a bit hard to interpret on its own, so the standard transform is the effective number of names, 1/HHI: for an equally-weighted portfolio of N names, HHI is exactly 1/N, so 1/HHI recovers N exactly -- the effective number of names equals the real number of names only when weights are perfectly equal. The moment weights become uneven, 1/HHI drops below the raw position count, and the gap between the two numbers is exactly the concentration signal: a 50-name portfolio with an effective count of 8 is, in every risk-relevant sense, behaving like an 8-name book wearing a 50-name costume.`,
    answer: `Position count ignores how weight is distributed across those positions. The Herfindahl-Hirschman Index, sum of squared weights, captures that: it equals 1/N for an equally-weighted book and rises toward 1 as weight concentrates into fewer names. Taking 1/HHI gives the "effective number of names" -- it equals the raw position count only when weights are equal, and the gap between the two numbers is exactly how concentrated the book really is.`,
    python: `import numpy as np

# both books hold 50 names, but weight is distributed very differently
even_weights = np.full(50, 1 / 50)
skewed_weights = np.concatenate([[0.5], np.full(49, 0.5 / 49)])

def hhi_and_effective_n(weights: np.ndarray) -> tuple[float, float]:
    hhi = np.sum(weights ** 2)
    return hhi, 1 / hhi

even_hhi, even_eff_n = hhi_and_effective_n(even_weights)
skewed_hhi, skewed_eff_n = hhi_and_effective_n(skewed_weights)

print(f"even book:   HHI={even_hhi:.4f}, effective names={even_eff_n:.1f}")
print(f"skewed book: HHI={skewed_hhi:.4f}, effective names={skewed_eff_n:.1f}")
# both show "50 positions" on a trade blotter, but the skewed book behaves
# like a ~4-name portfolio once weight concentration is actually accounted for`,
    trap: `Reporting the raw position count as a concentration metric in a risk memo -- it's a valid liquidity or operational-complexity metric (more names means more lines to trade and monitor), but it says nothing about how much risk is actually bunched into a handful of large bets.`,
    followUp: `If you compute HHI on GROSS dollar weights for a long-short book instead of on signed weights, does a large long position and a large offsetting short in the same name get treated as concentrated, diversifying, or does it depend on which weight convention you used?`,
  },
  {
    id: "qr-portfolio-20261023-sleeve-netting-hides-gross-risk",
    module: "portfolio",
    title: "Netting two sleeves' opposite orders in the same name saves execution cost, but netting their POSITIONS for risk reporting hides how much gross risk each is actually running",
    difficulty: "core",
    question: `Sleeve A's model wants to buy 10,000 shares of XYZ today. Sleeve B, trading an entirely independent model, wants to sell 10,000 shares of the same name. Your desk nets this internally and sends zero net order to the broker, saving the full round-trip cost. Your end-of-day risk report shows XYZ's net position as unchanged. Is that an accurate picture of the firm's risk in XYZ, and what's missing?`,
    thinking: `There are two different things called "netting" here and only one of them is about risk. Netting the ORDERS before sending to the broker is purely an execution optimization: it genuinely saves cost and market impact, and it's correct because the firm really does want zero net change in its XYZ shares today. Netting the POSITIONS for risk reporting is a different claim entirely -- it implicitly says "there is no risk here," when in fact two independent models each have a real, live 10,000-share directional bet in XYZ that happen to offset TODAY but have no reason to stay offsetting tomorrow. If Sleeve A's model flips bearish first, you wake up to a 20,000-share net long with zero warning, because the risk report only ever showed a flat position and never surfaced the GROSS exposure that was sitting there the whole time. The fix is to track and limit gross exposure per name summed ACROSS sleeves (sum of absolute position per sleeve, not the netted total), in addition to -- not instead of -- the netted number used for execution and for the firm's actual P&L.`,
    answer: `No -- the net position only reflects execution netting, which is a legitimate cost-saving optimization, but it hides that two independent models each hold a real 10,000-share directional view in the same name. Those views have no reason to stay offsetting; if one flips, the firm's net exposure in that name can jump overnight with no warning from a risk report that only ever showed the netted total. Track and limit GROSS exposure per name, summed across sleeves (sum of each sleeve's absolute position), alongside the netted number used for execution and P&L -- not as a replacement for it.`,
    python: `import pandas as pd

sleeve_positions = pd.DataFrame({
    "sleeve": ["A", "B", "C"],
    "xyz_shares": [10_000, -10_000, 2_000],   # A long, B short, C a small independent long
})

net_position = sleeve_positions["xyz_shares"].sum()
gross_position = sleeve_positions["xyz_shares"].abs().sum()

print(net_position)     # 2,000 -- looks like a small, unremarkable position
print(gross_position)   # 22,000 -- the real combined directional exposure across sleeves

# the risk that matters: what happens if Sleeve A's view flips tomorrow
sleeve_positions.loc[sleeve_positions["sleeve"] == "A", "xyz_shares"] = -10_000
print(sleeve_positions["xyz_shares"].sum())   # -18,000 overnight, from a "flat-looking" 2,000`,
    trap: `Reading "net position is small or flat" as "risk in this name is small" -- the net number only tells you today's offset, not the size or independence of the underlying bets that happen to be offsetting, which is exactly the information you need to anticipate what happens when they stop offsetting.`,
    followUp: `If each sleeve runs on a different capital base, how would you define a gross-exposure limit per name across sleeves that's actually comparable -- raw share count, dollar notional, or something scaled to each sleeve's own capital?`,
  },
  {
    id: "qr-portfolio-20261024-factor-exposure-additivity-inconsistent-beta-windows",
    module: "portfolio",
    title: "Aggregating position-level betas estimated from DIFFERENT regression windows into one portfolio beta silently breaks the additivity that makes the aggregation valid in the first place",
    difficulty: "core",
    question: `You compute portfolio beta as the weighted sum of each position's own beta, sum(w_i * beta_i). One analyst's names were all estimated with 1-year daily regressions, but a recently-added sleeve's betas came from a vendor using 5-year monthly regressions. Is the combined weighted-average beta still meaningful?`,
    thinking: `The weighted-sum shortcut works at all because of a specific mathematical fact -- portfolio beta really IS the exposure-weighted average of position betas when every beta is estimated against the SAME benchmark over the SAME window with the SAME frequency, because then each beta is a comparable, consistently-defined slope coefficient and the weights are doing the only real work. The instant you mix betas estimated on different windows or frequencies, you're no longer averaging the same quantity -- a 5-year monthly beta and a 1-year daily beta for genuinely identical underlying exposure can differ meaningfully just from estimation window and frequency alone, so the sum is contaminated by a measurement artifact, not a true cross-sectional average of market sensitivity. The practical fix is unglamorous: re-estimate every position's beta the same way, on the same benchmark, window, and frequency, before combining -- the aggregation formula was never broken, the inputs were just not comparable.`,
    answer: `No -- the weighted-average-beta shortcut is only valid when every input beta is estimated consistently (same benchmark, window, and frequency), because that's what makes "beta" a comparable quantity across names in the first place. Mixing a 1-year daily estimate with a 5-year monthly one combines two different measurements of market sensitivity, not two consistent exposures, so the resulting number reflects estimation-window artifacts as much as real risk. Re-estimate every position on a common window and frequency before aggregating.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 252
mkt = rng.normal(0, 0.01, n)

# same true beta of 1.2 for both names, but one is estimated on a noisy short daily window,
# the other on an effectively smoother series -- illustrating the measurement gap, not a real
# difference in exposure
true_beta = 1.2
name_a_daily = true_beta * mkt + rng.normal(0, 0.02, n)           # 1yr daily, noisy
name_b_smoother_proxy = true_beta * mkt + rng.normal(0, 0.005, n)  # stand-in for a smoother estimate

beta_a = np.cov(name_a_daily, mkt)[0, 1] / np.var(mkt)
beta_b = np.cov(name_b_smoother_proxy, mkt)[0, 1] / np.var(mkt)
print(round(beta_a, 2), round(beta_b, 2))   # both land near 1.2, but each estimate's noise level
                                              # (and in practice its estimation window) differs

# fix: re-estimate everything the SAME way before combining into a portfolio number
weights = pd.Series({"A": 0.6, "B": 0.4})
betas = pd.Series({"A": beta_a, "B": beta_b})
portfolio_beta = (weights * betas).sum()
print(round(portfolio_beta, 3))`,
    trap: `Treating "beta" as a single well-defined number for a stock, interchangeable across any source, instead of as the output of a specific estimation choice (benchmark, window, frequency) that must match across every position before they can be legitimately averaged together.`,
    followUp: `If the vendor-supplied 5-year monthly betas are the only ones available for a sleeve you don't control, is there a defensible way to adjust them toward comparability with your own 1-year daily estimates, short of re-running the regression yourself?`,
  },
  {
    id: "qr-portfolio-20261025-zero-alpha-hedge-asset",
    module: "portfolio",
    title: "Why a mean-variance optimizer takes a large position in an asset with zero expected alpha",
    difficulty: "core",
    question: `You run a mean-variance optimizer over a small universe and notice it assigns a sizeable short position to an asset whose expected return input you set to exactly zero. Is that a bug, and what is the optimizer actually doing with that asset?`,
    thinking: `Not necessarily a bug -- mean-variance optimization doesn't size a position by that asset's own expected return in isolation, it sizes every position by how it affects the PORTFOLIO's total expected return relative to total variance, and an asset with zero alpha can still be hugely useful purely for its correlation structure with the other positions. If it's highly correlated with a position you're already long for alpha reasons, shorting it against that position cancels out a chunk of unwanted variance -- effectively a cheap hedge -- while giving up zero expected return to do so, a pure risk reduction with no return cost. That's exactly the kind of trade the optimizer is designed to find and a human screening by "which names have alpha" would never spot. The thing actually worth checking isn't whether this is allowed, it's whether the covariance estimate driving that correlation is itself reliable, since the optimizer leans hardest on exactly the correlations it's currently most confident about, which are often the noisiest ones in a short, small sample.`,
    answer: `Not a bug -- mean-variance optimization sizes every position by its effect on total portfolio variance, not by its own expected return in isolation, so a zero-alpha asset that's correlated with an existing alpha position can be used purely as a hedge: shorting it cancels some of that position's variance at zero expected-return cost. What's worth auditing instead is whether the covariance estimate behind that correlation is reliable -- the optimizer leans hardest on exactly the estimates it's most confident in, which tend to be the noisiest ones in a small, short-history sample.`,
    python: `import numpy as np

# two assets: A has genuine alpha, B has none but is highly correlated with A
mu = np.array([0.08, 0.00])          # expected returns -- B contributes zero on its own
vol = np.array([0.20, 0.22])
corr = 0.85                          # B moves closely with A
cov = np.array([
    [vol[0] ** 2,              corr * vol[0] * vol[1]],
    [corr * vol[0] * vol[1],   vol[1] ** 2],
])

# unconstrained mean-variance weights: w* proportional to inv(cov) @ mu
inv_cov = np.linalg.inv(cov)
raw_weights = inv_cov @ mu
weights = raw_weights / np.abs(raw_weights).sum()   # normalize to a readable scale
print(weights.round(3))
# B gets a meaningfully negative weight despite zero expected return of its own --
# it's being used to hedge away part of A's variance, not for its own alpha

# sanity check: the hedged portfolio's variance is lower than holding A alone
var_a_alone = vol[0] ** 2
var_hedged = weights @ cov @ weights
print(round(var_a_alone, 4), round(var_hedged, 4))`,
    trap: `"Fixing" this by zeroing out or capping any position whose own expected-return input is zero, on the assumption that the optimizer must be misreading the inputs -- that constraint throws away exactly the hedging benefit the optimizer correctly found, and the actual thing to double check is the covariance estimate, not the optimizer's logic.`,
    followUp: `If the correlation estimate between A and B is based on only 60 days of noisy data, how would you decide whether to trust this hedge trade at full size, scale it down, or treat it as likely a covariance estimation artifact?`,
  },
  {
    id: "qr-portfolio-20261026-uniform-vs-partial-scaling",
    module: "portfolio",
    title: "Uniform position scaling preserves risk contributions; trimming only the largest names does not",
    difficulty: "core",
    question: `Your book is running slightly over its gross exposure cap and you need to trim it back down by 5%. One junior PM suggests just cutting the five largest positions until gross exposure is back in bounds. Why is uniformly scaling every position down by the same factor usually the better choice?`,
    thinking: `Think about what gross exposure scaling does to risk, not just notional. If you scale every position by the same factor k, the whole weight vector is multiplied by k, and since portfolio variance is a quadratic form w' Sigma w, total portfolio variance scales by exactly k squared -- every position's proportional contribution to total risk is completely unchanged, you've just shrunk the whole book uniformly. Cutting only the five largest positions instead changes the portfolio's actual risk composition: if those five happen to be the most diversifying, high-idiosyncratic-vol names, trimming them concentrates the book's remaining risk into whatever is left, and the resulting portfolio can have lower gross notional but higher concentration risk than before the trim. Uniform scaling is risk-neutral by construction; selective trimming is an active decision about which bets to keep, and should only be made deliberately, not as a mechanical side effect of hitting an exposure limit.`,
    answer: `Uniform scaling multiplies every weight by the same factor, which shrinks total portfolio variance by that factor squared while leaving every position's proportional risk contribution exactly unchanged -- it's a risk-neutral way to delever. Cutting only the largest positions instead changes the portfolio's actual risk composition, and can leave you with lower gross notional but a more concentrated, riskier remaining book if the trimmed names happened to be the most diversifying ones. Only trim selectively when that's a deliberate call on which bets to keep, not as a side effect of hitting a gross cap.`,
    python: `import numpy as np

weights = np.array([0.30, 0.25, 0.20, 0.15, 0.10])
vols = np.array([0.15, 0.18, 0.22, 0.30, 0.35])
corr = np.full((5, 5), 0.2)
np.fill_diagonal(corr, 1.0)
cov = np.outer(vols, vols) * corr

def portfolio_var(w: np.ndarray) -> float:
    return w @ cov @ w   # the quadratic form w' Sigma w

base_var = portfolio_var(weights)

# RIGHT: uniform scaling -- every proportional risk contribution is preserved,
# total variance shrinks by exactly the scale factor squared
scaled_uniform = weights * 0.90
var_uniform = portfolio_var(scaled_uniform)
print(round(var_uniform / base_var, 4))   # ~0.81 == 0.90 squared, exactly as predicted

# WRONG (for a mechanical exposure-cap trim): cutting only the two largest positions
# to hit a similar gross reduction changes risk COMPOSITION, not just its level
scaled_selective = weights.copy()
scaled_selective[:2] *= 0.70
print(round(portfolio_var(scaled_selective) / base_var, 4))   # not a clean square-law result`,
    trap: `Assuming any way of hitting the same gross exposure number is risk-equivalent -- gross notional and portfolio variance are related but not interchangeable, and two trims that produce an identical gross exposure reduction can leave very different risk profiles behind.`,
    followUp: `If the five largest positions are also the five most correlated with each other (a crowded sector bet), does that change which trimming approach you'd actually prefer?`,
  },
  {
    id: "qr-portfolio-20261027-turnover-constrained-rebalance",
    module: "portfolio",
    title: "A hard turnover cap forces a portfolio away from its target weights for multiple periods -- measuring the resulting tracking error cost",
    difficulty: "core",
    question: `Your optimizer computes new target weights every day, but a hard constraint caps total turnover at 5% of portfolio value per day to control trading costs. Prices move and signals update daily, so the portfolio can never fully reach its target in one step. How do you think about what this constraint actually costs you, and how would you measure it?`,
    thinking: `Think of the gap between current weights and today's target as an error the turnover cap only lets you close by a bounded amount per day -- the portfolio chases a moving target at a capped speed, and with a persistently drifting target it may never fully catch up. The cost isn't just the trading costs the cap was meant to save; it's also the opportunity cost of holding a stale, partially-adjusted portfolio instead of the frictionless target. The cleanest way to isolate that cost is to run a shadow portfolio with the identical signal and no turnover cap, then compare its realized return path to the constrained portfolio's -- the cumulative difference is exactly the price paid for capping turnover, separate from and in addition to the savings the cap actually produced.`,
    answer: `Think of the gap between your current weights and today's target as an error that the turnover cap only lets you close by at most 5% per day -- so the portfolio chases a moving target with a bounded speed, and with a persistently drifting target it may never fully catch up. Measure the actual cost by running a SHADOW unconstrained portfolio (same signals, no turnover cap) alongside the real one and computing the cumulative return difference between them; that gap is the realized cost of the turnover constraint, separate from and in addition to the trading costs it was meant to save.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n_days, n_names = 252, 5
target_weights = pd.DataFrame(
    rng.normal(0, 0.1, size=(n_days, n_names)), columns=[f"n{i}" for i in range(n_names)]
).cumsum().div(10)  # a slowly drifting target weight path

def simulate(cap: float | None) -> pd.DataFrame:
    held = pd.DataFrame(index=target_weights.index, columns=target_weights.columns, dtype=float)
    held.iloc[0] = target_weights.iloc[0]
    for t in range(1, n_days):
        desired_move = target_weights.iloc[t] - held.iloc[t - 1]
        total_move = desired_move.abs().sum()
        if cap is not None and total_move > cap:
            desired_move = desired_move * (cap / total_move)  # scale down to the cap
        held.iloc[t] = held.iloc[t - 1] + desired_move
    return held

unconstrained = simulate(cap=None)
constrained = simulate(cap=0.05)

# the cumulative weight-path gap IS the tracking-error cost of the cap --
# a sizing proxy; in practice you'd multiply by realized returns for $ cost
tracking_gap = (constrained - unconstrained).abs().sum(axis=1)
print(tracking_gap.tail())`,
    trap: `Only counting the SAVED trading costs from capping turnover and never measuring the opportunity cost of the resulting tracking error -- a cap that looks like a clear win on the cost side can be a net loss once you price in how far behind target the portfolio sits on average.`,
    followUp: `If the true target weight path is mean-reverting rather than drifting, does a hard turnover cap cost more or less than in the drifting case, and why?`,
  },
  {
    id: "qr-portfolio-20261028-sqrt-impact-law-vs-linear-cost-per-share",
    module: "portfolio",
    title:
      "Market impact scales roughly with the SQUARE ROOT of trade size relative to volume, not linearly -- a linear cost-per-share model understates the cost of your largest trades and overstates the cost of your smallest ones",
    difficulty: "core",
    question: `Your backtest charges a flat cost-per-share for every trade, calibrated to match the average cost you've seen in live execution. The strategy's live Sharpe keeps coming in worse than backtested, and the gap is worst on the days when you trade the biggest size. What's the likely modeling error, and what's the standard fix?`,
    thinking: `A flat cost-per-share is a LINEAR cost model: total cost scales proportionally with shares traded, no matter how large the order is relative to the stock's typical volume. Real market impact empirically follows something closer to a SQUARE-ROOT law: cost as a fraction of price scales with roughly sqrt(order size / average daily volume), not with the ratio itself -- which means impact grows slower than linearly for small orders (the linear model overstates cost there) but grows FASTER than linearly once an order becomes a large fraction of ADV (the linear model badly understates cost there, which is exactly the live-vs-backtest gap on your biggest trading days). Calibrating a single flat cost-per-share to match AVERAGE historical cost bakes in whatever mix of small and large trades happened to occur in that calibration sample -- it'll be roughly right near that average trade size and systematically wrong at both tails, but the economically painful tail is the large-trade one, since that's where real slippage compounds fastest and where a strategy's true capacity constraint actually lives. The fix is a square-root (or more general power-law) impact model parameterized by participation rate (order size divided by ADV), not a single flat per-share number.`,
    answer: `A flat cost-per-share is a linear model, but real market impact follows roughly a square-root law in participation rate (order size relative to ADV) -- it grows slower than linear for small trades and faster than linear for large ones. Calibrating one flat number to the historical average cost gets the middle of the distribution right but understates cost on your largest trades, which is exactly where the live-vs-backtest Sharpe gap shows up worst. The standard fix is a square-root impact model: cost proportional to volatility times sqrt(order size / ADV), fit against your own execution data rather than a single average.`,
    python: `import numpy as np

adv = 2_000_000           # average daily volume, shares
daily_vol = 0.02          # daily return volatility
k = 0.8                   # empirical impact coefficient, fit from your own fills

order_sizes = np.array([5_000, 50_000, 400_000])   # small, medium, large relative to ADV
participation = order_sizes / adv

# the LINEAR model you're currently using: cost scales proportionally with shares,
# so a single flat bps number applies at every order size
flat_cost_bps = np.full_like(participation, 3.0)

# the SQUARE-ROOT impact model: cost scales with sqrt(participation), not participation
sqrt_impact_bps = k * daily_vol * np.sqrt(participation) * 10_000

print(participation.round(4))
# [0.0025, 0.025, 0.2] -- the large trade is 20% of a day's whole volume
print(sqrt_impact_bps.round(1))
# cost grows much faster than linearly once participation gets large --
# this is the gap a flat per-share number misses entirely at the big-trade tail`,
    trap: `Treating a single average-cost-per-share number validated on PAST trade sizes as portable to a strategy that's scaling up its position sizes -- the calibration silently stops being valid exactly where it matters most, on the largest trades, not uniformly across the board.`,
    followUp: `If you fit the square-root model's coefficient k separately for your buy orders and your sell orders and find they're meaningfully different, what real-world asymmetry would that most plausibly be picking up?`,
  },
  {
    id: "qr-portfolio-20261029-over-constrained-optimizer-sector-and-factor-neutral",
    module: "portfolio",
    title:
      "Stacking a sector-neutral constraint on top of a factor-neutral constraint in the same optimizer can leave so little feasible room that the solver shrinks toward flat, quietly erasing the alpha it was built to express",
    difficulty: "core",
    question: `Your optimizer is set up to be both sector-neutral (zero net exposure to each of 11 sectors) and factor-neutral (zero net exposure to value, momentum, size, and three other style factors) at every rebalance, on top of your usual gross and position-size limits. Expected active risk keeps coming in far below target, and the realized portfolio barely resembles the alpha ranking you fed it. What's the likely mechanism, and how would you diagnose it?`,
    thinking: `Each neutrality constraint removes a degree of freedom from the optimizer's feasible region -- sector-neutrality alone is roughly 11 linear equality constraints, and layering factor-neutrality on top adds roughly 6 more, all intersecting with gross exposure and single-name caps. With a modest universe size, stacking enough simultaneous equality constraints can shrink the feasible set down to something close to a single point, where almost all of the solution's variance is explained by satisfying the constraints rather than by the alpha signal you fed in. The optimizer isn't failing -- it's doing exactly what you told it to do, which turns out to be "find ANY portfolio satisfying every one of these zero-exposure requirements," and among the few that qualify, there's little room left for the objective to actually move the needle. The diagnostic is to relax constraints one at a time and watch how much active risk comes back at each relaxation -- a feasible region that's nearly a single point reveals itself as active risk jumping sharply the moment almost any one constraint loosens, telling you it's the constraint SET, not the alpha signal, that's flat.`,
    answer: `Each neutrality constraint eats a degree of freedom from the optimizer's feasible region; stacking sector-neutrality (about 11 constraints) on top of factor-neutrality (about 6 more) plus gross and position caps can shrink that region down to almost nothing left over for the alpha signal to actually move the portfolio -- the optimizer is satisfying every constraint correctly, there's just no room left to express a view. Diagnose it by relaxing constraints one at a time and watching active risk: if it jumps sharply the moment almost any single constraint loosens, the flat portfolio is a constraint-set problem, not a signal problem.`,
    python: `import numpy as np

n_names = 40
n_sectors = 11
n_factors = 6

rng = np.random.default_rng(0)
alpha = rng.normal(0, 1, n_names)                 # the view you WANT the optimizer to express
sector_loadings = rng.integers(0, n_sectors, n_names)
factor_loadings = rng.normal(0, 1, (n_names, n_factors))

# crude proxy for "how constrained is this": total equality constraints
# (one per sector, one per factor) versus names actually available to trade
total_constraints = n_sectors + n_factors
print(total_constraints, "constraints over", n_names, "names")
# 17 equality constraints over 40 names -- the room left for alpha to move
# the portfolio shrinks fast as either the universe gets smaller or
# constraints stack up

def feasible_degrees_of_freedom(n_names: int, n_constraints: int) -> int:
    return max(n_names - n_constraints, 0)

# the diagnostic in practice: solve with only sector-neutrality, then add
# factor-neutrality on top, and compare how much room is left each time
for extra in [0, n_sectors, n_sectors + n_factors]:
    print(feasible_degrees_of_freedom(n_names, extra))
# watch this shrink toward zero as more neutrality constraints stack up --
# that's the mechanism behind the vanishing active risk`,
    trap: `Treating "active risk came in below target" as evidence the alpha signal itself is weak and trying to fix it by re-tuning or strengthening the signal -- when the actual cause is the constraint set leaving no room for ANY signal, re-tuning the alpha won't move the realized portfolio at all.`,
    followUp: `If you could only keep one of the two neutrality constraints (sector or factor), which one would you drop first, and what residual risk would you then need to monitor instead of assuming away?`,
  },
  {
    id: "qr-portfolio-20261030-combining-correlated-signals-vol-target-double-counts-risk",
    module: "portfolio",
    title:
      "Sizing two correlated signals to the SAME standalone vol target and summing their positions overshoots the combined portfolio's actual risk",
    difficulty: "hard",
    question: `You have two alpha signals, each independently scaled so its own book runs at 10% annualized vol. You combine them by simply adding the two position vectors together. The combined book's realized vol comes in well above 10%. Your PM expected roughly 10% still, or maybe a bit more from diversification. What went wrong in the sizing logic, and how would you fix it?`,
    thinking: `Portfolio variance isn't additive across sub-books unless they're uncorrelated: var(A + B) = var(A) + var(B) + 2*cov(A, B), and each standalone-10%-vol scaling only controls var(A) and var(B) individually -- it says nothing about cov(A, B). If the two signals' positions are positively correlated (which is common when they're both longing/shorting similar names, or both tilted toward a shared factor like momentum or size), that covariance term is positive and adds MORE variance on top of the two 10% pieces, so the combined vol ends up above what simple vol addition under independence would predict, let alone above a single signal's 10%. The sizing mistake is treating "size each sleeve to its own target, then sum" as equivalent to "size the combined portfolio to the target" -- those are only the same thing when correlation is exactly zero. The fix is to size off the full covariance of the COMBINED position vector, not the standalone vol of each piece: either scale the combined book down after summing to hit the target vol, or build a joint risk model upfront that solves for each sleeve's weight subject to the combined portfolio variance, not each sleeve's variance in isolation.`,
    answer: `Standalone-vol-targeting each signal separately only controls each signal's own variance term; it ignores the cross term 2*cov(A, B) in var(A + B) = var(A) + var(B) + 2*cov(A, B). If the two signals' positions are positively correlated, that cross term adds extra variance on top of the two individually-targeted pieces, so the summed book runs hotter than 10%. Fix by computing the realized vol of the COMBINED position vector using the full covariance matrix and rescaling the sum to target, rather than trusting that two individually-targeted sleeves compose additively.`,
    python: `import numpy as np

rng = np.random.default_rng(1)
n = 50
cov = rng.normal(0, 0.01, (n, n))
cov = cov @ cov.T + np.eye(n) * 0.02  # valid PSD covariance matrix

w_a = rng.normal(0, 1, n)
w_b = 0.6 * w_a + rng.normal(0, 0.5, n)  # signal B correlated with A

def port_vol(w, cov):
    return np.sqrt(w @ cov @ w)

target = 0.10
w_a_scaled = w_a * (target / port_vol(w_a, cov))  # A alone hits 10%
w_b_scaled = w_b * (target / port_vol(w_b, cov))  # B alone hits 10%

combined = w_a_scaled + w_b_scaled
print(port_vol(combined, cov))  # well above 0.10 -- the cross term bit

# fix: scale the SUM, using the combined vector's own vol under the full cov
rescaled = combined * (target / port_vol(combined, cov))
print(port_vol(rescaled, cov))  # exactly 0.10`,
    trap: `Assuming that because each sleeve was carefully vol-targeted, the combined book must be "roughly 10% to maybe 14% with some diversification benefit" -- positive correlation between sleeves can push combined vol ABOVE either standalone target, the opposite of diversification, and additive vol-targeting has no mechanism to catch that.`,
    followUp: `If the two signals were instead strongly NEGATIVELY correlated rather than positively, would naive additive sizing still be wrong, and in which direction would the combined book's realized vol now surprise your PM?`,
  },
  {
    id: "qr-portfolio-20261031-weighted-average-days-to-liquidate-understates-true-liquidation-time",
    module: "portfolio",
    title: "Weight-averaging each position's days-to-liquidate understates how long the WHOLE book actually takes to unwind",
    difficulty: "hard",
    question: `Your risk report shows a weighted-average days-to-liquidate of 1.2 days for a 150-name book, computed as the dollar-weighted average of each position's own (position size / (ADV x participation cap)) days-to-liquidate. A risk manager says this materially understates how long a full book liquidation would actually take. Why would a per-position weighted average be too optimistic?`,
    thinking: `Weight-averaging days-to-liquidate implicitly assumes you can work every position's liquidation IN PARALLEL, independently, each hitting its own ADV participation cap without affecting any other name -- true for a single position's isolated liquidation estimate, but not true for liquidating the whole book at once, because a real fire-sale forces you to choose: either you trade all 150 names simultaneously, which is fine only if there's no capital, desk-headcount, or correlated-selling-pressure constraint tying them together, or more realistically you're capital- and execution-constrained and have to sequence or throttle some names, extending the effective timeline well past the per-name number. Worse, correlated names selling together (same sector, same factor exposure) can depress each other's realizable ADV participation in a genuine liquidation scenario -- everyone else trying to sell the same crowded names at the same time doesn't show up in a per-position ADV-cap calculation done in isolation, because ADV itself was estimated from calm-market conditions, not a liquidation event. A single weighted average collapses a genuinely multi-dimensional constraint (per-name ADV cap, aggregate capital/execution capacity, and crowding/correlation risk) into one optimistic scalar.`,
    answer: `The weighted average implicitly assumes every position can be liquidated in parallel, each hitting its own ADV participation cap independently with no shared constraint -- but a real full-book liquidation is capital- and execution-constrained, and crowded or correlated names compete for the same liquidity at the same time, depressing realizable volume below the calm-market ADV each position's number was built on. The fix is to model the book's liquidation time as a genuinely joint constraint (e.g., the max days-to-liquidate across correlated clusters trading together, not a dollar-weighted average across independent names) and to stress ADV assumptions under a crowded-selling scenario rather than calm-market averages.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "ticker": ["A", "B", "C", "D"],
    "dollar_value": [10e6, 10e6, 10e6, 10e6],
    "days_to_liquidate_solo": [0.5, 0.5, 4.0, 4.0],   # A,B liquid; C,D illiquid AND correlated
    "cluster": ["liquid", "liquid", "illiquid_sector", "illiquid_sector"],
})

# naive weighted average -- looks reassuringly fast
weighted_avg = (positions["dollar_value"] * positions["days_to_liquidate_solo"]).sum() / positions["dollar_value"].sum()
print(round(weighted_avg, 2))   # 2.25 days -- but this isn't how a real unwind plays out

# a cluster-based view: the SLOWEST name in each correlated cluster gates that whole cluster,
# and the full book's liquidation time is gated by its slowest cluster, not a blended average
cluster_time = positions.groupby("cluster")["days_to_liquidate_solo"].max()
print(cluster_time)
print(cluster_time.max())   # 4.0 days -- the illiquid, correlated cluster is the real binding constraint`,
    trap: `Reporting a single blended days-to-liquidate number as "the" liquidation risk metric for a book -- any single scalar erases exactly the cross-position crowding and capital-sequencing structure that determines real liquidation risk in a genuine stress event.`,
    followUp: `How would you adjust the cluster-based estimate if two 'illiquid_sector' names in the same cluster are themselves only 60% correlated rather than near-perfectly correlated -- does the slowest-name-gates-the-cluster logic still hold?`,
  },
  {
    id: "qr-portfolio-20261101-hard-to-borrow-optimizer-cost",
    module: "portfolio",
    title: "Baking an asymmetric hard-to-borrow cost into the optimizer, not a flat short financing assumption",
    difficulty: "hard",
    question: `Your long-short optimizer currently assumes a single flat financing spread applies to every short position. In reality a handful of names are "special" -- hard to borrow, with stock loan fees running into the hundreds of basis points annually instead of a typical general-collateral rate near zero. How do you change the optimizer so it actually accounts for this, and what happens to the portfolio if you don't?`,
    thinking: `A flat borrow-cost assumption is a modeling shortcut that's roughly right for the vast majority of names (general collateral, cheap to borrow) and badly wrong for a small subset, exactly the profile of an error that's easy to miss in aggregate backtests but costly in any individual name. The fix is adding a per-name linear cost term to the objective: instead of maximizing alpha minus risk minus a single uniform financing drag, maximize alpha minus risk minus the sum of each short position's weight times ITS OWN borrow rate, which can be two orders of magnitude higher for specials. Because this term is linear in the weights, it slots into a standard mean-variance-with-costs formulation without changing the optimizer's structure, it just changes what's cheap and what's expensive to hold short. Without it, the optimizer, blind to the real cost, happily shorts whatever has the best raw alpha-to-risk tradeoff, including specials, and the backtest looks great right up until the live book pays away the edge in borrow fees the simulation never charged.`,
    answer: `Add a per-name linear term to the optimizer's objective: subtract the sum of each short position's weight times its ACTUAL borrow rate, rather than one assumed flat spread. This is still a simple linear cost, so it drops into a standard mean-variance-with-costs formulation without restructuring the optimizer. Skip this and the optimizer, blind to the real cost, will happily overweight shorts in specials purely because they look cheap in the model, and the live book then pays away exactly the alpha the backtest never charged for.`,
    python: `import numpy as np

alpha = np.array([0.04, 0.03, 0.05, 0.02, 0.06])            # expected return per name
risk_penalty = np.array([0.01, 0.01, 0.01, 0.01, 0.01]) * 100  # simplified diag risk term
borrow_rate = np.array([0.001, 0.001, 0.035, 0.001, 0.08])     # flat GC vs two "specials"

def objective(weights: np.ndarray, flat_borrow) -> float:
    shorts = np.clip(-weights, 0, None)   # only shorts pay a borrow cost
    cost = (flat_borrow * shorts.sum()) if flat_borrow is not None else (borrow_rate * shorts).sum()
    return -(alpha @ weights) + risk_penalty @ weights**2 + cost

# toy weights to illustrate: name 4 (8% borrow) looks attractive on alpha alone,
# so a FLAT borrow assumption understates the true cost of shorting it
guess = np.array([0.2, 0.2, -0.3, 0.2, -0.3])
print(round(objective(guess, flat_borrow=0.001), 4))   # optimizer "sees" this as cheap
print(round(objective(guess, flat_borrow=None), 4))    # true per-name cost -- materially worse`,
    trap: `Updating the borrow-cost assumption only in the backtest's P&L accounting after the fact, rather than in the optimizer's actual objective -- that correctly shows the historical damage, but the live optimizer keeps making the same mistake going forward since nothing about its weight selection changed.`,
    followUp: `Borrow rates for specials aren't static -- they spike around proxy votes, index rebalances, and hard-to-borrow squeezes. How would you handle a borrow rate that can change faster than your rebalance frequency?`,
  },
  {
    id: "qr-portfolio-20261102-dollar-neutral-not-risk-neutral",
    module: "portfolio",
    title: "A dollar-neutral long-short book (weights summing to zero) is not the same thing as a market-neutral book",
    difficulty: "warmup",
    question: `Your long-short portfolio's weights sum to exactly zero -- for every dollar long, there's a dollar short, so net exposure is zero. Your PM asks whether that means the book is market-neutral. Is it, and what additional number would you actually need to check?`,
    thinking: `Dollar neutrality is a statement about notional, not about risk: it guarantees your longs and shorts have equal dollar value, nothing more. Market neutrality is a statement about exposure to a specific risk factor, usually beta, and those two things only coincide if your longs and shorts happen to have the same average beta, which dollar-matching alone does not guarantee. A book that's long 100 dollars of high-beta growth names and short 100 dollars of low-beta defensive names is perfectly dollar-neutral while carrying a large net positive beta, meaning it still moves with the market, just scaled down from a fully long book, not eliminated. The number you actually need is net beta-weighted exposure, the sum of each position's weight times its beta, not net dollar weight -- and more generally "neutral to X" always needs to specify what X is, because dollar-neutral only buys you neutrality to notional size, which is rarely the risk anyone actually cares about.`,
    answer: `No -- dollar-neutral only means longs and shorts have equal notional; it says nothing about beta or any other risk factor. A book can be perfectly dollar-neutral while still carrying significant net market exposure if its longs average a higher beta than its shorts. Check net beta-weighted exposure (sum of weight times beta across all positions) directly, rather than assuming zero net dollars implies zero net market risk.`,
    python: `import numpy as np

tickers = ["GROWTH_A", "GROWTH_B", "DEFENSIVE_A", "DEFENSIVE_B"]
weights = np.array([0.5, 0.5, -0.5, -0.5])     # dollar-neutral: sums to exactly 0
betas = np.array([1.4, 1.3, 0.6, 0.5])         # longs are higher-beta than the shorts

net_dollar_exposure = weights.sum()
net_beta_exposure = (weights * betas).sum()

print(round(net_dollar_exposure, 4))   # 0.0 -- perfectly dollar-neutral
print(round(net_beta_exposure, 4))     # well above 0 -- not market-neutral at all

# to get closer to market-neutral, beta has to be priced into the sizing,
# not just the dollar amount on each side
beta_neutral_weights = weights / betas
beta_neutral_weights *= 1 / np.abs(beta_neutral_weights).sum()   # renormalize gross exposure
print(round((beta_neutral_weights * betas).sum(), 4))   # much closer to 0`,
    trap: `Using "dollar-neutral" and "market-neutral" interchangeably in conversation with a PM -- they sound like synonyms and are often true together by accident in a well-constructed book, but nothing about matching dollars mechanically guarantees matching beta.`,
    followUp: `If you beta-neutralize the book as shown above, does that also make it sector-neutral, or are those two additional, independent constraints you'd need to check and enforce separately?`,
  },
  {
    id: "qr-portfolio-20261103-nav-drift-gross-target",
    module: "portfolio",
    title:
      "A 'fixed 2x gross leverage' target measured against NAV silently drifts between rebalances as unrealized P&L moves the NAV itself",
    difficulty: "core",
    question: `Your book targets exactly 2.0x gross exposure relative to NAV, enforced at each weekly rebalance. Three days after a rebalance, a sharp move leaves the book's positions worth notably more (or less) than at rebalance time, with no new trades. Is the book still at 2.0x gross, and what does that imply about how often leverage actually needs checking, not just rebalancing?`,
    thinking: `Gross exposure as a fraction of NAV is a ratio of two things that both move: the positions' dollar notional changes continuously with price, but NAV -- which equals starting capital plus cumulative P&L -- ALSO moves with those same price changes, and the two don't move in lockstep unless gross exposure happens to be exactly 1.0x. At leverage above 1.0x, a move that increases the mark-to-market value of a net-long book increases notional faster than it increases NAV (since NAV only reflects the smaller equity base, not the full leveraged notional), mechanically pushing gross/NAV above the 2.0x target purely from price action, with zero new trades -- and the reverse on a loss, which can push leverage uncomfortably high if NAV shrinks while notional doesn't shrink as fast. This means "rebalance weekly" and "leverage is always near target" are two different claims; the ratio drifts continuously between rebalances and can drift materially after an unusually large move, which is exactly why real books monitor gross/NAV daily (or intraday) as a risk check independent of the rebalance schedule, rather than treating the target as true by construction between rebalance dates.`,
    answer: `No -- gross/NAV only equals exactly 2.0x at the instant of rebalance; between rebalances, a leveraged book's notional and its NAV move at different rates as prices change (NAV reflects only the smaller equity base, not the full leveraged exposure), so the ratio drifts continuously and can move materially after a large swing. This is why leverage needs independent monitoring between rebalances, not just a weekly rebalance schedule -- the two solve different problems, and a large move can push realized leverage well past target with zero new trades.`,
    python: `nav_start = 100.0
gross_target = 2.0
notional_start = gross_target * nav_start   # 200 at rebalance time

# positions move up 5% with NO new trades, no rebalance yet
positions_pct_move = 0.05
notional_now = notional_start * (1 + positions_pct_move)       # 210
pnl = notional_start * positions_pct_move                        # 10 in unrealized P&L
nav_now = nav_start + pnl                                         # 110

gross_at_rebalance = notional_start / nav_start
gross_now = notional_now / nav_now

print(round(gross_at_rebalance, 4))   # 2.0 -- exactly on target, by construction
print(round(gross_now, 4))            # above 2.0 -- drifted purely from the move, no trades`,
    trap: `Equating "we rebalance to a gross target every week" with "gross exposure is always at target" -- the rebalance sets the ratio at one instant, and the ratio is free to wander for the rest of the week based purely on market moves, which a weekly-only check never catches until the next scheduled rebalance.`,
    followUp: `If instead of leverage drifting up after a gain, a large LOSS shrinks NAV while notional shrinks more slowly (say, because losing positions are harder to trim quickly), does that push leverage in the same direction as the gain scenario above, and why is that direction the more dangerous one for a margined book?`,
  },
  {
    id: "qr-portfolio-20261104-delta-adjusted-notional-options",
    module: "portfolio",
    title: "Delta-adjusted exposure: why raw notional misstates risk once the book holds options",
    difficulty: "core",
    question: `Your book holds 10,000 shares of AAPL (long) and separately is short 100 AAPL call option contracts (100 shares per contract) with a delta of 0.4. A risk report that sums raw notional says you're long roughly 10,000 shares worth of AAPL plus short 10,000 contract-equivalents, and calls the position "roughly flat." Is that a reasonable read of your actual directional exposure?`,
    thinking: `Raw notional (or raw contract count) treats every unit the same regardless of how much it actually moves with the underlying, but an option's exposure to the underlying isn't 1-for-1 -- it's governed by delta, the option's price sensitivity to a one-dollar move in the underlying, which for this call is 0.4, meaning each contract behaves like roughly 0.4 shares for small moves. Short 100 contracts x 100 shares/contract x 0.4 delta = short 4,000 delta-equivalent shares, not short 10,000 -- so the TRUE net directional exposure is +10,000 (long stock) - 4,000 (short calls, delta-adjusted) = +6,000 shares worth of AAPL exposure, meaningfully net long, not flat. This is exactly the kind of error that makes raw-notional risk reporting dangerous for any book that mixes linear instruments (stock, futures) with nonlinear ones (options): the risk system needs to convert every position into a common unit -- delta-adjusted underlying-equivalent exposure -- before summing, and delta itself isn't fixed, so this exposure estimate is only valid for small moves and needs re-computing as price, time, and vol all shift it (gamma, the rate of change of delta, is exactly why a "delta-hedged" book doesn't stay delta-hedged).`,
    answer: `No -- raw notional treats a short option contract as equivalent to a short share, but an option only moves roughly delta dollars for each one-dollar move in the underlying. Short 100 contracts x 100 shares x 0.4 delta = short 4,000 delta-equivalent shares, not 10,000, so the book's true net exposure is +10,000 - 4,000 = +6,000 shares worth of AAPL, meaningfully net long. Any risk report mixing options with stock needs to convert everything to a common delta-adjusted underlying-equivalent unit before summing, and that number needs recomputing as delta itself drifts with price, time, and volatility.`,
    python: `shares_long = 10_000
option_contracts_short = 100
shares_per_contract = 100
call_delta = 0.4

# raw notional view -- treats every contract as if it moved 1-for-1 with the stock
raw_contract_equiv = option_contracts_short * shares_per_contract
print(shares_long, -raw_contract_equiv)   # 10000 -10000 -- looks roughly flat

# RIGHT: convert the option leg into delta-adjusted underlying-equivalent shares
delta_equiv_short = option_contracts_short * shares_per_contract * call_delta
net_delta_exposure = shares_long - delta_equiv_short
print(delta_equiv_short, net_delta_exposure)   # 4000, 6000 -- actually net long 6000 shares

# and this number moves on its own as the option's delta drifts (gamma), even with
# zero trading -- a book that was delta-flat this morning can be net long by lunch`,
    trap: `Summing raw share-equivalents or contract counts across a mixed stock-and-options book and calling that "net exposure" -- it only works when every instrument has the same linear sensitivity to the underlying, which a stock has (delta=1) and an option never does.`,
    followUp: `If the call's delta drifts from 0.4 to 0.6 purely because AAPL rallied (no new trades), what does that do to the book's net exposure, and whose job is it to notice and re-hedge?`,
  },
  {
    id: "qr-portfolio-20261105-factor-mimicking-portfolio-regression-vs-sorts",
    module: "portfolio",
    title: "Cross-sectional regression betas vs sorted long-short deciles: two ways to turn a characteristic into a factor return, and why they don't agree",
    difficulty: "core",
    question: `You want to estimate the daily return to a "value" characteristic across your universe. One teammate runs a cross-sectional (Fama-MacBeth style) regression of next-day returns on today's value score each day and uses the regression slope as the factor return. Another sorts stocks into value deciles and uses the long-short decile 10-minus-decile-1 spread. Both are legitimate, standard techniques -- why can they give meaningfully different day-to-day factor return estimates from the exact same underlying data?`,
    thinking: `The regression-slope approach assumes a LINEAR relationship between the characteristic and forward returns across the whole cross-section, and it uses every name's score, weighting each observation's influence by how far its characteristic value sits from the cross-sectional mean (leverage) -- a handful of extreme-score outliers can dominate the slope even if most of the cross-section shows a much weaker relationship. The decile-sort approach makes no linearity assumption; it only cares about ordering names into the top and bottom buckets, far more robust to outliers (an extreme score just sits inside decile 10, same as a mildly extreme one, with no extra leverage), but it throws away the middle 80% of the cross-section entirely, and it's sensitive to how the deciles are weighted internally in a way the regression sidesteps by using every name's continuous score. Neither is "more correct" in some absolute sense -- they estimate related but distinct things, and persistent disagreement between them is itself diagnostic: it usually means the characteristic-return relationship is genuinely nonlinear (a real effect concentrated at the extremes, which the regression's linearity smooths over and the sort correctly isolates) or that a few outlier names are distorting the regression.`,
    answer: `The regression slope assumes a linear relationship across the full cross-section and lets extreme characteristic values exert outsized leverage, while the decile spread only uses rank-based group membership and ignores the middle of the distribution entirely, trading information for robustness to outliers and nonlinearity. They estimate genuinely different things -- a linear-model slope versus a long-short portfolio's realized spread -- so persistent disagreement between them usually signals a nonlinear characteristic-return relationship or outlier names dominating the regression, not that one method is simply wrong.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(1)
value_score = rng.normal(0, 1, 500)
# a genuinely NONLINEAR relationship: only the extreme deciles actually carry signal
true_effect = np.where(np.abs(value_score) > 1.3, 0.004 * np.sign(value_score), 0.0)
fwd_return = true_effect + rng.normal(0, 0.01, 500)

df = pd.DataFrame({"value_score": value_score, "fwd_return": fwd_return})

# APPROACH 1: cross-sectional regression slope -- assumes linearity everywhere
slope = np.polyfit(df["value_score"], df["fwd_return"], deg=1)[0]
print("regression slope (per 1 std of score):", round(slope, 5))

# APPROACH 2: decile long-short spread -- only cares about top vs bottom group
df["decile"] = pd.qcut(df["value_score"], 10, labels=False)
long_short = (
    df.loc[df["decile"] == 9, "fwd_return"].mean()
    - df.loc[df["decile"] == 0, "fwd_return"].mean()
)
print("decile 10 minus decile 1 spread:", round(long_short, 5))
# the sort-based spread picks up the real, extreme-concentrated effect far more
# cleanly than the regression slope, which gets diluted by the flat middle 80%`,
    trap: `Treating the two methods' disagreement as a bug in whichever one gives the less convenient answer, rather than as a diagnostic that the underlying characteristic-return relationship might not be linear -- blending the two numbers to "split the difference" papers over that diagnostic instead of investigating it.`,
    followUp: `If you value-weighted the decile portfolios instead of equal-weighting them, and the value characteristic happens to be correlated with market cap within the universe, how would that change the long-short spread, independent of anything about linearity?`,
  },
  {
    id: "qr-portfolio-20261106-fx-hedge-international-equity-sleeve",
    module: "portfolio",
    title: "Hedging currency risk on a foreign equity sleeve: why full FX hedging usually reduces portfolio variance even though it adds a position, not removes one",
    difficulty: "hard",
    question: `Your fund holds a sleeve of Japanese equities, and the position is denominated in yen, so your dollar-based return is (1 + local equity return) times (1 + yen/dollar FX return) minus one -- you're exposed to BOTH the stock picks and the currency. A teammate argues that adding a currency hedge (shorting yen forward against the sleeve's notional) adds a second position and therefore adds risk. Walk through whether that's actually true, and what determines the answer.`,
    thinking: `Separate the total return's two pieces and ask what each compensates you for. The equity return is what your research tries to forecast and get paid for; the currency return is a byproduct of holding a foreign-denominated asset, and unless currency forecasting is your strategy, it is unrewarded risk layered on the equity bet. A hedge does not add a position in the sense that matters for risk, it removes an existing uncompensated exposure by adding an offsetting one. Whether hedging cuts total variance depends on the correlation between local equity returns and the currency return: near-zero correlation means hedging removes the currency variance roughly for free, while meaningful negative correlation, where currency sells off alongside the local market in a risk-off episode, means currency is a partial natural hedge, so the right fraction to hedge is a correlation-dependent minimum-variance ratio, not an automatic rule.`,
    answer: `The currency return is unrewarded risk layered on the equity bet you are trying to get paid for; a hedge removes an existing uncompensated exposure by adding an offsetting one, it does not add risk in the sense that matters. Whether full hedging cuts total variance depends on the correlation between local equity and currency returns: near-zero correlation, the common case, means hedging removes close to the currency variance for free; meaningful negative correlation means currency partially hedges the equity leg naturally, so the variance-minimizing ratio is then less than full.`,
    python: `import numpy as np

rng = np.random.default_rng(1)
n = 252

local_equity_ret = rng.normal(loc=0.0004, scale=0.012, size=n)   # daily JPY-denominated return

# case 1: FX largely uncorrelated with local equities (typical developed-market case)
fx_ret_uncorrelated = rng.normal(loc=0.0, scale=0.006, size=n)
unhedged_total = (1 + local_equity_ret) * (1 + fx_ret_uncorrelated) - 1
hedged_total = local_equity_ret   # hedge removes the FX leg, leaving just the local return

print("unhedged vol:", round(unhedged_total.std() * np.sqrt(252), 4))
print("hedged vol:  ", round(hedged_total.std() * np.sqrt(252), 4))
# hedged vol is lower -- FX variance was pure addition with no offsetting benefit here

# case 2: FX negatively correlated with local equities (risk-off currency behavior)
shock = rng.normal(scale=0.01, size=n)
local_equity_ret2 = 0.0004 + shock
fx_ret_negcorr = -0.6 * shock + rng.normal(scale=0.003, size=n)   # currency sells off WITH equities
unhedged_total2 = (1 + local_equity_ret2) * (1 + fx_ret_negcorr) - 1

print("unhedged vol (negcorr case):", round(unhedged_total2.std() * np.sqrt(252), 4))
print("hedged vol   (negcorr case):", round(local_equity_ret2.std() * np.sqrt(252), 4))
# here full hedging can remove a NATURAL partial offset -- compare the two numbers`,
    trap: `Treating "hedge or don't hedge" as a universal house rule applied to every market the same way, instead of checking the empirical equity-FX correlation per market -- "always fully hedge developed-market currency risk" can be actively wrong for a market where that correlation runs meaningfully negative, and the right hedge ratio is a minimum-variance calculation, not a blanket policy.`,
    followUp: `If your fund can't perfectly hedge because yen forwards only trade in fixed notional sizes, how would a rolling imperfect hedge that's 90% rather than 100% of the sleeve's notional change the variance-reduction argument above?`,
  },
  {
    id: "qr-portfolio-20261107-stoploss-vs-optimizer",
    module: "portfolio",
    title: "Per-position stop-loss orders bolted onto a mean-variance-optimized book quietly fight the optimizer's own risk allocation",
    difficulty: "core",
    question: `Your optimizer sizes each position so that its marginal contribution to portfolio risk matches your target risk budget, given the covariance matrix at rebalance time. Risk management then overlays a hard rule: any position down more than 8% since entry gets automatically closed. Why can that rule work against the optimizer rather than alongside it, even though both are nominally "risk management"?`,
    thinking: `The optimizer's risk budget is a STATIC, point-in-time allocation -- it picks sizes so that, given the current covariance estimate, each position contributes its intended share of total portfolio variance, and it implicitly assumes those sizes stay roughly in place until the next rebalance so the risk budget it solved for actually holds during the interim. A fixed percentage stop-loss, triggered independently per name based only on that name's own path, closes positions in a way that's correlated with exactly the thing the optimizer was trying to manage: a market-wide drawdown tends to trip many names' stops simultaneously, since a common factor move pushes correlated positions down together, so the book's REALIZED exposure after stops fire looks nothing like the risk-budgeted allocation the optimizer solved for -- often leaving concentrated residual risk in whichever names didn't happen to cross -8%, rather than the diversified allocation that was intended. The result is that the two systems can actively undo each other precisely during the correlated selloff the stop-loss was meant to protect against.`,
    answer: `The optimizer solves for a risk allocation that assumes the position sizes stay roughly fixed between rebalances, but a per-name stop-loss triggers independently based on each name's own path -- and in a correlated market selloff, many names' stops fire together, leaving a residual book shaped by which positions happened to cross -8% rather than by the optimizer's intended risk budget. The two systems can actively fight each other precisely during the stress events the stop-loss was meant to protect against.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(3)
n_assets = 5
target_weight = pd.Series(0.20, index=[f"A{i}" for i in range(n_assets)])  # equal risk budget, for simplicity

# a correlated market shock: a common factor move plus small idiosyncratic noise
common_shock = -0.09
idio = rng.normal(0, 0.02, n_assets)
position_return = common_shock + idio

stop_triggered = position_return < -0.08
surviving = ~stop_triggered

realized_weight = target_weight.where(surviving, 0.0)
# renormalize the survivors so capital that exited sits in cash, not reinvested
print("stops triggered:", stop_triggered.sum(), "of", n_assets)
print("target weights:\\n", target_weight)
print("realized weights after stops:\\n", realized_weight)
print("realized gross exposure:", realized_weight.sum(), "vs target:", target_weight.sum())
# a common shock trips MOST names' stops together, so the realized book's
# risk concentration (now in cash, or in whichever name didn't cross -8%)
# bears little resemblance to the diversified allocation the optimizer solved for`,
    trap: `Treating the stop-loss as a free, independent layer of protection "on top of" a well-diversified optimized book, without checking how correlated the stop-triggering event is likely to be across names -- a risk control that only looks at one position at a time can't see that its triggers are correlated exactly when correlations spike.`,
    followUp: `If you replaced the per-name fixed-percentage stop with a single portfolio-level drawdown stop (de-risk the whole book if TOTAL portfolio drawdown exceeds X%), would that avoid this specific conflict with the optimizer's risk allocation, or just move the same tension somewhere else?`,
  },
  {
    id: "qr-portfolio-20261108-risk-parity-vs-equal-dollar",
    module: "portfolio",
    title: "Risk parity weighting (equal risk contribution per position) systematically overweights low-volatility assets relative to equal-dollar weighting -- and that's only harmless if vol and expected return are uncorrelated",
    difficulty: "core",
    question: `You're choosing between equal-dollar weighting and risk-parity weighting (each position contributes equal risk to the book) for a basket of uncorrelated assets with very different volatilities. Walk through what risk-parity weighting actually does to the dollar allocation, and when that reallocation is close to a free lunch versus when it quietly costs you expected return.`,
    thinking: `For uncorrelated assets, each position's contribution to total portfolio variance is proportional to (weight times volatility) squared, so equal risk contribution requires weight inversely proportional to volatility -- risk parity therefore puts MORE dollars into the low-vol asset and FEWER into the high-vol asset relative to an equal-dollar split, mechanically tilting the book toward whatever happens to be calm. If volatility and expected return are statistically independent across your universe, this reallocation changes nothing about expected return per unit of risk and is close to a free diversification improvement. But in many real asset classes, low volatility correlates with lower expected return (plenty of calm names are calm because they're low-beta or low-growth, quality/low-vol anomaly aside), so systematically overweighting low-vol names is an implicit bet against the assets your alpha signal might actually favor, quietly dragging down expected portfolio return even as it improves the variance picture.`,
    answer: `With uncorrelated assets, equal risk contribution requires weight proportional to 1/volatility, so risk parity mechanically shifts dollars from high-vol to low-vol positions relative to equal-dollar weighting. That reallocation is close to free when volatility and expected return are uncorrelated across the universe. It costs you when low-vol and high-expected-return aren't the same assets (or are negatively related), because risk parity then overweights exactly the names your alpha signal likes least.`,
    python: `import numpy as np

vols = np.array([0.10, 0.20, 0.40])  # annualized vol, 3 uncorrelated assets
tickers = ["A", "B", "C"]

equal_dollar = np.full(3, 1 / 3)

# risk parity for UNCORRELATED assets: risk contribution of position i is
# proportional to (w_i * vol_i)^2, so equal contribution needs w_i ~ 1/vol_i
inv_vol = 1 / vols
risk_parity = inv_vol / inv_vol.sum()

print("equal-dollar weights:", dict(zip(tickers, equal_dollar.round(3))))
print("risk-parity weights: ", dict(zip(tickers, risk_parity.round(3))))

# verify risk parity actually equalizes each position's risk contribution
contrib_equal = (equal_dollar * vols) ** 2
contrib_rp = (risk_parity * vols) ** 2
print("risk contrib share, equal-dollar (NOT equal):", (contrib_equal / contrib_equal.sum()).round(3))
print("risk contrib share, risk-parity (equal):     ", (contrib_rp / contrib_rp.sum()).round(3))`,
    trap: `Assuming risk parity is diversifying across assets equally just because the weights look more spread out than cap-weighting -- risk parity can concentrate dollar exposure heavily into one low-vol asset (57% here, in a 3-asset book) while still being perfectly "balanced" in risk terms; equal risk contribution and equal dollar exposure are different kinds of balance that only coincide when every asset has the same volatility.`,
    followUp: `If the three assets were correlated instead of independent, would weight still simply scale as 1/volatility to equalize risk contribution, or does the covariance structure change the required weights?`,
  },
  {
    id: "qr-portfolio-20261109-kkt-shadow-price-long-only",
    module: "portfolio",
    title: "The KKT multiplier on a binding long-only constraint IS the marginal answer to 'how much would relaxing this help' -- no re-solve needed",
    difficulty: "hard",
    question: `Your long-only mean-variance optimizer returns a solution where several names are pinned at exactly zero weight -- the long-only constraint is binding for them. Your PM asks: "if I let you go slightly short in one of these, how much better does the portfolio get?" How do you answer that without re-running the optimization with the constraint relaxed?`,
    thinking: `This is exactly what the KKT multiplier (Lagrange multiplier, or shadow price) on that name's non-negativity constraint already tells you, for free, from the SAME solved optimization -- the multiplier on a binding inequality constraint measures the marginal change in the objective per unit of relaxing that constraint, evaluated AT the current optimum, with no re-solve required. A name pinned at zero with a small multiplier is only barely excluded -- relaxing it a little would help only a little, the optimizer is nearly indifferent. A name with a large multiplier is being held back hard by the constraint, meaning a tiny allowance to go short there would meaningfully improve the objective -- valuable information for deciding where to spend a scarce "allow some shorting" budget if the PM will only relax the constraint for a few names, not all of them.`,
    answer: `The KKT multiplier on each name's binding non-negativity constraint IS the marginal answer, computed as part of solving the original optimization -- no re-solve needed. A large multiplier means that constraint is costing you a lot at the margin (relaxing it a little would help a lot); a small one means the optimizer is nearly indifferent to whether it's there. Rank names by their multiplier to decide where a limited allowance to go short would do the most good, rather than guessing or re-running the optimizer repeatedly.`,
    trap: `Assuming the multiplier tells you how much better the portfolio gets if you relax the constraint by a LARGE amount (say, letting the name go to -10% instead of 0%) -- it's a marginal (first-order, local) sensitivity, valid for a small relaxation near the current solution; for a large change you'd need to actually re-solve, because which OTHER constraints are binding can itself change.`,
    followUp: `If two different names both show the exact same KKT multiplier on their long-only constraint, does that mean relaxing either one by the same small amount improves the objective by the same amount, or can the second-order (covariance) structure still make them different in practice?`,
  },
  {
    id: "qr-portfolio-20261110-hedge-long-only-with-index-future",
    module: "portfolio",
    title: "A long-only equity mandate still wants to hedge market risk -- shorting an index future isn't a 'short position' in the portfolio's stocks, so why is it allowed",
    difficulty: "warmup",
    question: `A fund's mandate says "long-only" -- it can't sell any of its stocks short. But the PM wants to reduce the portfolio's exposure to a broad market selloff without selling the actual stock positions. Shorting an S&P 500 future is on the table. Why doesn't that violate the long-only mandate?`,
    thinking: `"Long-only" is a constraint on the EQUITY positions themselves -- it's a promise about which individual stocks the fund will hold, specifically that it will never hold a negative quantity of any single name (never profit from a given stock falling). Shorting an index future doesn't touch that promise at all -- every individual stock position stays exactly as it was, still long, still the same shares; what changes is the portfolio's TOTAL exposure to the market factor, achieved by adding a separate derivative overlay on top of, not instead of, the stock book. The PM still only makes money on individual stock selection the long-only way -- picking winners among longs -- while the future's job is purely to dial the portfolio's overall beta (market sensitivity) up or down, which is a portfolio-construction decision layered on top of stock selection, not a reversal of any stock-level bet. This is exactly why "long-only" and "market-neutral via a hedge overlay" aren't contradictions -- they constrain different layers of the same portfolio.`,
    answer: `The long-only mandate restricts the equity positions themselves -- the fund never holds a negative quantity of any individual stock. Shorting an index future doesn't touch that: every stock position stays long and unchanged. The future is a separate overlay that dials the portfolio's overall market exposure (beta) up or down, layered on top of stock selection rather than reversing any individual stock bet, so "long-only stocks" and "hedged market exposure via a future" aren't in conflict -- they constrain different layers of the portfolio.`,
    python: `import numpy as np

stock_weights = np.array([0.30, 0.25, 0.20, 0.15, 0.10])  # all positive -- long-only, satisfied
stock_betas = np.array([1.1, 0.9, 1.3, 0.8, 1.0])

portfolio_beta = stock_weights @ stock_betas
print("portfolio beta from stocks alone:", round(portfolio_beta, 2))

# hedge: short enough index-future notional to cancel most of that market exposure
# (expressed as a fraction of portfolio NAV in future notional, separate from the stock book)
target_beta = 0.0
future_notional_fraction = -(portfolio_beta - target_beta)  # negative = short the future
print("future notional needed (as a fraction of NAV, negative = short):", round(future_notional_fraction, 2))
print("every individual stock weight is still >= 0:", (stock_weights >= 0).all())`,
    trap: `Assuming a hedge overlay makes the fund "effectively short" something and therefore in spirit violates long-only -- the mandate as written constrains the equity book specifically; conflating a derivative overlay used for risk management with a stock-level short is a common but mistaken reading of what the restriction is actually for.`,
    followUp: `If the PM instead wanted to hedge away just the TECH sector's risk rather than the whole market, would shorting a tech-sector future or ETF work the same way, and does the long-only mandate have anything to say about which sectors the fund is allowed to hedge?`,
  },
  {
    id: "qr-portfolio-20261111-marginal-contribution-to-risk",
    module: "portfolio",
    title: "Marginal contribution to risk (MCTR) vs standalone volatility: why a high-vol stock can barely move the book's risk, and a low-vol one can dominate it",
    difficulty: "core",
    question: `You're sizing a new position in an existing book. The candidate stock has higher standalone annualized volatility than most of your current holdings, and a PM objects to adding it on that basis. What's the flaw in judging a new position by its standalone volatility alone, and what should you look at instead?`,
    thinking: `Standalone volatility only tells you how much a position moves in isolation -- it says nothing about how it moves RELATIVE to the rest of the book, which is what actually matters once it's one piece of a portfolio. A stock's marginal contribution to total portfolio risk depends on its covariance with everything else you hold, not just its own variance: a high-vol stock that's weakly correlated (or negatively correlated) with your existing book can actually REDUCE total portfolio volatility by diversifying it, while a low-vol stock that's highly correlated with your biggest existing positions can increase total risk more than its standalone number suggests. The clean way to formalize this is MCTR: for a portfolio with weight vector w and covariance matrix Sigma, portfolio variance is w'Sigma*w, and each position's marginal contribution to portfolio volatility is (Sigma*w)_i * w_i / portfolio_vol -- which depends on the position's covariance with the WHOLE portfolio, collapsed into one number, not its standalone variance in isolation.`,
    answer: `Standalone volatility ignores how a position correlates with the rest of the book, which is what actually determines its effect on total portfolio risk -- a volatile but diversifying position can lower total risk, while a calm but highly-correlated one can raise it more than its own volatility suggests. The right lens is marginal contribution to risk (MCTR): each position's share of total portfolio volatility, which depends on its covariance with the full portfolio (via Sigma*w), not on its variance alone.`,
    python: `import numpy as np

tickers = ["EXISTING_A", "EXISTING_B", "CANDIDATE"]
vols = np.array([0.15, 0.18, 0.35])          # candidate has by far the highest standalone vol
corr = np.array([[1.00, 0.70, -0.10],         # candidate is slightly NEGATIVELY correlated with the book
                  [0.70, 1.00, -0.05],
                  [-0.10, -0.05, 1.00]])
cov = np.outer(vols, vols) * corr

weights = np.array([0.45, 0.45, 0.10])        # a modest 10% allocation to the candidate
port_var = weights @ cov @ weights
port_vol = np.sqrt(port_var)

mctr = (cov @ weights) * weights / port_vol   # per-position contribution to portfolio vol, sums to port_vol
pct_of_risk = mctr / port_vol

for name, v, p in zip(tickers, vols, pct_of_risk):
    print(f"{name}: standalone vol {v:.2f}, % of portfolio risk {p:.1%}")
# the candidate's standalone vol is 2x the others, but its negative correlation
# makes its share of TOTAL portfolio risk far smaller than its standalone number implies`,
    trap: `Sizing a new position's weight based on matching its standalone vol-adjusted size to existing positions (e.g. "half the dollar weight since it's 2x the vol") -- that heuristic only works if correlations are similar across the book, and silently misprices the position's true risk contribution whenever its correlation profile differs meaningfully from the rest of the portfolio.`,
    followUp: `If the candidate's correlation with the existing book flips from -0.10 to +0.60 in a market stress regime, does its marginal contribution to risk change in a crisis in a way that a backtest built on a single full-sample correlation matrix would miss entirely?`,
  },
  {
    id: "qr-portfolio-20261112-covariance-returns-not-prices",
    module: "portfolio",
    title: "Why a covariance matrix for an optimizer is built from returns, not price levels -- price series share trend, not risk",
    difficulty: "core",
    question: `You're about to build the covariance matrix Sigma that feeds your mean-variance optimizer. A friend suggests skipping the return calculation and just using the cached daily price levels directly -- same data, one less step. What breaks if you build Sigma from prices instead of returns?`,
    thinking: `Think about what each series actually is. A price level behaves like a random walk -- its variance keeps growing with how long a window you look at, so "the price's variance" isn't even a stable number. Two prices can drift upward together for completely unrelated reasons, just because both trended over your sample, and that shared trend shows up as large covariance even when the day-to-day moves are statistically independent. Returns fix both problems: they're the quantity that actually determines how much a position's value moves, and -- unlike prices -- they're roughly stationary, so a covariance estimated from one window is a meaningful number rather than an artifact of how long that window happens to be. Price-level covariance mostly answers "did these two things trend together," not "do they actually co-move."`,
    answer: `Prices are close to a random walk: their variance grows with the length of the sample, so "covariance of prices" mostly just measures whether two series happened to drift in the same direction over your window, not whether they genuinely co-move day to day. Returns are roughly stationary and are the actual quantity that determines portfolio risk (how much the position's value moves), so Sigma must be built from returns -- using price-level covariance would hand the optimizer a number dominated by shared trend and scale, not real risk.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(7)
n = 500

# two independent random walks starting near the same region --
# genuinely unrelated day-to-day moves, by construction
steps_a = rng.normal(0.0, 1.0, n)
steps_b = rng.normal(0.0, 1.0, n)
prices_a = pd.Series(100 + np.cumsum(steps_a))
prices_b = pd.Series(50 + np.cumsum(steps_b))

returns_a = prices_a.pct_change().dropna()
returns_b = prices_b.pct_change().dropna()

# covariance of PRICE LEVELS: dominated by the two walks' drift and scale,
# not by whether the day-to-day moves actually co-move
price_cov = np.cov(prices_a, prices_b)[0, 1]

# covariance of RETURNS: the quantity that actually reflects shared risk,
# since each walk's steps were drawn independently here
return_cov = np.cov(returns_a, returns_b)[0, 1]

print("covariance of price levels:", round(price_cov, 2))
print("covariance of returns:     ", round(return_cov, 6))
# price-level covariance is large here -- it reflects that both series
# drifted over the same stretch, not that they move together day to day
# return covariance correctly reads as near zero -- the true, independent risk`,
    trap: `Thinking normalizing the price series fixes it, e.g. dividing every price by its first observation so both series start at 1.0 -- that only rescales the series, it does nothing about variance growing with the length of the window; the series is still a random walk and still non-stationary, so its covariance is still dominated by shared trend, not co-movement.`,
    followUp: `If a stock does a 2-for-1 split halfway through your price history and you forgot to adjust for it, does using prices or returns make that mistake more dangerous to the covariance estimate?`,
  },
  {
    id: "qr-portfolio-20261113-gross-leverage-not-risk",
    module: "portfolio",
    title: "Two books with identical gross leverage can have very different realized volatility",
    difficulty: "core",
    question: `Both Book A and Book B run 3x gross leverage (sum of absolute weights = 3.0). The PM assumes they're carrying similar risk. Is that assumption safe?`,
    thinking: `Gross leverage is purely a statement about position SIZE -- the sum of absolute dollar exposure relative to NAV -- and says literally nothing about how those positions move together, which is exactly what determines realized portfolio volatility. Portfolio variance is the quadratic form w' Sigma w, so it depends on the full covariance structure: a book that holds 3x gross spread across many names with LOW pairwise correlation and modest individual vols can have dramatically lower realized volatility than a book running the same 3x gross concentrated in a handful of highly-correlated, high-vol names, even though both report an identical leverage number on a risk summary. Leverage tells you how much is at stake per dollar of capital; the covariance matrix tells you how much of that stake actually moves together, and only the second one determines the risk you actually feel.`,
    answer: `No -- gross leverage only measures position size (sum of absolute weights), while realized volatility is w' Sigma w, which depends on the full covariance structure: individual position vols AND how correlated they are. The same 3x gross spread across many low-correlation, modest-vol names can have far lower realized vol than 3x gross concentrated in a few highly-correlated, high-vol names. Leverage and risk are related but not interchangeable, and a PM comparing books on leverage alone is comparing the wrong number.`,
    python: `import numpy as np

n = 10
weights = np.full(n, 3.0 / n)  # 3x gross, spread evenly across 10 names
vol = np.full(n, 0.02)  # same individual vol assumption for both books


def portfolio_vol(weights, vol, corr):
    cov = np.outer(vol, vol) * corr
    return np.sqrt(weights @ cov @ weights)


# book A: low pairwise correlation (diversified)
corr_a = np.full((n, n), 0.1)
np.fill_diagonal(corr_a, 1.0)

# book B: same gross leverage, same position vols, but highly correlated names
corr_b = np.full((n, n), 0.8)
np.fill_diagonal(corr_b, 1.0)

print("Book A (3x gross, low correlation) vol:", round(portfolio_vol(weights, vol, corr_a), 4))
print("Book B (3x gross, high correlation) vol:", round(portfolio_vol(weights, vol, corr_b), 4))
# identical gross leverage, identical individual vols -- very different risk`,
    trap: `Using gross leverage as a proxy for risk when sizing or comparing books -- it's a legitimate constraint on capital usage and margin, but treating it as a risk measure skips over the covariance structure entirely, which is where most of the actual variance comes from in a correlated book.`,
    followUp: `If you wanted a single number that DOES capture both size and correlation structure in one comparable metric across books, what would you report instead?`,
  },
  {
    id: "qr-portfolio-20261114-single-asset-variance-sizing",
    module: "portfolio",
    title: "Why position size should scale with expected_return / variance for one name, before the covariance matrix ever enters the picture",
    difficulty: "core",
    question: `Forget the full optimizer for a second. For a single, standalone position with no other holdings to worry about, why does the "right" size scale as expected return divided by variance, rather than just scaling with expected return alone?`,
    thinking: `This is the single-asset degenerate case of mean-variance optimization, and it's worth having the intuition cold before anyone brings up a covariance matrix. If you only scaled by expected return, two names with identical expected return but wildly different volatility would get the same size -- which can't be right, because the noisier one contributes far more risk per unit of expected gain. Dividing by variance (not volatility) is the part people get wrong on the first try: variance is what actually enters the risk you're bearing in a mean-variance framework, since portfolio risk is quadratic in position size, so the optimal size that maximizes expected return minus a risk penalty falls out of a calculus first-order condition as proportional to return over variance, not return over volatility. This is also exactly the single-asset Kelly-adjacent intuition: a high-conviction, low-vol opportunity should be sized up MORE than a high-conviction, high-vol one, by a factor that grows quadratically worse as volatility grows, not linearly.`,
    answer: `Risk in a mean-variance framework is quadratic in position size, so the marginal risk cost of adding more of a position grows with variance, not volatility. Solving for the size that maximizes expected return minus a risk penalty gives optimal size proportional to expected_return / variance -- dividing by variance rather than volatility is the key detail, since it's variance that actually enters the quadratic risk term the optimizer is balancing against expected return.`,
    python: `import numpy as np

# three names with different return/vol profiles -- A and B share the
# same expected return, to isolate the effect of variance on sizing
names = ["A", "B", "C"]
expected_return = np.array([0.08, 0.08, 0.04])
volatility = np.array([0.15, 0.30, 0.10])
variance = volatility ** 2

risk_aversion = 4.0  # higher = more conservative sizing overall

# single-asset mean-variance optimum: size proportional to
# expected_return / (risk_aversion * variance)
raw_size = expected_return / (risk_aversion * variance)
print(dict(zip(names, raw_size.round(3))))
# A and B share the same expected return, but B's size shrinks far
# more than its vol alone would suggest, because variance -- not vol --
# is what sits in the denominator`,
    trap: `Sizing proportional to expected_return / volatility instead of expected_return / variance -- it looks like a reasonable risk adjustment and even has the right sign, but it understates how punishing high volatility should be, because the actual risk term in the optimization is quadratic in size, not linear.`,
    followUp: `Once you add a second, correlated position, what term enters the sizing formula that wasn't here at all in the single-asset case?`,
  },
  {
    id: "qr-portfolio-20261115-ledoit-wolf-shrinkage",
    module: "portfolio",
    title: "A sample covariance matrix with more assets than time periods is singular -- shrinkage (Ledoit-Wolf) fixes it, not just more lookback",
    difficulty: "hard",
    question: `You're building a covariance matrix for 500 stocks but only have 300 days of return history. The sample covariance matrix is singular -- not invertible -- which breaks a mean-variance optimizer that needs its inverse. Getting more lookback isn't an option (you don't have more history). What do you do?`,
    thinking: `The root problem isn't just invertibility, it's that the sample covariance matrix with fewer periods than assets literally can't see enough independent variation to pin down every one of the N(N+1)/2 numbers in the matrix -- its rank is capped at T, so it has more free parameters than data can support, and some directions in return-space get exactly zero estimated variance, which is what makes it singular. Even when T is a bit bigger than N and technically invertible, sample covariance still systematically overstates the largest eigenvalues and understates the smallest ones -- exactly the directions an optimizer will lever up the hardest. Shrinkage estimators like Ledoit-Wolf blend the noisy sample matrix with a simple, well-behaved target (like a scaled identity or a constant-correlation structure) to pull those extreme eigenvalues back toward the center, trading a little bias for a large reduction in estimation variance.`,
    answer: `Use a shrinkage estimator like Ledoit-Wolf: blend the sample covariance matrix with a well-conditioned target (such as scaled identity or constant correlation) using a shrinkage intensity chosen to minimize expected estimation error. This guarantees a full-rank, invertible, positive-definite matrix regardless of T versus N, and also fixes the sample covariance's tendency to overstate the largest eigenvalues and understate the smallest ones, which is exactly what an optimizer would otherwise lever up on.`,
    python: `import numpy as np
from sklearn.covariance import LedoitWolf

rng = np.random.default_rng(0)
n_assets, n_days = 500, 300  # more assets than observations

true_cov = np.eye(n_assets) * 0.0004  # placeholder "true" structure
returns = rng.multivariate_normal(np.zeros(n_assets), true_cov, size=n_days)

sample_cov = np.cov(returns, rowvar=False)
print("sample cov rank:", np.linalg.matrix_rank(sample_cov), "vs", n_assets, "assets")
# rank is capped at n_days - 1 -- singular, can't invert for an optimizer

# Ledoit-Wolf shrinks toward a well-conditioned target and picks the
# shrinkage intensity analytically to minimize expected estimation error
lw = LedoitWolf().fit(returns)
shrunk_cov = lw.covariance_
print("shrinkage intensity used:", round(lw.shrinkage_, 3))
print("shrunk cov rank:", np.linalg.matrix_rank(shrunk_cov))  # full rank now

# now safe to invert for mean-variance weights
inv_cov = np.linalg.inv(shrunk_cov)`,
    trap: `Trying to "fix" the singularity by just adding a tiny constant to the diagonal without any principled way to choose it -- it does make the matrix invertible, but an arbitrary constant doesn't correct the systematic bias in the eigenvalues the way a properly-estimated shrinkage intensity does, and picking it by trial and error on your own test set is itself a form of overfitting.`,
    followUp: `How would the right shrinkage intensity change if you had 3000 days of history instead of 300, with the same 500 assets?`,
  },
  {
    id: "qr-portfolio-20261116-sleeve-level-risk-parity-correlation",
    module: "portfolio",
    title: "Risk parity applied independently to each sleeve, then combined, double-counts risk the sleeves share -- equal risk contribution per sleeve isn't equal risk contribution in the combined book",
    difficulty: "core",
    question: `You run three strategy sleeves and want each to contribute equal risk to the overall book. Your approach: size each sleeve so its own STANDALONE volatility is equal to the others', then run them together. Does that actually give you equal risk CONTRIBUTION once the three sleeves are combined into one portfolio?`,
    thinking: `Equal standalone volatility and equal contribution to the combined portfolio's risk are only the same thing when the sleeves are uncorrelated with each other, and real strategy sleeves rarely are -- a momentum sleeve and a market-neutral sleeve can still share a market-beta residual, or two sleeves trading overlapping names can share idiosyncratic risk. Marginal contribution to risk depends on each sleeve's covariance with every OTHER sleeve, not just its own standalone variance, so sizing by standalone vol alone ignores exactly the correlation structure that determines how much each sleeve actually adds to the combined book's risk. A sleeve that's correlated with the other two ends up contributing more combined-book risk than its standalone-vol-based weight would suggest, even though each sleeve looks perfectly balanced in isolation.`,
    answer: `No -- equalizing standalone volatility only equalizes risk contribution when the sleeves are uncorrelated. Marginal contribution to risk depends on the full covariance matrix across sleeves, not each sleeve's own variance, so a sleeve correlated with the others contributes more combined risk than its standalone sizing implies. True equal risk contribution has to be solved using the sleeve-level covariance matrix, the same way single-asset risk parity uses the asset-level one.`,
    python: `import numpy as np

# three sleeves sized to equal STANDALONE vol (10% each) by construction
sleeve_returns = np.random.default_rng(1).multivariate_normal(
    mean=[0, 0, 0],
    cov=[[0.10**2, 0.06**2, 0.00],
         [0.06**2, 0.10**2, 0.00],
         [0.00,     0.00,   0.10**2]],
    size=2000,
)
weights = np.array([1.0, 1.0, 1.0])  # equal allocation, equal standalone vol by design

cov = np.cov(sleeve_returns, rowvar=False)
port_var = weights @ cov @ weights
# marginal contribution to risk: how much each sleeve actually adds
mctr = (cov @ weights) * weights / port_var
print("risk contribution share per sleeve:", np.round(mctr / mctr.sum(), 3))
# NOT [0.33, 0.33, 0.33] even though standalone vols were set equal --
# sleeves 1 and 2 share correlation, so together they dominate the risk budget`,
    trap: `Checking that each sleeve's own volatility came out equal and calling the job done -- that number genuinely is balanced, it's just not the number ("contribution to the COMBINED portfolio's risk") that actually determines how much each sleeve matters to the book you're running.`,
    followUp: `If sleeve 3 is a market-neutral strategy with near-zero correlation to the other two, does adding it to the book change the risk contributions of sleeves 1 and 2, even though sleeve 3's own weight didn't change?`,
  },
  {
    id: "qr-portfolio-20261117-cross-sleeve-netting",
    module: "portfolio",
    title: "A name can look diversified sleeve-by-sleeve while the book holds a concentrated net position in it",
    difficulty: "warmup",
    question: `Your long-only equity sleeve and your separately-optimized long-short overlay sleeve each report comfortable position limits on AAPL. Why can the combined book still end up dangerously concentrated in AAPL, and what's the simple fix?`,
    thinking: `Each sleeve's optimizer only sees its own book and enforces its own per-name cap against its own gross or net exposure -- it has no visibility into what the OTHER sleeve is holding in the same underlying instrument. If the long-only sleeve is long 3% AAPL and the overlay sleeve is independently long another 4% AAPL, maybe expressing a totally different thesis, the combined book is long 7% AAPL even though each sleeve individually looks fine against its own cap. This is a netting problem, not an optimization problem: exposure limits need to be checked at the INSTRUMENT level across the whole firm's book, not sleeve by sleeve, which is why risk systems maintain a position-aggregation layer that nets by underlying before any limit check runs.`,
    answer: `Each sleeve's optimizer only enforces limits within its own book, with zero visibility into what other sleeves hold in the same name -- so two sleeves can each be comfortably under their own cap while their combined position in one instrument is well over the firm's real limit. The fix is a position-aggregation layer that nets exposure by underlying instrument across every sleeve before any limit check runs, not a per-sleeve check alone.`,
    python: `import pandas as pd

long_only = pd.Series({"AAPL": 0.03, "MSFT": 0.02, "JPM": 0.025})
overlay = pd.Series({"AAPL": 0.04, "MSFT": -0.01, "GOOGL": 0.015})

# each sleeve individually looks fine against a 5% single-name cap
print((long_only.abs() < 0.05).all())  # True
print((overlay.abs() < 0.05).all())    # True

# but netted at the instrument level, AAPL is well over the real limit
combined = long_only.add(overlay, fill_value=0.0)
print(combined)
breach = combined[combined.abs() >= 0.05]
print(breach)  # AAPL: 0.07 -- invisible to either sleeve's own check`,
    trap: `Trusting a "book-level" risk report that's actually just a sum of each sleeve's own already-rounded summary statistics -- if aggregation happens after each sleeve rounds or caps its own reported exposure, a real cross-sleeve concentration can still be invisible in the summary numbers.`,
    followUp: `If the two sleeves are run by different PMs who don't want to share position-level detail with each other, how do you still get firm-wide netting without leaking each PM's book to the other?`,
  },
  {
    id: "qr-portfolio-20261118-shrinking-optimizer-weights-toward-1overN",
    module: "portfolio",
    title: "Blending the mean-variance optimizer's weights with 1/N as an explicit combination estimator, instead of picking one or the other",
    difficulty: "core",
    question: `Your optimizer's output beats 1/N in-sample but has underperformed it for the last two quarters live, consistent with the well-known result that estimation error can make an optimizer's point-estimate weights worse out-of-sample than just splitting capital equally. Rather than abandoning the optimizer or ignoring the live underperformance, how would you combine the two into a single, more robust set of weights?`,
    thinking: `Recognize that "optimizer vs 1/N" doesn't have to be a binary choice -- it's the same bias-variance tradeoff that shows up everywhere else in estimation, and the standard fix is the same: shrink the high-variance, low-bias estimate (the optimizer's weights, which chase genuinely informative but noisy return/covariance estimates) toward the low-variance, zero-information estimate (1/N, which encodes no view at all but is estimation-error-free by construction). A simple convex combination, some weight alpha on the optimizer's output and 1-alpha on 1/N, is itself a shrinkage estimator, and alpha can be chosen the same way any other shrinkage intensity is chosen -- by how much estimation error dominates, which scales with the number of assets relative to the length of history used to fit expected returns and covariances. More history or fewer assets argues for leaning more on the optimizer; a short history or a large universe argues for leaning more toward equal weight. This isn't a hack bolted onto the optimizer -- it has the same formal grounding as Ledoit-Wolf shrinking a sample covariance matrix toward a structured target, just applied to the WEIGHTS themselves rather than the inputs.`,
    answer: `Combine them as a convex blend, w = alpha times w_optimizer plus (1 - alpha) times w_1overN, treating it as a genuine shrinkage estimator rather than a hack -- the optimizer weights are low-bias but high-variance (they chase real but noisy estimates), and 1/N is zero-variance but carries no information, so blending trades some of each. Alpha should scale with how reliable your return/covariance estimates actually are: more history and fewer assets support leaning more on the optimizer; a short history or a wide universe argues for leaning more toward 1/N. This gives a single tunable dial instead of switching discretely between "trust the optimizer" and "trust equal weight."`,
    trap: `Tuning alpha by backtesting which value would have performed best historically, then using that value going forward -- that's exactly the multiple-testing and overfitting trap this technique exists to avoid, since you're now searching over a continuum of strategies and picking the one that got lucky. Alpha should be set from a principled estimate of how much estimation error dominates (sample size vs number of assets), not from a grid search over backtested performance.`,
    followUp: `How would you extend this same shrinkage idea to blend the optimizer's weights toward something more informative than flat 1/N, like a risk-parity or market-cap-weighted target instead?`,
  },
  {
    id: "qr-portfolio-20261119-turnover-penalty-no-trade-band",
    module: "portfolio",
    title: "Re-optimizing portfolio weights from scratch every rebalance, with no penalty for trading away from current positions, churns the book even when the ranking barely changed",
    difficulty: "core",
    question: `Your mean-variance optimizer recomputes target weights every day from that day's expected returns and covariance matrix, with no reference to where the book currently sits. Turnover ends up far higher than the signal's actual day-to-day information content would justify. What's the fix, and why does it work?`,
    thinking: `A vanilla mean-variance optimizer has no memory of where the book currently sits -- it solves fresh from scratch every call. Near the optimum, the objective function is often nearly FLAT across a range of similarly-good weight vectors, so small day-to-day noise in expected returns or the covariance matrix is enough to flip which "equally good" vector the solver happens to land on. Since transaction costs aren't in the objective at all, the optimizer is blind to manufacturing a trade for essentially zero marginal improvement in expected utility. The fix is to make it cost-aware: add an explicit turnover penalty proportional to the size of each trade into the objective, so it only trades when the alpha improvement is worth the cost, or impose a no-trade band that only lets a name's weight move once it's drifted outside some tolerance from its target. Both exploit the same flatness, biasing the choice toward whatever's closest to current holdings.`,
    answer: `A vanilla optimizer solves from scratch every time with no memory of current holdings, so when the objective is nearly flat near its optimum (common), small input noise flips which "equally good" weight vector gets chosen, manufacturing trades with no real expected-return benefit. Fix it by making the optimizer cost-aware: add an explicit turnover penalty (proportional to the size of each trade) to the objective, or impose a no-trade band that only lets a name's weight move if it has drifted outside some tolerance from its target. Either way, you're biasing the optimizer toward the nearest "almost as good" solution to where the book already sits, costing little expected return while saving a lot of unnecessary turnover.`,
    python: `import numpy as np

current_w = np.array([0.10, 0.05, -0.08, 0.03])
target_w_raw = np.array([0.12, 0.02, -0.11, 0.05])  # fresh optimizer output, no memory

# no-trade band: only move a name if its drift exceeds a tolerance
band = 0.03
drift = target_w_raw - current_w
trade_mask = np.abs(drift) > band          # only these names actually trade
target_w_banded = np.where(trade_mask, target_w_raw, current_w)

print("raw turnover:   ", np.abs(target_w_raw - current_w).sum())
print("banded turnover:", np.abs(target_w_banded - current_w).sum())
# the banded version trades only the name with a big drift; the small,
# likely-noise moves in the others get left alone instead of generating
# tiny, low-value trades`,
    trap: `Setting the no-trade band (or turnover penalty weight) using backtested performance as the selection criterion, rather than independently from expected transaction cost estimates and the signal's known noise level. Tuning the band to maximize backtested Sharpe is itself a form of overfitting to the cost assumptions baked into that one backtest.`,
    followUp: `How would a turnover PENALTY in the objective (continuous, proportional to trade size) behave differently from a no-trade BAND (binary, either trade fully to target or not at all) when the optimal weight for a name drifts just barely outside the band?`,
  },
  {
    id: "qr-portfolio-20261120-ex-ante-vs-realized-tracking-error",
    module: "portfolio",
    title: "An optimizer's ex-ante tracking error forecast is only as good as the covariance matrix it was computed from -- realized tracking error can blow past it with no bug anywhere",
    difficulty: "hard",
    question: `Your optimizer targets 4% ex-ante tracking error against a benchmark, using a covariance matrix estimated over the trailing two years. For months it tracks close to that number. Then markets sell off sharply, correlations across your names spike, and realized tracking error over the next month comes in at 9%. The risk team asks if the optimizer or the tracking-error calculation is broken. What do you tell them?`,
    thinking: `Ex-ante tracking error is a forecast, and like any forecast it's conditional on an assumption -- here, that the covariance matrix used to build the portfolio is a reasonable estimate of the covariance matrix that will actually govern returns going forward. During calm markets, correlations estimated over the last two years are a decent proxy for the next month's correlations, so the forecast tracks reality closely and the setup looks "correct." The moment there's a regime shift -- a selloff where previously loosely-correlated names suddenly move together -- the REALIZED covariance matrix diverges sharply from the trailing-two-year ESTIMATE the optimizer used, and the portfolio that was genuinely optimal under the old covariance structure is no longer tracking anywhere near as tightly under the new one. Nothing in the optimizer or the TE formula broke; the input assumption it was conditioned on simply stopped holding, which is a structurally different failure than a bug and needs a structurally different fix: either a covariance estimate that reacts faster to regime shifts (shorter lookback, EWMA, or a factor model with regime-aware loadings), explicit stress-testing against historical crisis correlation matrices, or simply widening the risk budget to account for estimation risk itself, not just point estimates.`,
    answer: `Neither the optimizer nor the formula is broken -- ex-ante tracking error is a forecast conditioned on the covariance matrix used to build the portfolio, and that two-year trailing estimate no longer describes reality once correlations spike in a selloff. The portfolio was genuinely tracking-error-minimal under the OLD covariance structure; realized TE diverges because the covariance structure itself changed, which is an estimation-risk problem, not a calculation error. The fix is to make the risk model itself more responsive (a shorter lookback or EWMA-weighted covariance, explicit stress scenarios using crisis-period correlations) or to budget for estimation uncertainty directly, rather than treating the ex-ante number as a guarantee rather than a conditional estimate.`,
    python: `import numpy as np

rng = np.random.default_rng(5)
n = 4

# calm-regime covariance: modest correlations, used to BUILD the portfolio
calm_corr = np.array([
    [1.0, 0.2, 0.1, 0.0],
    [0.2, 1.0, 0.2, 0.1],
    [0.1, 0.2, 1.0, 0.2],
    [0.0, 0.1, 0.2, 1.0],
])
vol = np.array([0.15, 0.18, 0.20, 0.22])
calm_cov = np.outer(vol, vol) * calm_corr

active_weights = np.array([0.10, -0.05, 0.08, -0.13])  # vs benchmark, sums near 0
ex_ante_te = np.sqrt(active_weights @ calm_cov @ active_weights)
print("ex-ante TE (calm covariance):", round(ex_ante_te, 4))

# crisis-regime covariance: correlations spike toward 1 across the board,
# the SAME active weights now imply much higher realized tracking error
crisis_corr = np.full((n, n), 0.75)
np.fill_diagonal(crisis_corr, 1.0)
crisis_cov = np.outer(vol, vol) * crisis_corr
realized_te = np.sqrt(active_weights @ crisis_cov @ active_weights)
print("realized TE (crisis covariance, SAME weights):", round(realized_te, 4))
# the optimizer and the formula are identical in both lines -- only the
# covariance matrix's regime changed, and that alone explains the gap`,
    trap: `Responding to a realized-TE breach by immediately re-optimizing against a freshly re-estimated (post-crisis) covariance matrix and declaring the problem fixed. That new estimate is just as conditional as the old one -- it fits the crisis regime that already happened, not necessarily whatever regime comes next, so the same structural fragility persists unless the ESTIMATION approach itself, not just the latest snapshot, changes.`,
    followUp: `If you'd used a shrinkage estimator (like Ledoit-Wolf) for the original covariance matrix instead of the raw trailing-two-year sample, would that have meaningfully reduced this specific gap between ex-ante and realized TE, or does shrinkage address a different kind of estimation error than a regime shift in correlations?`,
  },
  {
    id: "qr-portfolio-20261121-dollar-neutral-not-beta-neutral",
    module: "portfolio",
    title: "A dollar-neutral long/short book (equal long and short notional) is not automatically beta-neutral",
    difficulty: "warmup",
    question: `Your long book and short book each have exactly $10M of notional, so the book is dollar-neutral. The PM asks whether that also makes it market-neutral. What's the answer, and what would you actually check or fix?`,
    thinking: `Dollar-neutral is a statement about net NOTIONAL: longs minus shorts equals zero. Market-neutral is a statement about net BETA exposure: the notional-weighted average beta of the longs minus that of the shorts. These are only guaranteed to coincide if the long and short legs happen to have matching average beta, which nothing about sizing each leg to the same dollar amount enforces. If your long book skews toward higher-beta names (growth, smaller-cap) and your short book skews toward lower-beta names (defensives, mega-cap), the book has positive net beta -- it will still move with the market -- despite being perfectly dollar-neutral on paper. The fix is to check realized net beta directly rather than inferring it from dollar balance, and if it's meaningfully nonzero, either resize the legs to target zero net beta jointly with zero net dollar, or hedge the residual with an index future.`,
    answer: `No -- dollar-neutral only guarantees zero net notional, not zero net market exposure. Net beta is the notional-weighted average beta of the longs minus the shorts, and that's generally nonzero unless the two legs happen to carry matching average beta by coincidence. Check realized net beta directly; if it's not near zero, either resize the legs to target zero net beta jointly with zero net dollar, or hedge the residual with an index future.`,
    python: `import pandas as pd

longs = pd.DataFrame({"ticker": ["A", "B"], "notional": [5_000_000, 5_000_000], "beta": [1.4, 1.2]})
shorts = pd.DataFrame({"ticker": ["C", "D"], "notional": [5_000_000, 5_000_000], "beta": [0.8, 1.0]})

gross_long = longs["notional"].sum()
gross_short = shorts["notional"].sum()
print("dollar-neutral:", gross_long == gross_short)   # True

net_beta_dollars = (longs["notional"] * longs["beta"]).sum() - (shorts["notional"] * shorts["beta"]).sum()
net_beta_pct_of_gross = net_beta_dollars / (gross_long + gross_short)
print(round(net_beta_pct_of_gross, 3))
# meaningfully nonzero -- real net market exposure despite perfect dollar-neutrality`,
    trap: `Conflating "dollar-neutral" with "market-neutral" -- they only coincide when the long and short legs happen to have matching average beta, which dollar-sizing each leg equally does nothing to guarantee.`,
    followUp: `If you instead solve for leg weights to target beta-neutral first, can dollar-neutrality break as a side effect -- and for a strict market-neutral mandate, which constraint should bind as primary?`,
  },
  {
    id: "qr-portfolio-20261122-turnover-with-flows",
    module: "portfolio",
    title: "Computing turnover from weight changes alone overstates it once cash contributions or redemptions also move position sizes",
    difficulty: "core",
    question: `You compute daily portfolio turnover as the sum of absolute weight changes between yesterday and today. On a day when a large external cash contribution lands, turnover spikes even though you didn't trade any more than usual. What's going on, and how do you fix the turnover calculation?`,
    thinking: `Weight is a ratio -- position dollars over total portfolio dollars -- so it moves whenever EITHER the numerator or the denominator changes, even with zero actual trading. A cash inflow grows the denominator (total AUM) for every existing position simultaneously, which mechanically shrinks every weight a little, which the naive sum-of-absolute-weight-changes formula reads as "turnover," even though not a single share was bought or sold. The fix is to separate the two sources: compute turnover from actual EXECUTED trade dollars (what you really bought and sold) divided by AUM, rather than backing turnover out of weight differences, which conflates genuine trading with pure denominator effects from flows. If you only have weight snapshots and genuinely can't see trades directly, you at least need to net out the flow's mechanical effect before attributing the rest to trading.`,
    answer: `A cash flow changes the denominator (total AUM) that every weight is divided by, so weights shift even with zero trading, and a naive sum-of-absolute-weight-change turnover formula can't tell that apart from real trades. Compute turnover from actual executed trade dollars over AUM instead of backing it out of weight snapshots, or at minimum adjust the weight-based formula for the known flow before attributing the residual change to trading.`,
    python: `import pandas as pd

# yesterday: $100 in a single position out of $1,000 total AUM -> weight 0.10
# today: still $100 in that position (no trade), but a $500 cash inflow
# lands, growing AUM to $1,500 -> weight becomes 100/1500 = 0.0667
yesterday_weight = 100 / 1_000
today_weight = 100 / 1_500   # position dollars unchanged, AUM grew from the inflow

naive_turnover = abs(today_weight - yesterday_weight)
print(round(naive_turnover, 4))   # 0.0333 -- looks like real trading happened

# correct approach: turnover should come from executed trade dollars, not weights
executed_trade_dollars = 0.0   # nothing was actually bought or sold today
aum_today = 1_500
true_turnover = executed_trade_dollars / aum_today
print(true_turnover)   # 0.0 -- correctly shows no trading occurred`,
    trap: `Reporting a turnover spike on a flow day as evidence of a strategy change or a bug in the rebalancing logic, when the real cause is purely the denominator effect of money moving in or out, not the position-sizing logic at all.`,
    followUp: `If the fund rebalances back toward target weights immediately after a big inflow, how would you separate "turnover from restoring target weights" from "turnover that's purely an artifact of the flow itself"?`,
  },
  {
    id: "qr-portfolio-20261123-partial-trade-toward-target-convex-costs",
    module: "portfolio",
    title: "When transaction costs are convex in trade size, the optimal rebalance trade is a partial move toward your target weights, not an instant jump to them",
    difficulty: "core",
    question: `Your optimizer computes a new target weight vector every day. If you traded all the way to the new target every single day, turnover and costs would be enormous. If transaction cost is convex in trade size (cost per share rises as you trade a bigger chunk of ADV), why is "trade partway toward the target, not all the way" actually optimal, not just a risk-management compromise?`,
    thinking: `If cost were linear in trade size, you'd want to either trade all the way to the target (if the expected-return pickup from being there exceeds the cost) or not trade at all -- there'd be no reason to stop partway. Convex cost changes this: the marginal cost of the LAST unit traded is higher than the marginal cost of the first unit, so at some point along the way from your current weight to the target, the marginal cost of moving further exceeds the marginal expected-return benefit of being closer to the (still-uncertain, decaying) target signal. The optimal trade size is where marginal expected benefit equals marginal cost -- and because cost curves upward, that crossing point is generically somewhere in the middle, not at either extreme. This is the same first-order-condition logic as any constrained optimization: you stop exactly where the two marginal curves intersect, and convexity in cost is precisely what guarantees that intersection isn't at a corner.`,
    answer: `With convex transaction costs, the marginal cost of trading the last unit toward the target is higher than the marginal cost of the first unit, while the marginal expected-return benefit of closing the remaining gap stays roughly flat or even shrinks as the signal decays. The optimum is where marginal benefit equals marginal cost, and convexity guarantees that crossing point sits strictly between your current weight and the full target -- trading partway isn't a compromise, it's the actual first-order-optimal answer.`,
    trap: `Treating a partial-trade-toward-target rule as purely a heuristic risk-management guardrail ("we trade less aggressively to be safe"), rather than recognizing it falls directly out of the cost-benefit optimization once costs are convex.`,
    followUp: `How does the optimal "trade fraction toward target" change as the signal's decay half-life gets shorter relative to how quickly transaction costs ramp up with size?`,
  },
  {
    id: "qr-portfolio-20261124-position-limits-by-adv-not-fixed-dollars",
    module: "portfolio",
    title: "Capping positions as a percent of average daily volume instead of a fixed dollar amount, so liquidation risk is comparable across names of very different liquidity",
    difficulty: "core",
    question: `Your optimizer currently caps every position at a flat 5 million dollars of notional, regardless of name. A portfolio manager points out that 5 million dollars in a mega-cap stock trading 2 billion dollars a day is nothing, but the same 5 million in a small-cap trading 8 million dollars a day is a huge chunk of a single day's volume. Why does a fixed-dollar cap fail here, and what should replace it?`,
    thinking: `What you actually care about when capping a position isn't its dollar size in isolation, it's how many days it would take to unwind that position without moving the market -- and that depends entirely on the name's own liquidity, not a universal dollar threshold. A fixed-dollar cap applies the same absolute ceiling to every name regardless of how liquid it is, so it's simultaneously too loose on illiquid names, where 5 million could be most of a day's volume and take many days to exit cleanly, and too tight on liquid names, where 5 million is immaterial and the cap leaves real alpha unexploited. The fix is to size the cap relative to each name's own average daily volume, ADV -- for example, cap any position at some percent of 20-day ADV in dollar terms -- so the binding constraint is consistently "this position takes at most N days to unwind," expressed the same way across every name regardless of its absolute liquidity level.`,
    answer: `A flat dollar cap ignores that liquidation risk scales with a position's size RELATIVE to how much the name actually trades, not its absolute dollar size -- the same 5 million dollars is trivial in a mega-cap and dangerous in a small-cap. Replace it with a cap expressed as a percent of average daily volume, e.g. 10% of 20-day ADV in dollar terms, so every position's cap reflects roughly the same number of days to unwind, consistently across the whole universe regardless of each name's absolute liquidity.`,
    python: `import pandas as pd

names = pd.DataFrame({
    "ticker": ["MEGA", "SMALL"],
    "adv_20d_dollars": [2_000_000_000, 8_000_000],
    "proposed_position": [5_000_000, 5_000_000],
})

# flat cap: same 5M ceiling applied to both, regardless of liquidity
names["pct_of_adv_flat_cap"] = names["proposed_position"] / names["adv_20d_dollars"]
print(names[["ticker", "pct_of_adv_flat_cap"]])
# MEGA:  0.25% of ADV -- trivially small
# SMALL: 62.5% of ADV -- would take many days to unwind without moving the price

# ADV-based cap: same 10% of ADV ceiling, scaled per name's own liquidity
adv_cap_pct = 0.10
names["adv_based_cap_dollars"] = adv_cap_pct * names["adv_20d_dollars"]
names["capped_position"] = names[["proposed_position", "adv_based_cap_dollars"]].min(axis=1)
print(names[["ticker", "adv_based_cap_dollars", "capped_position"]])`,
    trap: `Setting the fixed-dollar cap once, based on what seems reasonable for the average name in the book at the time, and never revisiting it as the portfolio's universe drifts toward more or less liquid names over time.`,
    followUp: `Should the ADV used for the cap be a trailing average, or should it account for the fact that ADV itself can collapse right when you most need to exit, like during a liquidity crisis?`,
  },
  {
    id: "qr-portfolio-20261125-covariance-condition-number-check",
    module: "portfolio",
    title: "Checking a covariance matrix's condition number before handing it to a mean-variance optimizer, instead of waiting for the optimizer to produce nonsensical weights",
    difficulty: "warmup",
    question: `Before you run a mean-variance optimization, how would you check whether your covariance matrix estimate is numerically well-behaved enough to trust the optimizer's output, without just running the optimizer first and eyeballing whether the resulting weights look crazy?`,
    thinking: `The condition number of a matrix, the ratio of its largest to smallest eigenvalue, tells you directly how dangerous it is to invert -- and a mean-variance optimizer needs exactly that inverse. A high condition number means the matrix is nearly singular, so tiny estimation noise sitting in the smallest-eigenvalue directions gets massively amplified by the inversion, producing huge, unstable long and short positions along directions that carry almost no real diversification information. This is the same root cause as the classic "more assets than days of history, matrix is singular" problem, just expressed as a continuous severity measure instead of a binary singular-or-not check, which is exactly why it's worth computing up front rather than discovering it only once the optimizer's output already looks deranged.`,
    answer: `Compute the covariance matrix's condition number, the ratio of its largest to smallest eigenvalue, before optimizing. A high condition number means the matrix is nearly singular, so the optimizer's inverse amplifies tiny estimation noise along the smallest-eigenvalue directions into huge, unstable positions. It's a direct, cheap one-line diagnostic, rather than running the optimizer first and trying to reverse-engineer why its weights look deranged.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_assets, n_days = 50, 60  # fewer observations than assets -- a known danger zone

returns = rng.normal(scale=0.01, size=(n_days, n_assets))
cov = np.cov(returns, rowvar=False)

eigenvalues = np.linalg.eigvalsh(cov)
condition_number = eigenvalues.max() / eigenvalues.min()
print("condition number:", condition_number)
# a very large number, often many orders of magnitude, warns that inverting
# this matrix will blow small noise in the weak directions way out of proportion

# compare against a well-conditioned case with far more observations than assets
returns_long_history = rng.normal(scale=0.01, size=(2000, n_assets))
cov_long = np.cov(returns_long_history, rowvar=False)
eigenvalues_long = np.linalg.eigvalsh(cov_long)
print("condition number, more history:", eigenvalues_long.max() / eigenvalues_long.min())`,
    trap: `Treating "is the matrix singular" as a yes-or-no question, checking only whether numpy raises on inversion, when a matrix that technically inverts but has a condition number in the millions is just as dangerous in practice -- it inverts, it just inverts into garbage.`,
    followUp: `Once you've confirmed the condition number is too high, is Ledoit-Wolf shrinkage always the right fix, or are there cases where you'd rather just reduce the number of assets or add a factor structure instead?`,
  },
  {
    id: "qr-portfolio-20261126-hard-constraint-vs-penalty-neutrality",
    module: "portfolio",
    title: "A hard sector-neutrality constraint can make the optimizer infeasible on a given day; a penalty term degrades gracefully instead",
    difficulty: "core",
    question: `You're adding a sector-neutrality requirement to a mean-variance optimizer: no net exposure to any sector. One way is a hard equality constraint (sector exposure exactly zero); another is a penalty term added to the objective that gets expensive as sector exposure grows. When would you pick the penalty over the hard constraint, given that the hard constraint gives you exactly what you asked for?`,
    thinking: `A hard constraint is only as good as the feasible region it defines, and feasibility isn't free -- stack a hard sector-neutrality constraint on top of position limits, a gross exposure cap, and a turnover budget, and it's entirely possible for the combined constraint set to have no feasible solution at all, especially on a day when your alpha happens to be concentrated in names that are hard to hedge within one sector. A solver facing an infeasible hard-constrained problem just fails outright, which in production means no trades get generated at all, on exactly the day you most need the book to rebalance. A penalty term instead degrades gracefully: the optimizer still finds some solution, it just costs more in the objective to carry sector exposure, so on an easy day you get near-exact neutrality and on a constrained day you get a little sector exposure rather than nothing. The real tradeoff is that a penalty needs its weight tuned and never guarantees the constraint is actually satisfied, while a hard constraint guarantees it exactly but can blow up the whole optimization when it's infeasible.`,
    answer: `Pick the penalty when you need the optimizer to always return some usable solution, because a hard constraint combined with position limits, gross caps, and a turnover budget can become infeasible on a given day, and a solver facing an infeasible problem simply fails -- no trades at all. A penalty degrades gracefully: it costs more in the objective to carry sector exposure, so you get near-exact neutrality when it's easy and a little leakage instead of total failure when it's constrained. The cost is that a penalty needs its weight tuned and never guarantees exact neutrality the way a hard constraint does.`,
    python: `import numpy as np

# toy: 3 names, sector memberships, position limits that can make a hard
# sector-neutral constraint infeasible when alpha only exists in one sector
sector = np.array([1, 1, 0])             # names 0,1 in sector A, name 2 in sector B
alpha = np.array([0.02, 0.015, -0.001])  # alpha concentrated in sector A
position_limit = 0.05                    # max |weight| per name

# a hard constraint requires sector_A_exposure == 0, i.e. w0 + w1 == 0 --
# feasible here only because sector A itself has an offsetting short option;
# tighten position_limit further and even that stops being feasible

# a penalty instead just taxes sector exposure in the objective -- always
# evaluable, never infeasible, just a worse score the more exposure it carries
def objective_with_penalty(w: np.ndarray, lam: float) -> float:
    expected_pnl = w @ alpha
    sector_a_exposure = w[sector == 1].sum()
    cost = 0.5 * lam * sector_a_exposure**2
    return -(expected_pnl - cost)

w = np.array([0.05, -0.03, 0.02])
print(objective_with_penalty(w, lam=50.0))
# unlike a hard constraint, this objective is always evaluable -- no solver
# failure, just a worse score the more sector exposure the optimizer carries`,
    trap: `Assuming the hard constraint is strictly "more correct" because it's exact -- in production, an infeasible hard-constrained optimization that returns no trade list at all is often worse than a slightly-off penalty-based one that still rebalances the book.`,
    followUp: `How would you tell, from a backtest, whether your penalty weight is set too loose (sector exposure creeping) or too tight (unnecessarily sacrificing alpha)?`,
  },
  {
    id: "qr-portfolio-20261127-kelly-correlated-multi-asset",
    module: "portfolio",
    title: "Summing each asset's own single-asset Kelly fraction across a correlated multi-asset book over-levers the portfolio",
    difficulty: "hard",
    question: `Your desk has three signals, each independently sized at its own single-asset Kelly fraction based on that asset's own edge and variance. Summed naively, the book runs at what looks like a sensible total leverage. In a market-wide selloff all three positions lose money simultaneously, far worse than the "independent bets" sizing assumed. What did the single-asset Kelly math miss, and what should replace it?`,
    thinking: `Go back to what the single-asset Kelly formula, f-star equals mu over sigma-squared, actually assumes: a single bet's own mean and variance, with no reference to anything else in the book. Summing those fractions across positions implicitly treats the three bets as if their outcomes were independent, or at least that each one's sizing logic doesn't need to know about the others -- but real sizing has to maximize growth for the portfolio's combined outcome, not three separate optimizations bolted together. The actual multi-asset generalization replaces the scalar mu over sigma-squared with the vector-matrix form f-star equals Sigma-inverse times mu, where Sigma is the full covariance matrix across all the bets, not just each one's own diagonal variance -- and that inverse is exactly what captures how much cross-correlation should shrink your total sizing versus truly independent bets. When the three signals are positively correlated, as most things are in a broad selloff, Sigma-inverse-mu sizes smaller than the naive per-asset sum would, precisely because a shared risk factor means the bets aren't three independent chances to be right, they're closer to one leveraged bet on whatever moves all three together. The naive sum systematically overstates how diversified the book's growth-optimal size should be whenever the components are correlated, which is almost always, and the degree of overstatement gets worse as correlation rises.`,
    answer: `Single-asset Kelly (mu over sigma-squared) sizes each bet as if it were the only bet in the world, so summing those fractions across correlated assets ignores that a shared risk factor can make all three move together -- turning what looked like three independent chances to be right into something closer to one larger, more concentrated bet. The correct multi-asset generalization is f-star equals Sigma-inverse times mu, using the full covariance matrix across all positions, not each asset's own variance in isolation; that inverse is exactly what scales total sizing down as correlation rises. The naive per-asset sum overstates growth-optimal size whenever assets are positively correlated, which is the normal case, not the exception.`,
    python: `import numpy as np

mu = np.array([0.05, 0.04, 0.03])          # each bet's expected edge

# naive: treat each asset's own variance in isolation, ignore correlation
sigma_diag = np.array([0.04, 0.03, 0.02])  # each asset's own variance
naive_kelly = mu / sigma_diag
print("naive per-asset sum:", round(naive_kelly.sum(), 3))

# correct: full covariance matrix, including positive cross-correlation
# from a shared market factor all three bets load on
corr = 0.6
cov = np.outer(np.sqrt(sigma_diag), np.sqrt(sigma_diag)) * corr
np.fill_diagonal(cov, sigma_diag)

full_kelly = np.linalg.solve(cov, mu)       # Sigma^-1 * mu, no explicit inverse needed
print("portfolio-level Kelly fractions:", np.round(full_kelly, 3))
print("portfolio-level total:          ", round(full_kelly.sum(), 3))
# noticeably smaller total than the naive sum once correlation is accounted for`,
    trap: `Fixing this by applying one flat fractional-Kelly haircut, say quarter-Kelly, to the naive per-asset sum and calling it conservative enough. A single scalar haircut shrinks everything proportionally, but it doesn't change which bets get cut relative to each other -- it leaves the portfolio over-concentrated in correlated exposure, just at a smaller overall size, rather than actually re-allocating away from the correlated cluster the way Sigma-inverse-mu would.`,
    followUp: `If you don't trust your covariance matrix estimate because the sample is small relative to the number of assets, does blindly plugging a noisy Sigma into Sigma-inverse-mu create a new problem of its own? (Yes -- matrix inversion amplifies estimation error, especially when Sigma is close to singular from highly correlated or redundant bets, so in practice this needs the same shrinkage treatment any covariance-based optimizer needs, not a raw sample covariance fed straight into the formula.)`,
  },
  {
    id: "qr-portfolio-20261128-fractional-share-rounding-drift",
    module: "portfolio",
    title: "Rounding optimizer weights to whole shares can round a small position to zero -- and the leftover cash needs a policy",
    difficulty: "core",
    question: `Your target weights come out of the optimizer as continuous numbers, but your broker only lets you trade whole shares. For a $500,000 book with positions ranging from a $15 stock to a $2,800 stock, what happens when you round every target dollar amount down to the nearest whole share, and does it matter more for some positions than others?`,
    thinking: `Rounding to whole shares is a discretization error, and the SIZE of that error relative to the position is what matters, not its absolute size in dollars. One share of a $2,800 stock is a rounding error of at most $2,800 against what might be a $50,000 target position, under 6% relative error. One share of a $15 stock against a tiny $300 target position is a rounding error of up to $15 against $300, a full 5% relative error from a single share alone, and if the target position is only $50, a single share is a 30% relative error, potentially rounding the position to zero shares entirely and dropping it from the book completely even though the optimizer wanted a nonzero position there. High-priced, small-target-weight positions and low-priced, small-target-weight positions both suffer, but for different reasons: expensive stocks have coarse dollar granularity per share, cheap stocks just naturally get assigned few target dollars in a diversified book, making both more exposed to whole-share rounding than a mid-priced position with a meaningfully-sized target weight. The leftover cash from systematically rounding down also doesn't vanish -- it needs an explicit policy, whether that's holding it in cash, sweeping it proportionally into the largest positions, or using it as a buffer against the next day's rebalance.`,
    answer: `Rounding to whole shares is a discretization error whose size relative to the position depends on share price and target dollar size together, not on the stock's price alone -- a $50 target position in a $2,800 stock can round to zero shares entirely, a far worse relative error than one share's rounding on a well-sized $50,000 position in the same stock. Small target-weight positions, whichever direction they're small from (high price or low allocation), are the most exposed, and the systematically-rounded-down leftover cash needs an explicit policy rather than being ignored.`,
    python: `import numpy as np
import pandas as pd

prices = pd.Series({"CHEAP": 15.0, "MID": 120.0, "EXPENSIVE": 2800.0})
target_dollars = pd.Series({"CHEAP": 300.0, "MID": 50_000.0, "EXPENSIVE": 50_000.0})

target_shares_exact = target_dollars / prices
whole_shares = np.floor(target_shares_exact)        # broker only fills whole shares
executed_dollars = whole_shares * prices

relative_rounding_error = (target_dollars - executed_dollars) / target_dollars
leftover_cash = (target_dollars - executed_dollars).sum()

print(pd.DataFrame({
    "target_shares_exact": target_shares_exact.round(2),
    "whole_shares": whole_shares,
    "relative_error_pct": (relative_rounding_error * 100).round(1),
}))
print("total uninvested leftover cash:", round(leftover_cash, 2))
# the small-dollar CHEAP position shows a far larger relative error than
# the well-sized MID or EXPENSIVE positions, despite its low share price`,
    trap: `Assuming this problem only matters for retail-sized accounts -- it resurfaces at any account size for whichever positions happen to be small relative to a high share price, which is exactly the position type a long tail of a diversified book tends to contain.`,
    followUp: `If your broker (or a fractional-share product) does allow fractional shares, does that eliminate this problem entirely, or just shrink it? (Shrinks it, doesn't eliminate it -- most fractional-share venues still round to some minimum increment such as a hundredth of a share or a minimum dollar amount, and some instruments, like certain derivatives or thinly-traded names, may not support fractional execution at all, so the same relative-error logic still applies at a smaller scale.)`,
  },
  {
    id: "qr-portfolio-20261129-covariance-shrinkage-ledoit-wolf",
    module: "portfolio",
    title: "Shrinking a noisy sample covariance matrix toward a structured target before handing it to a mean-variance optimizer",
    difficulty: "hard",
    question: `You have 5 years of daily returns (about 1,250 observations) for a universe of 2,000 stocks, and you want a covariance matrix for a mean-variance optimizer. Why is the raw sample covariance matrix a bad idea here, and what's the standard fix?`,
    thinking: `The sample covariance matrix needs roughly as many independent observations as there are assets to be well-estimated, and ideally several times more; with 2,000 assets and only 1,250 observations, you have fewer observations than assets, which means the sample covariance matrix is singular (not invertible) or numerically unstable even where it is technically invertible. An optimizer handed this matrix doesn't just get mildly wrong numbers, it tends to produce extreme, concentrated weights on whatever combination of assets happened to look (spuriously, from noise) most attractive in-sample, because the optimizer is implicitly trusting every entry of a very noisy matrix as if it were precisely estimated. Shrinkage estimators like Ledoit-Wolf address this by blending the noisy sample covariance matrix with a simpler, lower-variance structured target (like a constant-correlation matrix, or a single-factor model) -- the shrinkage intensity is chosen to minimize expected estimation error, and the result trades a small amount of bias (toward the simple structure) for a large reduction in variance (noise), which is usually a very good trade when the sample size is small relative to the number of assets.`,
    answer: `With more assets than observations, the sample covariance matrix is singular or near-singular and dominated by estimation noise -- an optimizer fed it chases spurious in-sample relationships and produces extreme, unstable weights. The standard fix is shrinkage (Ledoit-Wolf): blend the noisy sample covariance with a simpler, lower-variance structured target (constant correlation, or a factor model), choosing the blend weight to minimize expected estimation error. It trades a little bias for a large reduction in variance, which is the right trade when observations are scarce relative to the number of assets.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n_obs, n_assets = 150, 200   # fewer observations than assets, as in the prompt (scaled down)
returns = rng.normal(0, 0.01, size=(n_obs, n_assets))

sample_cov = np.cov(returns, rowvar=False)
eigenvalues = np.linalg.eigvalsh(sample_cov)
print("smallest eigenvalue of sample cov:", eigenvalues.min())
# near zero (or negative due to floating point) -- confirms near-singularity

# Ledoit-Wolf-style shrinkage: blend toward a constant-correlation target
# built from each asset's own variance and the AVERAGE pairwise correlation
variances = np.diag(sample_cov)
avg_corr = 0.15   # illustrative; a real implementation estimates this from data
std_outer = np.sqrt(np.outer(variances, variances))
constant_corr_target = avg_corr * std_outer
np.fill_diagonal(constant_corr_target, variances)   # keep true variances on the diagonal

shrinkage_intensity = 0.4   # illustrative; Ledoit-Wolf derives this analytically
shrunk_cov = shrinkage_intensity * constant_corr_target + (1 - shrinkage_intensity) * sample_cov

shrunk_eigenvalues = np.linalg.eigvalsh(shrunk_cov)
print("smallest eigenvalue of shrunk cov:", shrunk_eigenvalues.min())
# comfortably positive -- shrinkage restores a well-conditioned matrix`,
    trap: `Reaching for shrinkage only after the optimizer visibly breaks (produces absurd weights or errors out) -- a near-singular covariance matrix can also produce weights that look merely "aggressive" rather than obviously broken, quietly driving excessive concentration and turnover for a long time before anyone traces it back to the covariance estimate itself.`,
    followUp: `Does shrinkage toward a constant-correlation target make sense for every asset universe, or would a different target be more appropriate for some? (A single-factor or multi-factor model target (shrinking toward covariance implied by common factors like market beta and sector) is often more appropriate than a flat constant-correlation target for an equity universe with well-known factor structure, since it encodes genuine structural information about why assets co-move rather than assuming one uniform correlation across completely different sectors.)`,
  },
  {
    id: "qr-portfolio-20261130-adv-position-limit-self-defeating",
    module: "portfolio",
    title: "Position limits set as a percent of average daily volume can be self-defeating when your own trades move that volume",
    difficulty: "hard",
    question: `Your fund caps every position at 10% of a name's 20-day average daily volume (ADV), to keep liquidation risk bounded. The strategy scales up, and now your own trading is a meaningful fraction of several names' reported volume. What breaks?`,
    thinking: `The whole point of an ADV-based cap is to size a position against an independent measure of how much the market can absorb -- but ADV is computed from REPORTED trading volume, and once your own flow is a meaningful share of that reported volume, the measure you're using to size your risk is partly caused by your own past trading, not purely an external liquidity signal; this is a reflexive, chicken-and-egg loop: trading more pushes ADV up, which raises your own allowed position size, which lets you trade even more, in a feedback cycle that can quietly inflate your apparent "safe" capacity well past what the market could actually absorb from a THIRD party's perspective if you needed to exit in a hurry. The practical fix is to separate "volume I caused" from "volume that would exist without me" -- using an ADV measure that either predates your current participation, or explicitly nets out your own historical fills, so the cap reflects genuine third-party liquidity rather than partially reflecting itself.`,
    answer: `Once your own trading is a meaningful share of reported volume, ADV stops being an independent liquidity measure -- trading more inflates ADV, which raises your allowed position size, which lets you trade even more, a reflexive feedback loop. The cap needs to be based on volume that would exist WITHOUT your participation: net your own historical fills out of the ADV calculation, or use a volume estimate from before you scaled up, so the limit reflects genuine third-party liquidity rather than partly reflecting your own footprint.`,
    python: `import pandas as pd

volume = pd.DataFrame({
    "day": range(1, 6),
    "total_reported_volume": [100_000, 110_000, 130_000, 150_000, 180_000],
    "your_own_volume": [5_000, 12_000, 25_000, 40_000, 60_000],
})

# naive ADV includes your own flow -- it's partly self-referential
volume["naive_adv"] = volume["total_reported_volume"].rolling(5, min_periods=1).mean()

# third-party ADV: strip your own fills out before averaging, so the
# limit reflects what the market WITHOUT you could actually absorb
volume["third_party_volume"] = volume["total_reported_volume"] - volume["your_own_volume"]
volume["third_party_adv"] = volume["third_party_volume"].rolling(5, min_periods=1).mean()

print(volume[["day", "naive_adv", "third_party_adv"]])
# naive_adv rises partly BECAUSE your own trading rose -- third_party_adv
# shows the more honest, non-reflexive liquidity picture`,
    trap: `Assuming this problem only matters for a single giant fund -- several correlated strategies each individually small relative to ADV, but all trading the same crowded factor at the same time, can collectively create the exact same reflexive volume inflation without any single participant looking large enough on their own to suspect it.`,
    followUp: `How would you detect, after the fact, whether a name's ADV growth over the past year is organic or mostly caused by your own scaling? (Compare the correlation between your own position size in that name over time and its ADV growth -- a name whose ADV closely tracks your own participation's growth, while comparable un-traded peers' ADV stayed flat, is a strong sign the growth is self-caused rather than organic.)`,
  },
  {
    id: "qr-portfolio-20261201-blending-two-risk-models",
    module: "portfolio",
    title: "Blending a fundamental factor-model covariance with a statistical (PCA) factor-model covariance instead of picking one",
    difficulty: "warmup",
    question: `You have two ways to estimate the covariance matrix feeding your optimizer: a fundamental factor model (named factors like value, size, sector, built from analyst-defined exposures) and a statistical factor model (the top few principal components of historical returns, with no human-assigned meaning). Why might you use a weighted blend of both instead of just picking the better one?`,
    thinking: `The two approaches make different, complementary mistakes. A fundamental model is only as good as its named factor list -- if a real source of common risk isn't one of the factors you defined (an emerging risk theme, a correlation pattern specific to the current regime), the fundamental model's covariance will miss it entirely, no matter how well-estimated its named factors are. A statistical (PCA) model finds whatever risk is actually IN the data, including things nobody thought to name, but its components have no economic interpretation, can flip or reorder from one re-estimation window to the next, and tend to be noisier out of sample because they're fit purely to realized covariance rather than anchored to a stable structural story. Blending them (a weighted average of the two covariance matrices, or stacking both sets of factors into one combined model) hedges against each one's specific blind spot: the fundamental model anchors the stable, interpretable, well-understood risks, while the statistical model's residual captures whatever structure the named factors missed. This is the same logic as combining z-scored signals of different reliability with inverse-variance weighting, just applied one level up, to the covariance estimate that FEEDS the optimizer rather than to the alpha signal itself.`,
    answer: `A fundamental model can only capture risk through the factors you explicitly named, so it misses anything outside that list; a statistical (PCA) model captures whatever covariance structure is actually in the data but with uninterpretable, noisier, regime-unstable components. Blending both -- a weighted average of the two covariance matrices, or using the statistical model's residual on top of the fundamental factors -- hedges each approach's specific blind spot rather than betting the whole risk model on one of them being complete.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(11)
n_assets, n_days = 30, 500
returns = pd.DataFrame(rng.normal(0, 0.01, (n_days, n_assets)))

# fundamental-style covariance: built from a small number of "named" factor exposures
# (toy stand-in: regress each asset on 3 synthetic named factors, keep only that structure)
named_factors = rng.normal(0, 0.01, (n_days, 3))
betas = np.linalg.lstsq(named_factors, returns, rcond=None)[0]  # (3, n_assets)
fundamental_cov = betas.T @ np.cov(named_factors.T) @ betas
fundamental_cov += np.diag(returns.var().values) * 0.1  # idiosyncratic residual

# statistical covariance: plain sample covariance, which implicitly contains
# whatever the top principal components of realized returns actually were
statistical_cov = returns.cov().to_numpy()

# blend: weight toward the fundamental model's stability, but let the statistical
# model's covariance structure fill in whatever the named factors missed
w = 0.6
blended_cov = w * fundamental_cov + (1 - w) * statistical_cov

print(np.allclose(blended_cov, blended_cov.T))  # still symmetric, safe to feed an optimizer`,
    trap: `Assuming "statistical" automatically means "more accurate" because it's fit directly to the data with no human assumptions -- a model with no structural anchor can overfit to a noisy estimation window and produce components that reorder or flip sign the next time you re-estimate it, which is exactly the instability a fundamental model's named, persistent factors are designed to avoid.`,
  },
  {
    id: "qr-portfolio-20261202-tangency-vs-min-variance-robustness",
    module: "portfolio",
    title: "The minimum-variance portfolio is more robust to estimation error than the tangency portfolio -- because it never sees expected returns",
    difficulty: "core",
    question: `Mean-variance optimization gives you two natural candidate portfolios on the efficient frontier: the global minimum-variance portfolio (ignores expected returns entirely) and the tangency portfolio (maximizes Sharpe, using both the covariance matrix AND expected-return estimates). Which one is more robust to estimation error in practice, and why?`,
    thinking: `The global minimum-variance portfolio depends ONLY on the covariance matrix, and while covariance estimates are themselves noisy, they're the more stable half of the optimizer's inputs -- variances and correlations tend to be estimated with reasonable precision from a few years of daily data. The tangency portfolio additionally requires expected-return estimates, and expected returns are notoriously the noisiest input in the whole framework: tiny differences in estimated mean returns can swing the tangency weights wildly, because the optimizer treats your best guess as if it were known with certainty and happily takes huge, concentrated bets on whichever asset's estimated return looks best, even if that estimate is well within noise of a competitor's. This is the classic "mean-variance optimization is an error maximizer" critique in its sharpest form: removing the expected-return input entirely sidesteps the single noisiest part of the whole pipeline, which is exactly why minimum-variance portfolios often perform competitively with, or better than, full mean-variance-optimized ones out of sample.`,
    answer: `The minimum-variance portfolio is generally more robust, because it depends only on the covariance matrix, which is noisy but comparatively stable, while the tangency portfolio also needs expected-return estimates -- by far the noisiest input in the framework -- and the optimizer treats small, noisy differences in those estimates as if they were certain, producing wildly unstable, concentrated weights. This is why minimum-variance portfolios often hold up better out of sample despite deliberately ignoring return forecasts.`,
    python: `import numpy as np

# the "true" covariance is stable; treat it as known for this illustration
cov = np.array([
    [0.040, 0.010, 0.006, 0.004, 0.002],
    [0.010, 0.035, 0.008, 0.003, 0.002],
    [0.006, 0.008, 0.030, 0.005, 0.003],
    [0.004, 0.003, 0.005, 0.025, 0.004],
    [0.002, 0.002, 0.003, 0.004, 0.020],
])
inv_cov = np.linalg.inv(cov)
ones = np.ones(5)

# min-variance weights: depend ONLY on cov, no return estimate needed
min_var_weights = inv_cov @ ones / (ones @ inv_cov @ ones)

# tangency weights for TWO slightly different, equally plausible
# expected-return estimates -- see how much the weights swing
mu_a = np.array([0.08, 0.07, 0.065, 0.075, 0.07])
mu_b = np.array([0.075, 0.075, 0.07, 0.07, 0.075])  # tiny perturbation

tangency_a = inv_cov @ mu_a / (ones @ inv_cov @ mu_a)
tangency_b = inv_cov @ mu_b / (ones @ inv_cov @ mu_b)

print("min-variance weights:    ", min_var_weights.round(3))
print("tangency weights (mu_a): ", tangency_a.round(3))
print("tangency weights (mu_b): ", tangency_b.round(3))
# a small change in estimated expected returns swings tangency weights
# far more than min-variance weights, which never saw mu at all`,
    trap: `Concluding from this that you should ALWAYS skip expected-return forecasting and run minimum-variance -- minimum-variance only looks better because the comparison's expected-return estimates were pure noise; if you genuinely have a skillful alpha signal, throwing it away is its own mistake. The real lesson is that mean-variance optimization amplifies whatever noise is in your inputs, so the fix is usually shrinking or regularizing the return estimates, not abandoning them outright.`,
    followUp: `Does shrinking the expected-return vector toward a common mean (same logic as Ledoit-Wolf shrinkage for covariance) help stabilize tangency weights the same way? (Yes, for the same underlying reason -- pulling extreme, noisy individual return estimates toward a shared prior reduces the spread the optimizer can exploit, trading a bit of bias for a large reduction in estimation-driven variance in the resulting weights, mirroring exactly why covariance shrinkage helps the risk side of the same problem.)`,
  },
  {
    id: "qr-portfolio-20261203-per-factor-box-limits-vs-joint-risk-budget",
    module: "portfolio",
    title: "Capping each factor exposure independently still lets two correlated factors stack into a much bigger combined bet than either limit implies",
    difficulty: "core",
    question: `Your mandate caps each individual factor exposure at 0.3 (in standardized units), checked independently per factor. Your book ends up with a Growth exposure of 0.3 and a Momentum exposure of 0.3 -- both comfortably within their own limits. Growth and Momentum happen to be 0.8-correlated this regime. Did the per-factor box constraints actually keep your combined factor risk under control?`,
    thinking: `A box constraint on each factor only asks one question per factor, in isolation: "is this number inside its own range?" It has no mechanism for seeing that two DIFFERENT factors, both individually compliant, can combine into something much riskier than either limit alone implies, because the combined variance of two exposures isn't just the sum of their individual variances -- it's w1-squared times var1, plus w2-squared times var2, PLUS a cross term of 2 times the correlation times both weights times both volatilities. When that correlation is high and positive, the cross term adds meaningfully to the total instead of just letting the two risks offset or average out, so maxing out two correlated factors at their individual limits produces a combined volatility bigger than either standalone limit was ever calibrated to allow, and the gap between "each piece is fine" and "the combination is fine" grows with the correlation. A joint constraint on the combined factor-risk volatility (or tracking error contribution from the whole factor block together) catches exactly the interaction that per-factor box constraints are structurally blind to.`,
    answer: `No -- box constraints check each factor in isolation and have no way to see that two individually-compliant, correlated factors can combine into materially more combined risk than either limit alone was calibrated for. With both factors at their 0.3 limit and a 0.8 correlation between them, the combined factor-risk volatility comes out near 0.57 -- almost double a single factor's own limit -- because the cross-correlation term in the two-factor variance formula adds on top of, not instead of, each factor's own contribution. A joint constraint on the combined factor-risk volatility (not just each factor's box) is what actually controls this.`,
    python: `import numpy as np

box_limit = 0.3
rho = 0.8  # Growth and Momentum, correlated this regime
factor_cov = np.array([[1.0, rho], [rho, 1.0]])  # unit factor vols, for clarity

# worst case allowed by independent per-factor box constraints: both
# maxed out, same sign -- nothing in a box constraint forbids this
w_boxed = np.array([box_limit, box_limit])
combined_vol_boxed = np.sqrt(w_boxed @ factor_cov @ w_boxed)
print("each factor within its own 0.3 box limit:", w_boxed)
print("combined factor-risk volatility:          ", round(combined_vol_boxed, 4))

# a joint budget on COMBINED factor vol, set equal to one factor's own
# box limit, forces each exposure down well below that same box limit
scale = box_limit / combined_vol_boxed
w_budgeted = w_boxed * scale
print("exposures once scaled to a combined vol budget of", box_limit, ":", w_budgeted.round(4))
print("combined vol after scaling:", round(np.sqrt(w_budgeted @ factor_cov @ w_budgeted), 4))`,
    trap: `Treating a long list of per-factor box constraints as equivalent to "overall factor risk is controlled" -- a risk report that only shows each factor exposure against its own limit, with every line green, can still be hiding a large, concentrated macro bet that only becomes visible once you look at the combined, correlation-aware risk of the whole factor block together.`,
    followUp: `What happens to this gap if the two factors are instead strongly NEGATIVELY correlated, say rho equals -0.8, with both exposures still maxed at +0.3? (The cross term flips sign and now partially cancels instead of adding, so the combined volatility comes out well BELOW either factor's own limit -- box constraints aren't wrong in that case, they're just leaving risk budget on the table, which is the mirror image of the same underlying blindness to correlation.)`,
  },
  {
    id: "qr-portfolio-20261204-horizon-mismatch-covariance-expected-return",
    module: "portfolio",
    title: "Feeding a daily covariance matrix and a monthly-horizon alpha into the same mean-variance optimizer",
    difficulty: "core",
    question: `Your alpha signal is designed to predict returns over the next month and is scaled accordingly. Your risk model estimates covariance from daily returns. You plug both straight into a mean-variance optimizer, maximizing mu'w minus (lambda/2) w'Sigma w. What goes wrong, and how do you fix it before it ever reaches the optimizer?`,
    thinking: `A mean-variance optimizer only makes sense when the expected-return vector and the covariance matrix are stated over the SAME horizon -- the risk-aversion tradeoff it's solving is literally "return over this period versus variance over this period," and if one side is a monthly number while the other is a daily number, the lambda you tune is secretly absorbing a roughly 21x scale mismatch, since variance scales linearly with horizon under the usual i.i.d. approximation, so monthly variance is about 21 times daily variance, not the covariance matrix you actually have. The practical effect is that your "risk aversion" parameter stops meaning what you think it means and starts silently encoding a horizon-conversion factor instead, so if you ever change your alpha's forecast horizon, or your lookback window for the covariance estimate, lambda needs to be re-tuned from scratch even though your actual risk tolerance hasn't changed at all. The fix is mechanical: scale one side to match the other's horizon explicitly before either reaches the optimizer, so lambda keeps a stable, interpretable meaning across changes to either input.`,
    answer: `Mean-variance optimization implicitly assumes mu and Sigma are both stated over the same horizon; a monthly alpha against a daily covariance matrix is off by roughly a factor of 21 (the number of trading days you're implicitly compounding over), which the optimizer can't see -- it just folds that mismatch into whatever lambda happens to produce reasonable-looking weights. Scale the daily covariance matrix up to the alpha's horizon (roughly Sigma_daily times the number of periods, under the standard i.i.d. approximation) before it reaches the optimizer, so lambda keeps one stable, horizon-independent meaning.`,
    python: `import numpy as np

n_assets = 4
rng = np.random.default_rng(0)
raw = rng.normal(0, 0.01, (n_assets, n_assets))
daily_cov = raw @ raw.T  # PSD, a stand-in for a real daily covariance matrix

monthly_alpha = np.array([0.02, -0.01, 0.015, 0.005])  # next ~21 trading days
trading_days_per_month = 21

# WRONG: feed the daily covariance straight in against a monthly alpha --
# lambda now secretly absorbs a ~21x horizon mismatch
wrong_sigma = daily_cov

# RIGHT: scale variance to the alpha's own horizon first (iid approximation:
# variance scales linearly with the number of periods)
horizon_matched_sigma = daily_cov * trading_days_per_month

lam = 5.0
weights_wrong = np.linalg.solve(lam * wrong_sigma, monthly_alpha)
weights_right = np.linalg.solve(lam * horizon_matched_sigma, monthly_alpha)

print("gross exposure, mismatched horizons:", np.abs(weights_wrong).sum())
print("gross exposure, horizon-matched:    ", np.abs(weights_right).sum())
# the mismatched version runs roughly 21x the gross exposure for the
# SAME lambda, purely from the horizon mismatch -- not a risk preference`,
    trap: `Treating lambda as a pure, portable "risk aversion" dial that should transfer across strategies or rebalance frequencies. If mu and Sigma aren't horizon-matched, lambda is partly a disguised unit-conversion factor, and tuning it to "look right" on one horizon setup silently breaks the moment you change either the alpha's forecast horizon or the covariance lookback window.`,
  },
  {
    id: "qr-portfolio-20261205-stale-price-covariance-bias",
    module: "portfolio",
    title: "Non-synchronous trading bias: stale prices make an illiquid name look like a great diversifier",
    difficulty: "hard",
    question: `Your covariance matrix mixes a heavily-traded large cap with a thinly-traded micro cap that sometimes goes a day or two without a print (its "close" is really a stale carried-forward price). Measured on daily closes, the micro cap's volatility looks unusually low and its correlation to everything else looks unusually low too. The optimizer responds by giving it a large allocation, as if it were a great diversifier. What's actually going on?`,
    thinking: `A price that doesn't update isn't reporting zero volatility, it's failing to report AT ALL on those days -- and a naive close-to-close return calculation can't tell the difference, since every stale day computes to a return of exactly zero. A return of exactly zero contributes nothing to either the variance sum or the cross-product sum with another asset's return, so it mechanically drags down both the measured variance and the measured covariance. This is the classic non-synchronous trading bias (the Scholes-Williams problem): infrequent trading shrinks both an asset's own measured variance and its measured correlation with assets that trade every day, making an illiquid name look like a safer, better diversifier than it actually is. An optimizer handed this understated risk and understated correlation does exactly what an error maximizer does -- it leans hard into whatever looks best, which here is a measurement artifact, not a real diversification benefit.`,
    answer: `Stale pricing from infrequent trading mechanically shrinks both the illiquid name's measured variance and its measured correlation with everything else, because a non-trading day shows up as a return of exactly zero, contributing nothing to either statistic -- the classic non-synchronous trading (Scholes-Williams) bias. The optimizer, seeing artificially low risk and correlation, overallocates to what looks like a great diversifier but is really a measurement artifact; the fix is a liquidity floor or a Scholes-Williams-style correction, not trusting the raw close-to-close covariance.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 500

true_micro_ret = rng.normal(scale=0.03, size=n)        # genuinely volatile, correlated
market_ret = rng.normal(scale=0.015, size=n)
true_micro_ret += 0.5 * market_ret                      # real correlation to the market

# simulate the micro cap only printing on 40% of days -- other days repeat
# the prior close, so the MEASURED return on a stale day is exactly zero
trades = rng.random(n) < 0.4
measured_micro_ret = np.where(trades, true_micro_ret, 0.0)

print("true corr:     ", round(np.corrcoef(true_micro_ret, market_ret)[0, 1], 3))
print("measured corr: ", round(np.corrcoef(measured_micro_ret, market_ret)[0, 1], 3))
print("true std:      ", round(true_micro_ret.std(), 4))
print("measured std:  ", round(measured_micro_ret.std(), 4))
# both measured numbers are pulled toward zero -- not because the asset
# got safer, but because stale days inject fake zero returns`,
    trap: `Fixing this by forward-filling or interpolating the stale price. Forward-fill is exactly what produced the zero return in the first place; interpolation smooths it slightly differently but still manufactures returns that were never observed. The real fix estimates the asset's true return process over a longer or less stale-sensitive window, or applies an explicit non-synchronous-trading correction.`,
    followUp: `Does this bias get better or worse at a weekly or monthly sampling frequency instead of daily? (Better -- over a longer window, a genuinely active week usually includes at least one real print, so a coarser-frequency covariance matrix is less contaminated by stale-price zeros than a daily one, which is one reason some shops deliberately estimate covariance at a lower frequency than they trade.)`,
  },
  {
    id: "qr-portfolio-20261206-execution-schedule-vs-target-weights",
    module: "portfolio",
    title: "Target weights are a destination, not a trade ticket: instantaneous execution ignores the impact-vs-timing-risk tradeoff",
    difficulty: "hard",
    question: `Your mean-variance optimizer outputs a new set of target weights every morning. The simplest implementation sends orders to trade the full delta to target immediately at the open. For a large relative-value book trading less-liquid names, is instantaneous execution to the optimizer's target actually optimal, or does the optimizer's output need a second layer of decision-making before it becomes a trade?`,
    thinking: `Separate "what to hold" from "how to get there." The optimizer answers the first question -- the expected-return, risk, and cost tradeoff over a holding period -- but it typically charges only a simple, one-shot transaction-cost penalty to produce that target, not a genuine multi-day execution trajectory. "How to get there" is a separate optimization with its own time dimension: market impact cost grows, often convexly, with how FAST you trade, while timing risk -- the cost of sitting away from target while the market moves against you -- grows the LONGER you wait to finish. An Almgren-Chriss-style framework formalizes exactly this tradeoff and produces an actual optimal trading horizon that's neither instant (all impact, no patience) nor indefinitely slow (all timing risk, no urgency). Treating the optimizer's weights as an instruction to trade instantly implicitly assumes execution is frictionless, a much stronger assumption than the optimizer's own simplified cost term already makes -- especially costly for an illiquid name where spreading the trade over several days meaningfully cuts impact at the price of a few days of tracking error against the target.`,
    answer: `Instantaneous execution is rarely optimal for a large or illiquid rebalance -- the optimizer's target weight answers "what should I hold," a separate question from "how fast should I trade there," and that second question has its own tradeoff: market impact cost grows, often convexly, with how fast you trade, while timing risk -- sitting away from target while prices move -- grows with how long you wait. An Almgren-Chriss-style optimal execution schedule explicitly balances those two costs to find a trading horizon that's neither instant nor indefinitely slow. Treating the optimizer's output as a trade-it-all-now instruction effectively assumes frictionless execution, a much stronger assumption than the optimizer's own simplified transaction-cost term already makes.`,
    python: `import numpy as np

# toy Almgren-Chriss-style tradeoff: total expected cost as a function
# of execution horizon T (in days) to trade a fixed notional to target
notional = 10_000_000
daily_vol = 0.02          # 2% daily price vol -- drives timing risk
impact_coef = 0.15        # impact cost coefficient per unit of trading rate

T = np.arange(1, 11)       # candidate execution horizons, in days
trade_rate = notional / T  # faster horizon -> higher daily trading rate

# impact cost falls as you spread the trade out (lower rate per day)
impact_cost = impact_coef * (trade_rate / notional) ** 2 * notional * T
# timing risk grows the longer the position sits away from target,
# since there's more time for the price to drift before you're done
timing_risk = daily_vol * np.sqrt(T) * notional * 0.01

total_cost = impact_cost + timing_risk
best_T = T[np.argmin(total_cost)]
print("impact cost by horizon:", np.round(impact_cost, 0))
print("timing risk by horizon:", np.round(timing_risk, 0))
print("optimal horizon (days):", best_T)
# neither T=1 (all impact, no patience) nor T=10 (all timing risk,
# no urgency) minimizes total cost -- the optimum sits in between`,
    trap: `Assuming a more sophisticated mean-variance optimizer with a built-in transaction-cost term has already solved this. Most portfolio-level cost terms are a flat or participation-rate-based penalty applied once to decide the target weight itself -- they don't model a multi-day execution trajectory, which is a genuinely separate optimization with its own time dimension, usually solved by the execution desk or a dedicated scheduling algorithm, not inside the portfolio optimizer's own objective.`,
    followUp: `If the signal driving the target weight decays quickly (a fast mean-reversion alpha, say with a 2-day half-life), does that change how much execution delay you can tolerate relative to a slow 6-month value signal reaching the same target weight? (Yes, and it cuts against patience -- a fast-decaying signal's edge erodes while you're still executing, so the timing-risk side of the tradeoff effectively gets a second, signal-decay-driven cost on top of ordinary price-timing risk, pushing the optimal execution horizon shorter even though the position itself might be no more illiquid than before.)`,
  },
  {
    id: "qr-portfolio-20261208-stop-loss-breaks-optimizer-weights",
    module: "portfolio",
    title: "A single name's stop-loss firing between rebalances leaves the book's weights no longer matching what the optimizer intended",
    difficulty: "warmup",
    question: `Your optimizer sets target weights at the weekly rebalance. Mid-week, one position hits its stop-loss and gets flattened to zero immediately, outside the normal rebalance process. A junior teammate proposes just redistributing that name's freed-up capital proportionally across the remaining positions right away. What's the problem with that?`,
    thinking: `The optimizer's weights weren't arbitrary -- they came from a joint optimization over expected returns, a covariance matrix, and constraints like sector or beta neutrality, all solved together as one problem. Redistributing one name's capital proportionally across the rest preserves each remaining name's RELATIVE weight to each other, but it silently changes the book's aggregate risk exposures (total beta, sector tilts, factor loadings) in a way nobody re-checked, because proportional redistribution isn't the same optimization problem run again -- it's a simple scaling rule standing in for one. How much it matters also depends on the stopped-out name's size: flattening a 0.5% position barely moves anything, flattening an 8% position materially shifts the book's risk profile. The more correct response is either to hold the freed cash until the next scheduled rebalance, or to re-run the optimizer immediately with that name constrained to zero -- not to approximate a re-optimization with a shortcut that was never checked against the original constraints.`,
    answer: `The optimizer's weights came from solving one joint problem over expected returns, covariance, and constraints like sector/beta neutrality together -- proportionally redistributing one name's freed capital preserves relative weights among the rest, but silently shifts the book's aggregate risk exposures (total beta, sector tilts) without re-checking any of those constraints. Either hold the freed cash until the next scheduled rebalance, or re-run the optimizer immediately with that name constrained to zero -- don't approximate a re-optimization with a scaling rule that was never checked against the original constraints.`,
    python: `import numpy as np

weights = np.array([0.15, 0.20, 0.10, 0.30, 0.25])  # includes the stopped-out name
sector = np.array([0, 0, 1, 1, 2])                   # sector id per name
stopped_out_idx = 3                                   # the 30% position just got flattened

# the naive fix: redistribute proportionally among the survivors
survivors = np.delete(weights, stopped_out_idx)
naive_new_weights = survivors / survivors.sum()

# check what it actually did to sector exposure -- nobody asked the optimizer
orig_sector_exposure = {s: weights[sector == s].sum() for s in set(sector)}
surv_sector = np.delete(sector, stopped_out_idx)
new_sector_exposure = {s: naive_new_weights[surv_sector == s].sum() for s in set(surv_sector)}
print("before:", orig_sector_exposure)
print("after (naive):", new_sector_exposure)  # sector 1's weight share jumped, unchecked`,
    trap: `Assuming "proportional" means "neutral" or "safe." Proportional redistribution is neutral only with respect to the RELATIVE weights among survivors -- it says nothing about whether the book's absolute sector, beta, or factor exposures are still inside the limits the optimizer was originally asked to respect.`,
  },
  {
    id: "qr-portfolio-20261209-sqrt-time-scaling-autocorrelated-covariance",
    module: "portfolio",
    title: "Scaling a daily covariance matrix to a weekly rebalance horizon by multiplying by 5 only works if returns are serially uncorrelated",
    difficulty: "core",
    question: `Your alpha and risk model are both estimated from daily returns, but you rebalance weekly, so you scale the daily covariance matrix by 5 (trading days per week) to get a "weekly" covariance matrix for the optimizer, mirroring the familiar sqrt(T) rule for volatility. Is multiplying the daily covariance matrix by 5 actually the right way to get a weekly covariance matrix?`,
    thinking: `The sqrt(T) scaling for volatility, and the matching xT scaling for variance and covariance, is derived under the assumption that returns are i.i.d. -- uncorrelated from one day to the next -- so the variance of a sum of T daily returns is exactly T times the daily variance. Plenty of real return series, especially after momentum, mean-reversion, or illiquidity effects, carry nonzero day-to-day autocorrelation, and the variance of a sum of CORRELATED variables isn't just the sum of their individual variances -- it also depends on every cross-day covariance term, which a bare x5 multiply discards entirely. Positive autocorrelation makes the true weekly variance LARGER than 5x the daily number (trends compound); negative autocorrelation (mean reversion) makes it smaller. The same logic hits the off-diagonal covariance entries too, so a naively x5-scaled matrix can misstate both single-name risk and pairwise correlation at the horizon the optimizer actually needs, in either direction depending on each name's own autocorrelation.`,
    answer: `Only under the implicit assumption that daily returns are serially uncorrelated -- then variance really does scale linearly with time. The moment a return series has nonzero day-to-day autocorrelation (momentum makes it positive, mean-reversion/illiquidity makes it negative), the true weekly variance is 5x the daily variance PLUS cross-day covariance terms the naive x5 scaling drops entirely, over- or understating weekly risk depending on each name's own autocorrelation structure. Either estimate the covariance matrix directly from weekly, non-overlapping returns matched to the real rebalance horizon, or apply an explicit autocorrelation correction instead of a bare multiply.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 2000

# a return series with POSITIVE day-to-day autocorrelation (momentum-like)
eps = rng.normal(scale=0.01, size=n)
daily_ret = np.zeros(n)
for t in range(1, n):
    daily_ret[t] = 0.3 * daily_ret[t - 1] + eps[t]  # AR(1), positive persistence

daily_var = daily_ret.var()
naive_weekly_var = daily_var * 5  # the naive x5 scaling

# true weekly variance: sum consecutive 5-day blocks directly, then take variance
weekly_sums = daily_ret[: (n // 5) * 5].reshape(-1, 5).sum(axis=1)
true_weekly_var = weekly_sums.var()

print("naive x5-scaled weekly variance:", round(naive_weekly_var, 6))
print("true weekly variance (direct): ", round(true_weekly_var, 6))
# true variance runs noticeably higher -- positive autocorrelation means
# the x5 scaling understates real weekly risk`,
    trap: `Assuming the scaling error "averages out" across the portfolio because some names have positive and some negative autocorrelation. It doesn't cancel inside the covariance MATRIX the way it might in a back-of-envelope total-portfolio-variance check -- every entry, including off-diagonal correlations, is mis-scaled independently, which can distort the optimizer's relative risk tradeoffs between specific pairs of names even if the aggregate error happens to look small.`,
  },
  {
    id: "qr-portfolio-20261210-price-drift-forces-rebalance-without-new-signal",
    module: "portfolio",
    title: "Portfolio weights drift away from target purely from price moves -- rebalancing can be necessary even when your buy list and signal haven't changed at all",
    difficulty: "warmup",
    question: `Your target weights are set at a monthly rebalance and you make no new trades in between. A teammate asks why you'd ever need to trade again before next month's rebalance if the signal hasn't changed. What's the answer?`,
    thinking: `A portfolio's weight in any name is position value divided by total portfolio value, and both of those numbers move every single day purely from price changes, independent of whether your signal or buy list has changed at all. A name that outperforms the rest of the book mechanically grows its OWN weight, since its value went up relative to the total, even though nobody bought more of it, and a name that underperforms mechanically shrinks its weight -- pure arithmetic drift, with zero new information involved. Left unchecked between rebalances, this drift alone changes the book's realized risk exposures, concentrating it in whatever outperformed and reducing diversification, away from what the original optimization intended, which is exactly why some strategies rebalance on a drift-threshold trigger, such as any name off by more than 20% of its target weight, rather than purely on a fixed calendar schedule.`,
    answer: `Weight is position value over total portfolio value, and both numbers move every day from price changes alone -- a name that outperforms the rest of the book mechanically grows its own weight even with zero new trades, and an underperformer mechanically shrinks. Left alone between calendar rebalances, this drift changes the book's realized risk exposures away from what the optimizer intended, which is why some strategies add a drift-threshold trigger, rebalancing any name off by more than some percent of target, on top of or instead of a purely fixed calendar schedule.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
names = ["A", "B", "C"]
target_weights = pd.Series([0.4, 0.35, 0.25], index=names)

shares_value_day0 = target_weights * 1_000_000  # dollar value per name, day 0

# simulate 60 trading days of price returns -- no new trades happen at all
daily_rets = pd.DataFrame(
    rng.normal(0.0005, 0.015, size=(60, 3)), columns=names
)
value_path = (1 + daily_rets).cumprod() * shares_value_day0
current_weights = value_path.div(value_path.sum(axis=1), axis=0)

print("target weights:        ", target_weights.round(3).to_dict())
print("weights after 60 days: ", current_weights.iloc[-1].round(3).to_dict())
# no trade was ever made, yet the weights no longer match target at all`,
    trap: `Assuming "no new signal" means "no need to trade." Trading purely to correct price-drift-caused weight deviation is a real, distinct reason to trade that has nothing to do with the signal changing at all.`,
  },
  {
    id: "qr-portfolio-20261211-per-name-kelly-sizing-ignores-capital-budget",
    module: "portfolio",
    title: "Sizing each name independently by expected_return / variance tells you the ideal bet size for that name in isolation -- it says nothing about whether you actually have enough capital to run every name at its own ideal size at once",
    difficulty: "core",
    question: `For a single bet, optimal position size scales with expected_return / variance (the single-asset Kelly-style sizing formula). A junior researcher applies this formula name-by-name across a 50-stock book and sums the resulting dollar sizes, then is surprised the total comes out to 4x the fund's actual capital. What did the formula leave out, and how should sizing across many names actually work?`,
    thinking: `The expected_return / variance formula answers a specific, narrower question: "if I could only size THIS ONE bet and nothing else mattered, how big should it be relative to my capital?" It says nothing about the fact that capital is a shared, finite resource across every name in the book, and it says nothing about how the names move together -- it implicitly treats each bet as if it were the only one you're making, when in reality you're choosing 50 sizes simultaneously under one combined capital and risk constraint. Summing 50 independently-ideal sizes double-, triple-, or quadruple-counts the same pool of capital as if you had 50 separate funds, when you actually have one. The correct framework scales every name's size jointly, normalizing the full vector of ideal sizes down to fit within the fund's actual capital and risk budget, using the full covariance matrix across names, not the simple per-name formula applied in isolation 50 separate times.`,
    answer: `The per-name formula answers "how big should this ONE bet be if it were the only thing I was sizing" -- it assumes unlimited capital available to that single bet and ignores that every other name is drawing on the same shared pool. Summing 50 independently-ideal sizes treats the fund's capital as if it existed 50 separate times. Size across the whole book jointly: scale the full vector of per-name ideal sizes down to fit the fund's actual capital and risk budget, using the covariance matrix across names, not 50 separate single-asset calculations.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 50
expected_returns = rng.uniform(0.02, 0.08, n)  # annualized
variances = rng.uniform(0.04, 0.09, n)  # each name's own return variance

# WRONG: each name's "ideal" size computed in isolation, then summed
per_name_ideal = expected_returns / variances
total_ideal_fraction_of_capital = per_name_ideal.sum()
print("sum of independently-ideal sizes (fraction of capital):",
      round(total_ideal_fraction_of_capital, 2))  # wildly over 1.0

# RIGHT (simplified): scale the whole vector down to fit a capital budget --
# a real book would also account for cross-name covariance here, this just
# shows the minimal fix of normalizing to the actual constraint
capital_budget = 1.0  # 100% of fund capital, fully invested
scaled_sizes = per_name_ideal / total_ideal_fraction_of_capital * capital_budget
print("sum after scaling to fit the capital budget:",
      round(scaled_sizes.sum(), 2))`,
    trap: `"Fixing" the oversizing by uniformly scaling down the per-name formula's outputs and calling it done. That's the minimal correction for capital, but it still ignores covariance between names -- two correlated bets scaled down equally can still combine into much more risk than the formula's isolated, no-covariance assumption accounted for.`,
  },
  {
    id: "qr-portfolio-20261212-risk-parity-vs-inverse-vol-correlation",
    module: "portfolio",
    title: "Inverse-volatility weighting equalizes each asset's standalone risk, not its contribution to portfolio risk -- true risk parity needs the correlation matrix",
    difficulty: "warmup",
    question: `You build a "risk parity" book by weighting each asset inversely to its own volatility (w_i proportional to 1/sigma_i), reasoning this gives every asset equal risk. Two of your three assets have equal volatility and are highly correlated with each other; the third has the same volatility but is nearly uncorrelated with the other two. Does inverse-vol weighting actually give all three assets an equal contribution to total portfolio risk?`,
    thinking: `Inverse-vol weighting only equalizes each asset's STANDALONE variance scaled by its own weight -- it's computed entirely from the diagonal of the covariance matrix and is blind to how an asset's risk interacts with everything else in the book. An asset's true marginal contribution to PORTFOLIO risk is its weight times its covariance with the whole portfolio, not just its weight times its own variance -- so an asset that's highly correlated with another large position is contributing MORE to total risk than its standalone volatility alone implies, because the rest of the book isn't diversifying its risk away the way it would for an uncorrelated asset. In this setup, the two correlated same-vol assets will each end up contributing more to total portfolio risk than the third, less-correlated asset, even though the 1/sigma rule gave all three identical-looking weights by that one measure. Genuine equal-risk-contribution (ERC) weighting has to be solved so that each asset's weight times its marginal contribution to variance comes out equal across assets, which is a function of the FULL covariance matrix, not just its diagonal.`,
    answer: `No. Inverse-vol weighting only equalizes standalone volatility scaled by weight and ignores correlation entirely. An asset's true contribution to portfolio risk is its weight times its covariance with the whole portfolio, so the two correlated assets each end up contributing more to total risk than the less-correlated third asset, because the uncorrelated asset's risk gets diversified away while the correlated pair's doesn't. Genuine equal-risk-contribution (ERC) weighting has to be solved from the full covariance matrix, not approximated from each asset's own variance alone.`,
    python: `import numpy as np

sigma = np.array([0.20, 0.20, 0.20])  # identical standalone vols
corr = np.array([
    [1.0, 0.8, 0.1],
    [0.8, 1.0, 0.1],
    [0.1, 0.1, 1.0],
])
cov = np.outer(sigma, sigma) * corr

# inverse-vol weights -- blind to correlation, identical here since vols are equal
w_inv_vol = (1 / sigma) / (1 / sigma).sum()

portfolio_var = w_inv_vol @ cov @ w_inv_vol
marginal_contrib = cov @ w_inv_vol          # d(portfolio variance) / d(w_i)
risk_contrib = w_inv_vol * marginal_contrib / portfolio_var  # share of total risk

print("inverse-vol weights:   ", np.round(w_inv_vol, 3))
print("share of total risk:   ", np.round(risk_contrib, 3))
# the two correlated assets (0, 1) carry a visibly larger risk share
# than the uncorrelated asset (2), despite identical weights and vols`,
    trap: `Assuming 1/vol weighting IS risk parity, since the name is often used loosely that way in practice -- the two coincide only in the special case where every pairwise correlation across the book is identical.`,
    followUp: `When do inverse-vol weights happen to equal true ERC weights? (Only when every pairwise correlation is the same across every asset pair -- a single-factor equicorrelation structure -- which collapses the covariance matrix's off-diagonal information into something that no longer distinguishes any asset from any other.)`,
  },
  {
    id: "qr-portfolio-20261213-gics-neutral-not-risk-factor-neutral",
    module: "portfolio",
    title: "A book that's dollar-neutral in every GICS sector can still carry significant exposure to a statistical risk factor, because sector labels and risk-model factors aren't the same partition of the world",
    difficulty: "hard",
    question: `Your long-short book is constrained to be dollar-neutral within every one of the 11 GICS sectors -- long and short dollars match exactly, sector by sector. Someone runs it through a commercial multi-factor risk model and comes back saying the book has a large, statistically significant loading on a 'momentum' risk factor you never intended to take. How is that possible if every sector nets to zero?`,
    thinking: `GICS sectors are a classification scheme based on what a company sells -- it's a partition of names by business activity, built for description, not for risk decomposition. A statistical or fundamental risk model's factors (value, momentum, size, quality, and so on) are a completely different partition of the SAME variance -- built by asking which combinations of names actually move together in returns, independent of what industry they're officially classified in. Being net-zero dollars within each GICS bucket says nothing about being net-zero on any risk-model factor, because stocks within one GICS sector can have very different momentum scores, and stocks across different sectors can share a common momentum tilt that a sector-only constraint can't see or control for at all -- the two groupings simply aren't aligned, so neutralizing one tells you almost nothing about the other. If your long book happens to be full of recent winners and your short book full of recent losers within each sector (a very natural thing for a momentum-correlated alpha signal to produce), you get a large net momentum loading even while every single sector nets to exactly zero dollars.`,
    answer: `GICS sector and a risk model's style factors are two different, non-aligned partitions of the same return variance -- one classifies by business activity, the other by which names actually co-move. Being dollar-neutral within every sector constrains only the sector partition; it puts no constraint at all on momentum, value, or any other style factor, since names within a sector can have very different factor scores and the long/short tilt can still line up with one of those factors even while every sector nets to zero. The fix is to add the risk model's own factor exposures as explicit constraints in the optimizer, not to assume sector-neutrality implies factor-neutrality.`,
    python: `import pandas as pd
import numpy as np

book = pd.DataFrame({
    "name": ["A", "B", "C", "D"],
    "sector": ["Tech", "Tech", "Energy", "Energy"],
    "weight": [0.10, -0.10, 0.10, -0.10],      # dollar-neutral within EVERY sector, by construction
    "momentum_score": [1.8, -1.6, 1.5, -1.7],   # but longs are high-momentum, shorts are low-momentum
})

sector_net = book.groupby("sector")["weight"].sum()
print(sector_net)
# Tech 0.0, Energy 0.0 -- perfectly sector dollar-neutral

momentum_exposure = (book["weight"] * book["momentum_score"]).sum()
print(f"net momentum factor exposure: {momentum_exposure:.3f}")
# large and nonzero -- sector neutrality said nothing about this at all,
# because momentum_score varies within each sector and the long/short
# split happens to line up with it`,
    trap: `Treating "neutral within every sector bucket I constrained" as equivalent to "neutral to every source of systematic risk" -- any factor the optimizer wasn't explicitly told to control for can still ride along undetected inside a book that looks perfectly clean on the dimension that WAS constrained.`,
    followUp: `Would adding more granular sector buckets (sub-industry instead of sector) fix this? (No -- finer industry buckets still classify by business activity, not by return co-movement, so the same gap persists; closing it requires constraining the risk model's own style-factor exposures directly, which is a different set of columns entirely from any industry classification.)`,
  },
  {
    id: "qr-portfolio-20261214-stale-price-mismark-gross-exposure",
    module: "portfolio",
    title: "Computing this morning's gross exposure from positions still marked at yesterday's close for illiquid names that haven't traded yet overstates or understates leverage before a single order is placed",
    difficulty: "warmup",
    question: `Every morning before the market opens, your risk system computes the book's gross exposure as sum(abs(position_shares * last_price)) to check it against the fund's leverage cap. Most names refresh their last_price at the prior close, which is fine. But a few illiquid names in the book didn't trade at all yesterday, so their last_price field still reflects whatever they last traded at, which could be two or three days stale. Can this make your computed gross exposure wrong even though every individual position and price value is, individually, a real number that actually occurred?`,
    thinking: `The bug isn't any single number being wrong in isolation -- each stale price genuinely was that name's last real trade -- it's that your mark and your position size are now measured as of two different effective dates while every OTHER position in the book is measured as of today's close. If an illiquid name moved meaningfully in the days since its last trade (even with no reported trade to show it), the stale mark either overstates or understates that one position's true current market value, and gross exposure is just a sum over all positions, so the error flows straight through into the book-level number used to check the leverage cap. This matters more than it sounds like it should, because the names most likely to go stale -- small, illiquid, maybe under some stress -- are often exactly the names whose true price has moved the most since they last printed, so the staleness and the size of the mismark aren't independent; they're correlated in the worst direction.`,
    answer: `Yes -- a stale mark on even one illiquid position means that position's contribution to gross exposure reflects an older effective date than every other position's, and since gross exposure is a sum, the whole book-level number inherits that mismatch. The fix is to flag positions whose last_price is older than some threshold (say, more than one trading day) and either substitute a more current proxy (a correlated liquid peer, a factor-model estimate) or explicitly haircut/flag them in the leverage check, rather than trusting last_price uniformly across every name regardless of how stale it is.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "ILLIQ1", "ILLIQ2"],
    "shares": [500, 300, 2000, 1500],
    "last_price": [190.0, 410.0, 8.50, 22.00],
    "last_trade_date": pd.to_datetime(
        ["2024-03-04", "2024-03-04", "2024-02-29", "2024-03-01"]
    ),
})
as_of = pd.Timestamp("2024-03-04")

positions["days_stale"] = (as_of - positions["last_trade_date"]).dt.days
positions["notional"] = (positions["shares"] * positions["last_price"]).abs()

gross_exposure_naive = positions["notional"].sum()

# flag anything more than one trading day stale before trusting it
# in a leverage check
stale_mask = positions["days_stale"] > 1
print(positions.loc[stale_mask, ["ticker", "days_stale", "notional"]])
print("naive gross exposure:", gross_exposure_naive)
print("stale notional flagged for review:",
      positions.loc[stale_mask, "notional"].sum())`,
    trap: `Assuming the leverage check is safe because every price in the feed is a genuine historical trade with no data-quality issue -- staleness is a timing mismatch between positions, not a bad data value, so a validation that only checks "is this price real" misses it entirely.`,
    followUp: `Would marking every position at a liquid market-wide proxy price instead of its own last trade fix this? (No -- that substitutes a different, arguably worse error, since it ignores the name's own idiosyncratic move entirely; the better fix is flagging staleness explicitly and using a name-specific proxy or haircut only for the names that actually need it, not replacing every mark wholesale.)`,
  },
  {
    id: "qr-portfolio-20261215-vol-target-lever-stale-regime-lookback",
    module: "portfolio",
    title: "Levering a market-neutral book to a target volatility using a lookback window that spans a vol-regime shift sets the wrong leverage right when it matters most",
    difficulty: "core",
    question: `Your book targets 10% annualized volatility by scaling gross exposure to target_vol / realized_vol, where realized_vol is a 60-day trailing estimate. Market volatility triples over the course of a single week due to a macro shock. What happens to your book's actual risk in the days right after the shock, and why doesn't the vol-targeting mechanism catch it immediately?`,
    thinking: `A 60-day trailing realized-vol estimate is, by construction, a weighted average of the old low-vol regime and the few new high-vol days -- the new days are a small fraction of the window, so the estimate barely moves even though the true going-forward volatility has already tripled. Since leverage is set as target_vol / estimated_vol, an estimate still mostly reflecting the old regime keeps leverage too HIGH right after the shock, which is exactly the moment realized vol is actually highest -- so the book runs more risk than intended precisely when risk is most elevated, the opposite of what a vol target is supposed to achieve. This is a structural lag in any trailing-window estimator: it responds to a regime change in proportion to how much of the window the new regime has taken over, not to how large or sudden the change was. The fix is a shorter lookback, an exponentially-weighted estimate that overweights recent observations, or an explicit jump detector that overrides the trailing estimate when today's realized move is itself an outlier.`,
    answer: `A 60-day trailing vol estimate barely reacts to a one-week regime shift, since the new high-vol days are a small share of the window -- so leverage stays near its old, too-high level right after the shock, meaning the book runs MORE risk than its target exactly when true volatility is highest. Fix with a shorter or exponentially-weighted lookback, or an explicit outlier/jump check that overrides the trailing estimate on an unusually large realized move.`,
    python: `import numpy as np

n_days = 60
rng = np.random.default_rng(0)

# 55 calm days, then a 5-day vol shock (3x the daily std)
calm = rng.normal(0, 0.01, n_days - 5)
shock = rng.normal(0, 0.03, 5)
daily_ret = np.concatenate([calm, shock])

target_vol_annual = 0.10
trading_days = 252

realized_vol_full_window = daily_ret.std() * np.sqrt(trading_days)  # blends calm + shock
realized_vol_last_5 = daily_ret[-5:].std() * np.sqrt(trading_days)   # the true current regime

leverage_trailing = target_vol_annual / realized_vol_full_window     # what the book actually uses
leverage_if_responsive = target_vol_annual / realized_vol_last_5     # what it SHOULD use now

print(round(realized_vol_full_window, 3), round(realized_vol_last_5, 3))
print(round(leverage_trailing, 2), round(leverage_if_responsive, 2))
# trailing leverage is much higher than the responsive leverage would be --
# the book is over-levered right as true vol has already tripled`,
    trap: `Treating a vol-targeting mechanism as automatically risk-safe because it has a target written into its formula -- the formula's INPUT, the realized-vol estimate, has its own lag, and that lag is largest exactly during the kind of sudden regime shift the mechanism is supposed to protect against.`,
  },
  {
    id: "qr-portfolio-20261216-mvo-error-maximizer-estimation-risk",
    module: "portfolio",
    title: "Mean-variance optimization systematically overweights the asset with the most UNDERESTIMATED risk, because the optimizer can't tell real low risk from an estimation error that happens to look low",
    difficulty: "core",
    question: `You run a textbook mean-variance optimizer on 50 names using a covariance matrix estimated from 2 years of daily returns. The optimizer piles a huge weight into one obscure, thinly-traded name with a tiny estimated variance. Is that name actually your best risk-adjusted bet, or is something else going on?`,
    thinking: `A mean-variance optimizer takes your inputs -- expected returns and a covariance matrix -- completely at face value, with no concept that those inputs are themselves noisy ESTIMATES, not ground truth. Michaud called this the "error maximization" problem: the optimizer doesn't preferentially find the assets with the best true risk-adjusted return, it preferentially finds the assets whose estimation error happened to make them look best -- including a thinly-traded name whose short, sparse history just happened to produce an understated variance by chance. The optimizer is mathematically doing exactly what you asked it to, maximizing Sharpe given the stated inputs; the bug is trusting a point estimate of covariance as if it had no sampling uncertainty. Fixes include shrinking the covariance matrix toward a structured target (Ledoit-Wolf), capping single-name weights, or resampling the optimization across many perturbed input estimates and averaging.`,
    answer: `A mean-variance optimizer treats your estimated covariance matrix as exact, so it gets pulled toward whichever name's estimation error happens to understate its true risk -- this is Michaud's error-maximization problem, not a genuine risk-adjusted edge. Fixes: shrink the covariance matrix toward a structured target (Ledoit-Wolf shrinkage), cap single-name weights, or resample the optimization across perturbed inputs and average the resulting weights.`,
    python: `import numpy as np

np.random.seed(0)
true_cov = np.eye(3) * 0.04  # three genuinely equal-risk assets
# a short, noisy sample can UNDERSTATE one asset's variance purely by chance
sample_returns = np.random.multivariate_normal(mean=[0, 0, 0], cov=true_cov, size=40)
sample_cov = np.cov(sample_returns, rowvar=False)

def ledoit_wolf_shrink(sample_cov: np.ndarray, shrink: float = 0.3) -> np.ndarray:
    # shrink toward a simple structured target (here, the scaled identity) --
    # pulls an accidentally-small estimated variance back toward the average
    target = np.eye(len(sample_cov)) * np.trace(sample_cov) / len(sample_cov)
    return (1 - shrink) * sample_cov + shrink * target

print(np.diag(sample_cov).round(4))                        # raw estimate -- one name looks artificially safe
print(np.diag(ledoit_wolf_shrink(sample_cov)).round(4))     # shrunk -- pulled back toward the others`,
    trap: `Interpreting an optimizer's concentrated weight in one obscure name as the model having found a genuine edge, rather than as a symptom of trusting a noisy covariance estimate too literally.`,
  },
  {
    id: "qr-portfolio-20261217-130-30-net-vs-gross-exposure",
    module: "portfolio",
    title: "A 130/30 long-short extension strategy is 100% net but 160% gross -- net and gross exposure answer different questions",
    difficulty: "warmup",
    question: `A "130/30" strategy holds 130% long and 30% short against a $100 book. An interviewer asks: what's this portfolio's leverage, and how much market exposure does it actually have?`,
    thinking: `Net exposure (longs minus shorts) tells you directional market exposure: 130% long minus 30% short is 100% net, so the book behaves like a fully-invested long-only portfolio with respect to market direction. Gross exposure (longs plus shorts) tells you how much capital is actually deployed and therefore how much leverage, trading cost, and single-name risk the book is carrying: 130% plus 30% is 160% gross, meaning $1.60 of positions for every $1.00 of capital. These two numbers aren't two ways of saying the same thing -- a market-neutral book can have 0% net and 200% gross, and a plain long-only book has matching net and gross. The whole point of a 130/30 structure is extracting more alpha from the short book (shorting your worst-ranked names, not just underweighting them to zero) while keeping the net market exposure at 100%, the same as a conventional long-only benchmark.`,
    answer: `Net exposure (130% - 30% = 100%) measures directional market exposure and is what you'd compare to a long-only benchmark; gross exposure (130% + 30% = 160%) measures total capital deployed and drives leverage, financing cost, and risk. A 130/30 book targets the same net market exposure as a long-only fund while using the extra gross to express more alpha through shorts, not to take on more net market risk.`,
    trap: `Calling 130/30 "30% leveraged" by only looking at net exposure -- the net number says the book still behaves like a 100%-invested long-only fund directionally, while the actual leverage and risk being run is better reflected by the 160% gross figure.`,
    followUp: `What happens to gross exposure if the short book's positions rally sharply? (Gross exposure drifts upward as the short leg's notional grows against unchanged capital, which is exactly the kind of drift a no-trade band or periodic rebalance is meant to catch before it breaches a stated gross cap.)`,
  },
  {
    id: "qr-portfolio-20261218-share-rounding-residual-cash-drag",
    module: "portfolio",
    title: "Rounding target weights to whole shares leaves a residual cash drag that's negligible for a large book and material for a small one",
    difficulty: "warmup",
    question: `Your optimizer outputs target weights that sum to exactly 1.0. When you convert those weights to whole-share counts (no fractional shares allowed) and multiply back out by price, the resulting dollar exposure doesn't sum to your intended notional. Why does this happen, and how much should you actually worry about it?`,
    thinking: `Rounding each name's target share count to the nearest whole number introduces a small, roughly independent error per name -- on the order of plus-or-minus half a share's dollar value, in either direction. Whether that adds up to something you care about depends entirely on position size relative to a single share's value: for a $10M book spread across 500 large-cap names at roughly $20,000 average position size, a half-share rounding error is a rounding error, genuinely negligible. For a $50,000 book spread across the same 500 names, the target position in many names is itself only a few shares, so rounding error is a large fraction of the position, not a footnote -- and some target positions round to zero shares entirely, making the intended weight simply unachievable. This is a capital-size problem, not a universal bug, and the right response either way is to track the leftover cash explicitly rather than silently absorb it.`,
    answer: `Rounding each target share count to a whole number leaves a per-name residual of roughly plus-or-minus half a share's value, which is negligible for a large book with large average position sizes but can be a meaningful fraction of a small book's capital, where target positions may be only a handful of shares or round to zero entirely. Track the resulting leftover cash explicitly -- sweep it into the most liquid positions or hold it -- rather than treating the mismatch as noise that nets out on its own.`,
    python: `import pandas as pd

prices = pd.Series({"AAA": 187.32, "BBB": 42.10, "CCC": 915.80})
target_weights = pd.Series({"AAA": 0.40, "BBB": 0.35, "CCC": 0.25})

capital = 50_000  # a small book -- watch the rounding bite here
target_dollars = target_weights * capital
target_shares = (target_dollars / prices).round()  # whole shares only

realized_dollars = target_shares * prices
leftover_cash = capital - realized_dollars.sum()

print(pd.DataFrame({
    "target_$": target_dollars.round(2),
    "shares": target_shares,
    "realized_$": realized_dollars.round(2),
}))
print("leftover cash:", round(leftover_cash, 2), "  (", round(100 * leftover_cash / capital, 2), "% of capital )")`,
    trap: `Assuming the rounding residual always nets out to roughly zero because the errors are symmetric across names -- true in expectation averaged over many rebalances and many names, but any single rebalance has a real, computable leftover cash number that should be tracked, not assumed away.`,
    followUp: `How does this get worse in a market that trades in round lots of 100 shares rather than single shares? (The same effect, scaled up by two orders of magnitude -- a position that rounds to the nearest lot of 100 can be off from its target dollar notional by up to half a lot's value, which for a mid-priced stock is a much bigger absolute and percentage error than single-share rounding.)`,
  },
  {
    id: "qr-portfolio-20261219-near-collinear-pair-optimizer-extreme-offset",
    module: "portfolio",
    title: "Two highly correlated names in a covariance matrix make a mean-variance optimizer load up extreme, offsetting long/short positions in that pair, driven by estimation noise rather than any real opportunity",
    difficulty: "hard",
    question: `A mean-variance optimizer, run on a 50-name universe, produces a portfolio that's mostly sensible except for two very similar large-cap bank stocks, which it wants to go enormously long one and enormously short the other -- positions many times larger than anything else in the book. The two stocks have a historical return correlation of 0.97. What is the optimizer actually doing, and why does it concentrate risk exactly where the inputs are least trustworthy?`,
    thinking: `Think about what near-perfect correlation means for the optimizer's math, not just intuitively. Two assets with correlation near 1 are close to redundant in true risk space -- a long position in one and an equal-sized short in the other should have risk close to zero, since most of each asset's variance is the SAME systematic component that cancels. The optimizer, chasing the best risk-adjusted return it can construct, finds that this near-zero-risk combination is an almost-free lever: if the sample data shows even a tiny expected-return edge of one name over the other, the optimizer can scale that pair trade up to an enormous size before the leftover, mostly-idiosyncratic risk becomes large enough to matter in the objective. The catch is that the tiny return-edge and the exact 0.97 correlation are both ESTIMATES from a finite sample, not true parameters -- a correlation of 0.97 estimated from two or three years of data has real sampling noise around it, and the optimizer has no way to distinguish "these two assets have a tiny genuine expected-return gap" from "sampling noise in my inputs happens to show a tiny gap this period." Because the apparent risk of the pair trade is small specifically due to how correlated the estimate says they are, any error in that correlation estimate gets massively amplified in position size -- the optimizer is systematically most aggressive exactly in the input directions it understands least precisely.`,
    answer: `Near-perfectly correlated assets are close to redundant in risk space, so a long-short pair between them looks almost free to the optimizer -- most of each name's variance is shared and cancels, leaving tiny apparent risk. Any small estimated return edge between the two then gets scaled up enormously before that small leftover risk matters in the objective. The problem is that both the tiny return edge and the 0.97 correlation are noisy sample estimates, not true parameters, and the optimizer can't tell a real edge from estimation noise -- it's most aggressive exactly where its inputs are estimated least precisely, concentrating risk in the pair whose correlation the sample is most likely to have gotten slightly wrong.`,
    python: `import numpy as np

rng = np.random.default_rng(0)

# two near-duplicate assets (true corr 0.97) plus a diversified rest-of-book
n_other = 48
corr_pair = 0.97
cov_pair = np.array([[1.0, corr_pair], [corr_pair, 1.0]])
mu_pair = np.array([0.001, 0.0009])  # a hair of expected-return edge, likely just noise

# naive mean-variance tilt within the pair, holding the rest of the book fixed:
# w proportional to inv(cov) @ mu -- watch what near-singularity does to scale
w_pair = np.linalg.solve(cov_pair, mu_pair)
print("pair weights (unconstrained):", w_pair.round(2))
# a tiny input edge translates into a position many times larger than
# the edge itself would justify against an ordinary, less-correlated pair

# contrast: same tiny edge, ordinary correlation
cov_ordinary = np.array([[1.0, 0.2], [0.2, 1.0]])
w_ordinary = np.linalg.solve(cov_ordinary, mu_pair)
print("pair weights at correlation 0.2:", w_ordinary.round(2))
# dramatically smaller -- the near-collinearity, not the return edge, drove the size`,
    trap: `Fixing this by hard-capping position size per name uniformly across the whole book. That caps the SYMPTOM for this one pair but doesn't address the underlying cause, and the same mechanism will quietly re-emerge the next time two different names happen to be highly correlated in-sample -- the robust fix is shrinking the covariance matrix itself (or capping exposure to near-collinear clusters specifically) so the optimizer's inputs are less overconfident in the first place.`,
    followUp: `How does adding a turnover penalty or a transaction-cost term to the objective change this specific failure mode, versus adding an explicit position-size constraint? (A cost penalty makes the optimizer pay something proportional to how large the trade is to REACH that position, which discourages chasing a razor-thin estimated edge with a huge trade regardless of apparent risk -- a more general fix than a hard cap, since it scales down any noise-driven position rather than only the ones that happen to breach a fixed limit.)`,
  },
  {
    id: "qr-portfolio-20261220-shrinkage-covariance-singular-when-assets-exceed-periods",
    module: "portfolio",
    title: "A sample covariance matrix estimated from fewer time periods than assets (N > T) is singular or near-singular -- mean-variance optimization doesn't cleanly error on this, it silently returns nonsensical, wildly exploded weights, which is more dangerous than a crash",
    difficulty: "hard",
    question: `You're building a minimum-variance portfolio across 60 names in a sector book, using 40 days of daily returns to estimate the covariance matrix -- that's all the history the strategy has. Solving for minimum-variance weights with np.linalg.solve runs without raising any error, but the resulting weights are enormous, some over 1e8 in magnitude. What's actually going wrong, and why doesn't it just throw an exception?`,
    thinking: `Count degrees of freedom before trusting a covariance estimate: with 60 assets, the sample covariance matrix has effectively at most T-1 = 39 independent directions of information from 40 time periods, but it's a 60x60 matrix that needs rank 60 to be invertible. It's mathematically guaranteed to be singular (rank at most min(N, T-1)) whenever assets outnumber observations, regardless of how clean the data is. This doesn't throw because floating-point arithmetic rarely produces an exactly singular matrix -- tiny rounding noise usually leaves it technically invertible but with a condition number in the quintillions, so a linear solver happily returns an answer dominated by numerical noise amplified through a huge inverse, rather than real variance/covariance structure. That's worse than an error, since it looks like a normal result. The fix is shrinkage -- blend the sample covariance toward a well-conditioned target with some shrinkage intensity, which guarantees full rank and keeps the solve numerically sane.`,
    answer: `With 60 assets and only 40 observations, the sample covariance matrix has rank at most 39 -- it's mathematically guaranteed to be singular or extremely close to it whenever asset count exceeds the number of time periods. Floating-point noise usually keeps it just barely invertible rather than exactly singular, so the solver doesn't raise an error -- it returns an answer dominated by amplified numerical noise through a near-infinite condition number, producing absurd weights that look like a result instead of failing loudly. The fix is shrinkage: blend the sample covariance toward a well-conditioned target like a scaled identity matrix, which guarantees full rank and keeps the optimization numerically sane.`,
    python: `import numpy as np

rng = np.random.default_rng(5)
n_assets, n_periods = 60, 40  # more assets than observations -- common early on
returns = rng.normal(0, 0.01, (n_periods, n_assets))
sample_cov = np.cov(returns, rowvar=False)

print("rank:", np.linalg.matrix_rank(sample_cov), "of", n_assets)        # 39 of 60
print("condition number:", np.linalg.cond(sample_cov))                   # ~4.3e18

# solve() doesn't raise -- it returns an answer dominated by amplified
# floating-point noise, not real covariance structure
w_raw = np.linalg.solve(sample_cov, np.ones(n_assets))
print("raw weight range:", w_raw.min(), w_raw.max())                     # ~-6e20 to 6e20

# shrinkage: blend toward a well-conditioned target (scaled identity)
target = np.eye(n_assets) * np.trace(sample_cov) / n_assets
shrinkage_intensity = 0.3
shrunk_cov = (1 - shrinkage_intensity) * sample_cov + shrinkage_intensity * target
w_shrunk = np.linalg.solve(shrunk_cov, np.ones(n_assets))
print("shrunk weight range:", w_shrunk.min(), w_shrunk.max())            # orders of magnitude saner`,
    trap: `Treating "it ran without an exception" as evidence the covariance matrix and resulting weights are trustworthy. A silent numerical near-failure is more dangerous than a crash precisely because nothing flags it -- always check the condition number (np.linalg.cond) of a covariance matrix before trusting weights solved from it, especially whenever N is anywhere close to T.`,
    followUp: `How do you pick the shrinkage intensity -- is 0.3 just a guess? (In production you don't hand-pick it; Ledoit-Wolf shrinkage derives the asymptotically optimal shrinkage intensity analytically from the data itself by minimizing expected estimation error against the true unknown covariance, and is implemented directly in sklearn.covariance.LedoitWolf rather than tuned by eye.)`,
  },
  {
    id: "qr-portfolio-20261221-correlation-regime-dynamic-gross-scaling",
    module: "portfolio",
    title: "Scaling a long-short book's gross exposure down when realized long-short correlation spikes, instead of relying on a static gross cap alone",
    difficulty: "hard",
    question: `Your long-short book runs a fixed 200% gross cap. In a risk-off regime, your longs and shorts start moving together (correlation that's normally near zero spikes toward 0.6), which means the book's REALIZED risk is much higher than the same gross exposure implied in calm markets, even though gross notional never changed. How do you build a control for this into the sizing logic, not just monitor it after the fact?`,
    thinking: `The key insight: gross exposure alone says nothing about realized risk once you account for correlation between the long and short sleeves -- portfolio variance is w' Sigma w, and Sigma's off-diagonal correlation term is exactly what a flat gross cap ignores. When long-short correlation rises, w' Sigma w rises for the SAME weights w, so a static gross cap under-constrains risk precisely when it matters most -- crisis correlation spikes. The fix is to make the gross cap itself a function of a rolling estimate of realized long-short correlation (or, more directly, the live covariance matrix's implied portfolio vol): scale gross notional down as that correlation estimate rises, targeting a roughly constant ex-ante portfolio vol rather than a constant gross number. It's the same logic as asset-level vol targeting, just applied to the correlation structure between the two sleeves instead of each asset's own volatility.`,
    answer: `A fixed gross cap controls notional, not risk -- portfolio variance is w' Sigma w, and a spike in long-short correlation raises that quadratic form for the exact same weights, so the same 200% gross can mean very different realized risk depending on the regime. Scale the gross cap inversely with a rolling estimate of realized long-short correlation, or more directly target a constant ex-ante portfolio vol from the live covariance matrix and let gross notional float to hit it, rather than holding gross fixed and only noticing the risk spike after it's already happened.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
n = 500

# simulate a regime shift: longs/shorts are near-uncorrelated for the first
# half, then co-move strongly in the back half (a stress regime)
long_ret = rng.normal(0, 0.01, n)
shock = rng.normal(0, 0.01, n)
corr_regime = np.where(np.arange(n) < n // 2, 0.0, 0.6)
short_ret = corr_regime * long_ret + np.sqrt(1 - corr_regime**2) * shock

returns = pd.DataFrame({"long": long_ret, "short": short_ret})

# rolling realized long-short correlation, the regime signal
roll_corr = returns["long"].rolling(60).corr(returns["short"])

TARGET_GROSS = 2.0  # 200% gross in the calm baseline
BASE_CORR = 0.0      # the correlation assumption the base cap was set for

# scale gross down as realized correlation rises above the baseline
# assumption; clip to avoid an unbounded scale when correlation swings low
scale = (1 - roll_corr.fillna(BASE_CORR)).clip(lower=0.3, upper=1.0)
dynamic_gross = TARGET_GROSS * scale

print(round(dynamic_gross.iloc[100], 2))  # near 2.0, calm regime
print(round(dynamic_gross.iloc[450], 2))  # scaled down, stressed regime`,
    trap: `Estimating the correlation regime shift with too short a lookback window reacts to noise and whipsaws gross exposure constantly; too long a window reacts to the regime change weeks after it would have mattered. There's a genuine bias-variance tradeoff in the lookback choice itself, not just a "pick a sensible number" decision.`,
    followUp: `What if longs and shorts are roughly balanced in dollar terms but the correlation spike looks asymmetric -- shorts seem to co-move with longs much more than longs co-move with shorts? Correlation is symmetric by construction, so that framing actually describes a BETA asymmetry (one sleeve's moves explaining more of the other's variance), which needs a regression-based check, not a correlation-based one.`,
  },
  {
    id: "qr-portfolio-20261222-entropy-pooling-view-blending-alternative-black-litterman",
    module: "portfolio",
    title: "Entropy pooling: blending subjective views into a return distribution without Black-Litterman's normal-and-linear assumptions",
    difficulty: "core",
    question: `Black-Litterman blends your views with a prior to get posterior expected returns, but it assumes both the prior and your views fit into a normal, linear framework. What if your view is something Black-Litterman can't naturally express, like "I think there's a 30% chance of a 10%+ drawdown in the next month," and how would you blend that into your portfolio construction instead?`,
    thinking: `Black-Litterman's whole machinery -- the prior covariance matrix, the view-uncertainty matrix, the closed-form posterior -- depends on views being expressed as linear combinations of asset returns with a normally-distributed uncertainty around them. A view about tail probability or an asymmetric scenario just doesn't fit that shape, no matter how you try to force it in. Entropy pooling takes a different approach: start with a prior set of return SCENARIOS, each initially given equal probability weight, then find new probability weights on those SAME scenarios that are closest, in relative-entropy terms, to the prior weights while still satisfying your views as constraints -- "the probability-weighted chance of a 10%+ drawdown equals 30%" becomes a straightforward linear constraint on scenario PROBABILITIES, not on returns themselves, so it can encode views no normal-linear framework can touch. The posterior is a reweighted empirical distribution, not a new mean and covariance.`,
    answer: `Entropy pooling starts from a prior set of return scenarios with equal weights, then finds new probability weights on those SAME scenarios that are as close as possible, by relative entropy, to the prior while satisfying your views as constraints on scenario probabilities. A tail-probability view like "30% chance of a 10%+ drawdown" becomes a straightforward linear constraint on the reweighted probabilities, something Black-Litterman's normal-linear machinery has no way to express. The output is a reweighted empirical distribution, not a new closed-form mean and covariance.`,
    python: `import numpy as np
from scipy.optimize import minimize

rng = np.random.default_rng(0)
scenarios = rng.standard_t(df=4, size=500) * 0.02  # simulated monthly returns
prior_weights = np.full(scenarios.shape, 1 / len(scenarios))  # equal-weight prior

# view: probability of a 10%+ drawdown should be 30%, not whatever the
# equal-weight prior happens to imply
is_tail_event = (scenarios <= -0.10).astype(float)

def kl_divergence(w):
    # relative entropy to the prior -- the thing entropy pooling minimizes
    return np.sum(w * np.log(w / prior_weights))

constraints = [
    {"type": "eq", "fun": lambda w: w.sum() - 1},                  # weights sum to 1
    {"type": "eq", "fun": lambda w: w @ is_tail_event - 0.30},     # the view itself
]
bounds = [(1e-10, 1) for _ in scenarios]

result = minimize(kl_divergence, prior_weights, constraints=constraints,
                   bounds=bounds, method="SLSQP")
posterior_weights = result.x

print("prior tail prob:", prior_weights @ is_tail_event)
print("posterior tail prob:", posterior_weights @ is_tail_event)  # ~0.30 by construction`,
    trap: `Trying to force a tail or asymmetric view into Black-Litterman's view-uncertainty matrix by picking some ad hoc linear proxy for it. That isn't blending the actual view -- it's blending a different, easier-to-express view that happens to correlate with what you meant, with no guarantee the posterior actually reflects your real belief.`,
    followUp: `What happens to the ENTIRE return distribution's other moments, not just the one you constrained, after entropy pooling reweights it? They shift too, in whatever way minimizes the KL divergence subject to your constraint -- entropy pooling doesn't touch only the piece you specified, it finds the single closest full distribution satisfying it, so always check what else moved before trusting the output.`,
  },
  {
    id: "qr-portfolio-20261223-dollar-cap-shrinking-share-cap-as-price-rises",
    module: "portfolio",
    title: "A flat dollar position cap silently becomes a shrinking SHARE cap as a winning position's price rises, forcing partial profit-taking the signal never asked for",
    difficulty: "core",
    question: `Your optimizer enforces a flat 10 million dollar cap per name. A position you bought at 50 dollars a share, already sitting right at the cap, has since run to 150 dollars a share -- tripling in price with zero change in your signal's conviction. What happens to this position mechanically at the next rebalance, and is that actually a problem?`,
    thinking: `Separate what the constraint fixes from what it lets float: a dollar cap fixes the dollar ceiling and lets share count be whatever satisfies it. As price triples, the maximum share count the cap allows drops to a third of what it was -- if you were already sitting at the cap before the price moved, you're now ABOVE it in dollar terms purely from price appreciation, and the next rebalance will trim shares to bring you back under the ceiling, regardless of whether your signal still loves this name exactly as much as it did at 50 dollars. That's a forced sell driven entirely by price action, not conviction, and it's easy to miss because it looks identical in the trade blotter to a normal signal-driven trim. Whether this is actually a problem depends on what the cap was FOR: if it's a genuine concentration or risk limit, trimming winners like this is exactly the intended behavior, not a bug; if it was only meant as a rough operational ceiling, it's silently capping your winners' upside for a reason that has nothing to do with risk.`,
    answer: `A flat dollar cap is really a cap on dollar EXPOSURE, which implies a shrinking allowable share count as price rises -- if the position was already near the cap, pure price appreciation alone forces a trim at the next rebalance with zero change in conviction. Whether that's correct depends on the cap's purpose: a genuine concentration or risk limit should trim winners exactly like this, but a cap meant only as an operational ceiling quietly cuts off upside for a reason unrelated to risk.`,
    python: `import pandas as pd

cap_dollars = 10_000_000

position = pd.DataFrame({
    "when": ["entry", "today"],
    "price": [50.0, 150.0],
    "shares": [200_000, 200_000],  # unchanged -- signal conviction never moved
})
position["notional"] = position["price"] * position["shares"]
print(position[["when", "notional"]])
#    when     notional
#   entry  10,000,000.0  -- exactly at the cap when bought
#   today  30,000,000.0  -- same shares, price tripled, now 3x over the cap

# the cap forces a trim to the MAX SHARE COUNT the dollar ceiling allows
# at today's price -- a share count that shrinks purely because price rose
max_shares_today = cap_dollars / position["price"].iloc[-1]
print(max_shares_today)
# 66,666.67 -- down from 200,000 shares, with no change in conviction

shares_to_sell = position["shares"].iloc[-1] - max_shares_today
print(shares_to_sell)
# 133,333.33 shares forced out purely by price appreciation`,
    trap: `Reading a forced trim like this in the trade blotter as "the optimizer took profit on a winner." It looks identical to a genuine signal-driven trim, but the trigger was entirely the price cap's mechanics, and conflating the two hides whether your risk limits are quietly overriding your alpha.`,
    followUp: `What's the usual fix if you want a concentration limit that scales naturally with price instead of mechanically fighting every winner? Express the cap as a percent of total book NAV (or of ADV) rather than a flat dollar figure -- it still caps concentration, but the ceiling itself moves with the book's own size and the name's own liquidity instead of silently tightening in share terms every time a position goes right.`,
  },
  {
    id: "qr-portfolio-20261224-stale-factor-neutralization",
    module: "portfolio",
    title: "A factor-neutral optimizer constrained against stale factor loadings silently neutralizes exposure that no longer exists",
    difficulty: "hard",
    question: `Your optimizer enforces a hard constraint -- net exposure to the Value factor must sit within a tight band -- using factor loadings computed from a risk model refreshed monthly. Three weeks after the last refresh, a name in your book reports earnings and its valuation multiple moves sharply. The optimizer still "successfully" enforces the Value-neutral constraint. Is the resulting book actually Value-neutral right now? What's the real risk here?`,
    thinking: `Separate the optimizer's job from the risk model's job. The optimizer is doing exactly what it's told -- it takes the factor loadings as GIVEN, fixed numbers, and finds weights that make the dot product of weights and loadings sit inside your band; it has no way to know those loadings are three weeks stale, because loadings aren't timestamped as "valid until" anything inside the optimization problem itself. The real risk is that the book's TRUE current Value exposure (computed off today's actual multiples) can have already drifted outside the intended band the moment the underlying stock's valuation changed, while the optimizer keeps reporting a satisfied constraint using yesterday's -- or last month's -- numbers. This is structurally the same category of mistake as any PIT staleness bug, just living on the risk-model side of the pipeline instead of the alpha/feature side: a hard constraint is only as fresh as the inputs it was computed against, and "the constraint says it's satisfied" and "the constraint is actually satisfied right now" are two different claims whenever the loadings refresh on a slower cadence than the names in the book actually move.`,
    answer: `No -- the optimizer only guarantees the constraint holds against the factor loadings it was GIVEN, and those loadings are three weeks stale for a name whose valuation just moved sharply. The optimizer has no mechanism to know its inputs are outdated; it reports a satisfied constraint using numbers that no longer describe the book's actual current exposure. The practical fix is either refreshing loadings for names with a recent material event before the next optimization run, or monitoring realized factor exposure off live prices as a separate check that doesn't trust the optimizer's own inputs.`,
    python: `import numpy as np

# toy single-factor example: 3 names, Value loadings from last month's
# risk model refresh, vs what each name's loading would be TODAY
weights = np.array([0.4, 0.3, 0.3])
loading_stale = np.array([0.8, -0.2, 0.1])     # what the optimizer sees
loading_today = np.array([0.1, -0.2, 0.1])      # name 0 re-rated after earnings

exposure_per_optimizer = weights @ loading_stale
exposure_right_now = weights @ loading_today

print("optimizer thinks exposure =", round(exposure_per_optimizer, 3))   # inside band
print("actual current exposure   =", round(exposure_right_now, 3))       # may be outside it

# a cheap monitoring check: flag names whose price has moved more than
# some threshold since the last risk-model refresh date, independent of
# whether the optimizer itself has any complaint
price_move_since_refresh = np.array([0.18, 0.02, -0.01])  # name 0 jumped 18%
stale_flag = np.abs(price_move_since_refresh) > 0.10
print("names needing a fresher loading before trusting the constraint:", stale_flag)`,
    trap: `Treating "the optimizer's constraint output says satisfied" as proof the book's risk is actually controlled. A constraint is only ever enforced against the data it was fed -- if that data is stale relative to a real, recent change in the underlying name, the optimizer's green checkmark is reporting on a book that no longer exists.`,
    followUp: `Would refreshing the risk model more frequently (say, daily instead of monthly) fully solve this? It shrinks the staleness window but doesn't eliminate the structural issue -- any fixed refresh cadence still has a gap between "something material happened" and "the model next updates," so a monitoring layer that reacts to EVENTS (earnings, M&A, a big price move) rather than only a calendar refresh schedule catches cases a faster-but-still-periodic refresh would still miss.`,
  },
  {
    id: "qr-portfolio-20261225-partial-rebalance-no-trade-band",
    module: "portfolio",
    title: "Partial rebalancing toward target weights, instead of fully closing the gap every period, trades tracking error against transaction costs",
    difficulty: "core",
    question: `Your target weights update every day from a fresh signal, but trading all the way to target every single day generates a lot of turnover and cost. Someone suggests only trading a fraction of the way toward target each day -- say, closing 50% of the gap. What is that actually buying you, and what's the failure mode if the fraction is too small?`,
    thinking: `Frame this as a cost-versus-tracking tradeoff, not a hack. Fully rebalancing to target every period means your realized weights always equal the signal's current target, but if the signal is noisy day to day, you're paying transaction costs to chase noise that partially reverses tomorrow anyway. Partial rebalancing -- trading, say, half the distance to target each period -- smooths your realized weights into something like an exponentially-weighted average of recent targets, which filters out some of that noise and cuts turnover, at the cost of lagging a genuine, persistent change in the signal. The fraction you choose is a dial: closer to 1 tracks the signal tightly but trades a lot; closer to 0 trades little but can drift so far from target that you're no longer really running the strategy the backtest validated. The failure mode at too small a fraction is a book whose realized positions barely resemble the signal that's supposedly driving it -- you've optimized away the cost but also quietly diluted most of the edge.`,
    answer: `Partial rebalancing trades tracking error for turnover: closing only a fraction of the gap each period smooths out noisy, short-lived signal moves (cutting unnecessary turnover and cost) but also lags behind genuine, persistent changes in the target. It behaves like applying an exponential smoother to the target weights before trading. Pick too small a fraction and the realized portfolio drifts so far from target that it no longer reflects the signal the backtest was built on -- you've cut costs but diluted the edge along with the noise.`,
    python: `import pandas as pd

target_weights = pd.Series([0.10, -0.05, 0.08, 0.02, -0.10])   # today's fresh signal targets
current_weights = pd.Series([0.06, -0.08, 0.05, 0.03, -0.04])  # yesterday's realized book

partial_rebalance_fraction = 0.5   # close half the gap each period

# trade only partway toward target -- a smoothed exponential-average
# response to the signal, not a full jump to today's target
gap = target_weights - current_weights
new_weights = current_weights + partial_rebalance_fraction * gap

turnover_full = gap.abs().sum()                                   # what full rebalancing would trade
turnover_partial = (partial_rebalance_fraction * gap).abs().sum()  # what this actually trades

tracking_gap = (target_weights - new_weights).abs().sum()  # distance still left to target`,
    trap: `Picking the rebalance fraction by minimizing backtested cost alone. A fraction that looks great on a cost-only objective can be so small that the realized portfolio's correlation to the actual signal collapses -- always check realized-vs-target tracking error alongside turnover, not cost in isolation.`,
    followUp: `How would you make the rebalance fraction itself adaptive -- trading more aggressively when the gap is large and persistent, and less when it's small and noisy?`,
  },
  {
    id: "qr-portfolio-20261226-rebalancing-premium-equal-weight",
    module: "portfolio",
    title: "Periodically rebalancing a portfolio back to equal weight earns a small mechanical return boost over buy-and-hold, even with zero skill in picking the names -- where does it come from?",
    difficulty: "warmup",
    question: `You hold two uncorrelated, equally-likely-to-rise-or-fall names, rebalance back to 50/50 at the end of every period, and compare to just buying both once and never touching them again. Over many periods the rebalanced version tends to come out ahead, even though you have no information advantage over either name. What's the mechanism, and is it free money?`,
    thinking: `Rebalancing to fixed weights means you systematically sell whichever name just went UP, trimming it back to its target weight, and buy whichever name just went DOWN, topping it back up -- buy low, sell high by construction, applied mechanically at every rebalance with zero prediction involved. Over time, for assets that are volatile and not perfectly correlated, this repeated forced mean-reversion captures a bit of each name's own round-trip volatility that a static buy-and-hold position simply lets wash past uncaptured. The size of this rebalancing premium, sometimes called volatility harvesting or the diversification return, grows with each asset's own variance and shrinks as correlation between the assets rises toward one -- with perfectly correlated assets there's no round-trip to capture, since they never diverge enough to trim. It is not free money in the sense of extra expected return on top of each asset's own: it's a convexity effect that trades some of each asset's path-level volatility for return, and it comes with real transaction costs on every rebalance that can swamp the benefit for cheap, highly correlated, or low-volatility pairs.`,
    answer: `Rebalancing to fixed weights mechanically sells whatever just went up and buys whatever just went down -- buy low, sell high applied automatically with no prediction. Repeated across periods, this captures a bit of each asset's own round-trip volatility that static buy-and-hold leaves uncaptured, a "rebalancing premium" that grows with each asset's volatility and shrinks toward zero as their correlation rises toward one. It isn't free alpha -- it's a convexity effect funded by that volatility, not a skill-based excess return, and real transaction costs on every rebalance can erase it for low-vol or highly-correlated pairs.`,
    python: `import numpy as np

np.random.seed(1)
n_periods = 500

# two uncorrelated assets, zero expected return, pure noise --
# no skill anywhere in this simulation
ret_a = np.random.normal(0, 0.02, n_periods)
ret_b = np.random.normal(0, 0.02, n_periods)

# buy-and-hold: start 50/50, let weights drift with returns, never trade
value_a, value_b = 0.5, 0.5
buy_and_hold = [1.0]
for a, b in zip(ret_a, ret_b):
    value_a *= (1 + a)
    value_b *= (1 + b)
    buy_and_hold.append(value_a + value_b)

# fixed-weight rebalanced: snap back to 50/50 of CURRENT total every period
rebalanced = [1.0]
total = 1.0
for a, b in zip(ret_a, ret_b):
    total *= (1 + 0.5 * a + 0.5 * b)   # half the portfolio earns each return
    rebalanced.append(total)

print("buy-and-hold final:", round(buy_and_hold[-1], 4))
print("rebalanced final:  ", round(rebalanced[-1], 4))
# rebalanced tends to finish slightly ahead -- the mechanical
# buy-low/sell-high effect, with zero skill anywhere in this setup`,
    trap: `Concluding this means you should rebalance as frequently as possible to maximize the premium. More frequent rebalancing captures more round-trip volatility in theory, but also pays transaction costs more often -- past some frequency the marginal premium captured is smaller than the marginal cost paid, and the optimal frequency is a real cost-vs-capture tradeoff, not "more is always better."`,
  },
];
