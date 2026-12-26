import type { QRQuestion } from "./index";

// ============================================================
// Module 2 -- Calendars & Alignment
// exchange calendars, reindexing to a master calendar, business
// day arithmetic, timezones, holiday gaps, multi-asset alignment,
// resample vs asfreq, forward-fill limits.
// 13 questions: 3 warmup, 7 core, 3 hard.
// ============================================================

export const calendarsQuestions: QRQuestion[] = [
  {
    id: "qr-calendars-20260922-period-vs-timestamp",
    module: "calendars",
    title: "Period vs Timestamp for fiscal quarters",
    difficulty: "warmup",
    question: `You are storing which fiscal quarter each earnings report covers -- "Q1 2026", "Q2 2026", and so on. A teammate suggests just storing it as a string, another suggests a Timestamp for the quarter's last day. What does pandas' Period dtype offer over either, and when does it matter?`,
    thinking: `Ask what operations you actually need to perform on "which quarter is this". A string like "Q1 2026" sorts correctly by luck of formatting but supports no arithmetic -- "one quarter after this one" requires string parsing you would have to write yourself, and it is easy to end up with "Q1 2026" and "2026Q1" coexisting as different strings that mean the same thing. A Timestamp for the quarter's last day supports arithmetic, but it is choosing an arbitrary point to represent a whole SPAN of time, and two different last-day conventions (calendar quarter end vs a company's fiscal quarter end) silently produce different Timestamps for what a business analyst would call "the same quarter". Period is built for exactly this: it represents a SPAN (with a declared frequency, quarterly here) rather than an instant, supports the same date-offset arithmetic Timestamps do (period + 1 moves to the next quarter), and converts cleanly to and from a Timestamp only when you actually need an instant -- for example, asof-joining onto a daily price panel.`,
    answer: `Period represents a span of time at a declared frequency, not an instant, so it supports quarter arithmetic directly (period + 1 is the next quarter) without you writing string-parsing logic, and it avoids the ambiguity of picking an arbitrary representative Timestamp for what is really a whole quarter. Use Period for the fundamentals table's own bookkeeping and quarter-over-quarter logic; convert to a Timestamp (via to_timestamp, choosing start or end explicitly) only at the point where you need an instant to merge_asof onto a daily price panel.`,
    python: `import pandas as pd

# Period: a SPAN at a declared frequency, not a single instant
q = pd.Period("2026Q1", freq="Q")
print(q, q + 1)                       # 2026Q1 2026Q2 -- arithmetic just works

# the string alternative has no arithmetic of its own
bad = "Q1 2026"
# bad + 1 -- meaningless; you'd have to hand-roll quarter-increment logic

# Period converts to a Timestamp only when you actually need an instant,
# and you choose explicitly which end of the span you mean
q_end = q.to_timestamp(how="end")     # 2026-03-31 -- for an as-of join
q_start = q.to_timestamp(how="start") # 2026-01-01

fund = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"],
    "fiscal_q": pd.PeriodIndex(["2025Q4", "2026Q1"], freq="Q"),
    "eps": [2.10, 2.35],
})
fund["ann_date_proxy"] = fund["fiscal_q"].dt.to_timestamp(how="end") + pd.Timedelta(days=45)
# now this is an ordinary Timestamp column, ready for merge_asof against prices`,
    trap: `Mixing "2026Q1" strings and pd.Period("2026Q1") values across two tables that get joined on the quarter key. They look identical when printed but are different dtypes, so a merge on that column can silently return zero matches -- with no error, just an empty result that looks like a data-coverage problem rather than a dtype mismatch.`,
    followUp: `Your fundamentals vendor and your company both use "Q1" but the vendor's fiscal year starts in July, not January. Does storing the value as a Period fix that mismatch, or does it just make the mismatch easier to see?`,
  },
  {
    id: "qr-calendars-01-trading-calendar",
    module: "calendars",
    title: "What a trading calendar is",
    difficulty: "warmup",
    question: `You need the list of days the US stock market was open in 2024. A teammate suggests pd.date_range with freq="B". Is that right, and what is the correct mental model for a trading calendar?`,
    thinking: `Start by unpacking what freq="B" actually gives you: every Monday through Friday -- a weekday calendar, not a trading calendar. It happily includes Christmas, July 4th, and Thanksgiving, when no US exchange traded. A trading calendar is exchange-specific: the set of sessions that venue actually held, including half days and unscheduled closures like hurricanes or the days after 9/11. Ask yourself why the gap matters quantitatively: with about 9 US market holidays a year, a weekday calendar creates roughly 9 phantom sessions annually -- days your reindexed prices will show NaN or, worse, a forward-filled stale price that manufactures a fake zero return. Also internalize that calendars differ by exchange: NYSE closes on Good Friday, which is not a US federal holiday, so even the federal holiday calendar is subtly wrong for equities. Production answer: use a maintained exchange calendar library, or derive the calendar from the data itself -- days where prices actually exist.`,
    answer: `No -- freq="B" gives all weekdays, including market holidays like Christmas and Thanksgiving, so you get about nine phantom sessions a year. A trading calendar is the exchange-specific list of actual sessions, including half days and ad-hoc closures. In practice you use a maintained library like exchange_calendars for the venue, or derive sessions from the data itself: dates where real prices exist. And calendars differ per exchange -- NYSE closes Good Friday, which is not even a federal holiday.`,
    python: `import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from pandas.tseries.offsets import CustomBusinessDay

# the WRONG one: weekdays only, ignores every market holiday
weekdays = pd.bdate_range("2024-01-01", "2024-12-31")   # 262 days

# closer: weekdays minus US federal holidays
cbd = CustomBusinessDay(calendar=USFederalHolidayCalendar())
fed = pd.date_range("2024-01-01", "2024-12-31", freq=cbd)

# still not right for equities: NYSE also closes Good Friday,
# which is NOT a federal holiday, and federal holidays include
# Columbus Day and Veterans Day, when the NYSE trades!
# production: exchange_calendars / pandas_market_calendars, e.g.
#   import exchange_calendars as xcals
#   nyse = xcals.get_calendar("XNYS")
#   sessions = nyse.sessions_in_range("2024-01-01", "2024-12-31")

# pragmatic fallback: let the DATA define the calendar
observed = px.dropna(how="all").index   # days where anything actually traded`,
    trap: `Treating "business day" and "trading day" as synonyms. Every freq="B" or np.busday_count call embeds that error, and it compounds: annualization factors, day-count offsets, and forward-fill windows all drift by ~9 days a year.`,
    followUp: `Your dataset includes London and Tokyo listings too. How many calendars do you now need, and what single data structure would you build to answer "was market X open on day D"?`,
  },
  {
    id: "qr-calendars-02-reindex-master",
    module: "calendars",
    title: "Reindexing to a master calendar",
    difficulty: "warmup",
    question: `You have closes for 500 stocks in a wide DataFrame, but each column came from a separate query and some are missing random days. How do you get every series onto one common set of dates, and what does reindex actually do?`,
    thinking: `The tool is reindex, but first be clear about its mechanics, because they are absolute: reindex conforms data to the new index label by label -- rows whose labels are in both stay, labels only in the new index appear as NaN rows, and labels only in the old index are silently dropped. That last clause deserves fear: if your master calendar is missing a date the data has, reindex deletes that day's prices with no warning. So construction of the master calendar is the real decision. Build it from an exchange calendar, or as the union of observed dates across all series. Then ask what each NaN in the reindexed frame means: stock not yet listed, delisted, halted, or genuinely missing data -- they look identical after reindexing, and your fill policy (next question in any interview) must respect the difference.`,
    answer: `Build one master calendar -- from the exchange calendar or the union of all observed dates -- and call df.reindex(master). Reindex aligns by label: dates in the master but absent from the data become NaN rows, and, critically, dates in the data but absent from the master are silently dropped. So the master must be a superset of real sessions. Afterwards every NaN is an explicit "no observation here" that a deliberate fill policy can address -- not before.`,
    python: `import pandas as pd

# master calendar: union of every date any series observed
# (or better: the exchange calendar for the venue)
master = px.index                       # already the union in a wide frame
master = master.union(other_source.index)   # extend across sources

# conform every column to the master
aligned = px.reindex(master)

# what reindex did, precisely:
#  - master dates missing from px  -> new rows of NaN  (visible, good)
#  - px dates missing from master  -> DROPPED SILENTLY (dangerous)
# so verify nothing was thrown away:
lost = px.index.difference(master)
assert len(lost) == 0, "master calendar is missing real trading days"

# each column's NaN count now tells a story: late IPO, delisting, gaps
nan_profile = aligned.isna().sum().sort_values(ascending=False)`,
    trap: `Reindexing to a calendar that is not a superset of the data's dates -- e.g. a weekday calendar when the data contains a special Saturday session, or a date range that starts too late. Reindex drops those rows without any error, and the loss is invisible until a return series does not reconcile.`,
  },
  {
    id: "qr-calendars-03-resample-vs-asfreq",
    module: "calendars",
    title: "resample vs asfreq",
    difficulty: "warmup",
    question: `You want month-end prices from a daily series. Both px.resample("ME").last() and px.asfreq("ME") seem to work. What is the difference, and when does asfreq quietly give you the wrong answer?`,
    thinking: `Separate the two mental models. asfreq is pure selection: it builds the new date index and picks the value sitting at exactly each new label -- no aggregation, no looking inside the interval. resample is groupby-over-time: it buckets every observation into periods and applies a reducer -- last, mean, sum -- over each bucket's contents. Now find the divergence case: asfreq("ME") looks up the literal calendar month-end date. If October 31 is a Saturday or a holiday, there is no row at that label, so you get NaN -- even though a perfectly good price exists on October 29. resample("ME").last() takes the last observation within October, which is what "month-end price" means to a human. So asfreq silently NaNs out every month whose calendar end falls on a non-trading day -- roughly a third of months. Rule: asfreq for re-stamping onto a grid you know matches, resample whenever the target label may not coincide with an observation.`,
    answer: `resample is a time-based groupby: it buckets all observations in each month and applies an aggregator, so .last() returns the final traded price of the month. asfreq is a pure index lookup at the new labels: if the literal month-end date was a weekend or holiday, there is no row there and you get NaN -- no error, about a third of your months. Use resample("ME").last() for month-end prices; reserve asfreq for regridding when you know observations exist at every target label.`,
    python: `import pandas as pd

# resample = groupby over time buckets, then aggregate inside each
monthly = px.resample("ME").last()     # last OBSERVED price in each month
# ("ME" is the pandas >= 2.2 month-end alias; bare "M" is deprecated)

# asfreq = look up the value AT each new label, nothing more
monthly_bad = px.asfreq("ME")
# any month whose calendar end lands on Sat/Sun/holiday -> NaN

# see the damage:
gaps = monthly_bad.isna() & monthly.notna()
# gaps is True for every month asfreq silently lost

# resample handles other reducers the same way:
monthly_ret = px.pct_change().add(1).resample("ME").prod().sub(1)
monthly_vol = volume.resample("ME").sum()   # sums make sense for volume`,
    trap: `Trusting asfreq("ME") because it "ran fine" on a sample where the month-ends happened to be weekdays. It degrades data-dependently: December 31, 2023 is a Sunday, so that year-end price is NaN while other years look fine -- an intermittent bug that unit tests on friendly dates never catch.`,
    followUp: `Now produce weekly Friday prices. What does resample("W-FRI").last() do in a week where Friday is a holiday, and is that behavior right for you?`,
  },
  {
    id: "qr-calendars-04-tz-naive-vs-aware",
    module: "calendars",
    title: "tz-naive vs tz-aware",
    difficulty: "core",
    question: `Explain the difference between a tz-naive and tz-aware timestamp in pandas, and the difference between tz_localize and tz_convert. Your intraday file has timestamps like "2024-03-08 16:00:00" with no zone -- what do you do?`,
    thinking: `A tz-naive timestamp is just a wall-clock reading with no claim about where the clock hung: "16:00" could be New York, London, or UTC. A tz-aware timestamp pins the instant to the global timeline by carrying a zone. From that, the two operations follow logically: tz_localize attaches a zone to a naive timestamp -- it is a declaration of fact about what the naive numbers meant, and it changes no digits. tz_convert re-expresses an already-aware timestamp in another zone -- it changes the displayed digits but not the underlying instant. The dangerous step is localize, because pandas cannot check your claim: localize the file to the wrong zone and every timestamp is silently shifted hours off the truth. So for the file: find out from the vendor's documentation what zone those stamps are in -- never guess from plausibility -- localize to that zone, then convert everything to one canonical zone (usually UTC) for storage and cross-source work.`,
    answer: `Naive timestamps are wall-clock readings with no zone attached; aware ones identify an absolute instant. tz_localize attaches a zone to naive data -- a factual claim about what the numbers meant, digits unchanged. tz_convert re-expresses an aware timestamp in another zone -- digits change, instant does not. For the file: confirm from vendor docs which zone "16:00" is in, tz_localize to that zone, then tz_convert to UTC as the canonical storage zone. Mixing the two up raises; localizing to the wrong zone corrupts silently.`,
    python: `import pandas as pd

ts = pd.Timestamp("2024-03-08 16:00:00")     # naive: no zone, just wall time

# tz_localize: DECLARE what zone the wall time was read in
ny = ts.tz_localize("America/New_York")      # 16:00 New York, instant now pinned

# tz_convert: re-express the same instant elsewhere
utc = ny.tz_convert("UTC")                   # 21:00 UTC -- same moment

# the two error modes pandas protects you from:
#   ts.tz_convert("UTC")   -> raises: cannot convert what has no zone
#   ny.tz_localize("UTC")  -> raises: already has a zone
# the error it CANNOT protect you from: localizing to the wrong zone.
wrong = ts.tz_localize("UTC")                # claims 16:00 was UTC
# wrong is now 5 hours off the true instant -- and nothing will ever raise

# whole-index version for the intraday file:
df.index = df.index.tz_localize("America/New_York").tz_convert("UTC")

# store in UTC; render in local only at the display edge
df_local_view = df.tz_convert("America/New_York")`,
    trap: `Localizing to UTC because the stamps "look like UTC" or because it silences the naive-vs-aware mismatch error when joining against an aware series. The join then works and every timestamp is hours wrong -- the corruption is silent and permanent. The vendor spec, not convenience, decides the localize zone.`,
    followUp: `That file spans March 10, 2024 -- the US DST switch, when 2:00-3:00 AM never happened on the New York clock. What options does tz_localize give you for nonexistent and ambiguous times?`,
  },
  {
    id: "qr-calendars-05-union-calendar",
    module: "calendars",
    title: "Building a multi-asset master calendar",
    difficulty: "core",
    question: `You are building a daily dataset covering US equities, European equities, and a crypto series that trades every day. What master calendar do you put them on, and what are the options?`,
    thinking: `First accept there is no single "correct" calendar -- there are three defensible choices, each encoding a different analytical stance, and the interviewer wants to hear you weigh them. Union of all venues' sessions: no venue's data is ever dropped, but every asset now has NaNs on the other venues' holidays (and equities show nothing on crypto's weekends). Intersection: every asset has a genuine observation on every date -- cleanest for correlation and regression -- but you discard real data, and with crypto in the mix the intersection is just weekday-holidays-excluded anyway. Single reference venue (e.g. NYSE): natural when the strategy trades from a US book, other assets get aligned onto US days. Ask what the downstream computation needs: covariance estimation wants genuinely contemporaneous observations (intersection or reference), while a data warehouse wants to lose nothing (union). Whatever you pick, NaNs after reindexing become policy objects: fill, mask, or leave -- explicitly.`,
    answer: `Three options, chosen by downstream use. Union of all session sets preserves every observation -- right for storage -- but litters each asset with NaNs on other venues' off-days. Intersection guarantees contemporaneous data everywhere -- right for correlation and regression -- but discards real sessions. A reference venue's calendar (typically the venue you trade from) is right for a strategy book. I would store on the union and compute on intersection or reference, with the NaN-fill policy stated explicitly at each step.`,
    python: `import pandas as pd

# each asset's OBSERVED sessions (or use exchange calendars directly)
us_days = spx.dropna().index
eu_days = sx5e.dropna().index
cr_days = btc.dropna().index          # ~365 days/year

# storage layer: the union -- nothing is dropped
union = us_days.union(eu_days).union(cr_days)
panel = pd.DataFrame({
    "spx": spx, "sx5e": sx5e, "btc": btc,
}).reindex(union)
# each column now shows NaN on the other venues' holidays -- honest gaps

# analysis layer: the intersection -- fully contemporaneous rows only
common = us_days.intersection(eu_days).intersection(cr_days)
sync = panel.loc[common]
corr = sync.pct_change().corr()       # every pair uses truly shared days

# strategy layer: the venue you actually trade from
book = panel.reindex(us_days)         # US book: world seen at US sessions`,
    trap: `Computing correlations straight off the union calendar. Pandas' corr pairwise-drops NaNs, so each asset pair is correlated over a different, holiday-dependent set of days -- the correlation matrix is internally inconsistent and can even fail to be positive semi-definite.`,
    followUp: `On the union calendar you forward-fill the equity columns so crypto's weekends have equity values. What has that done to the measured equity-vs-crypto correlation on Mondays?`,
  },
  {
    id: "qr-calendars-06-ffill-limit",
    module: "calendars",
    title: "Forward-fill limits",
    difficulty: "core",
    question: `After reindexing single stocks to your master calendar you forward-fill gaps with ffill(). A colleague says always pass a limit. What is the argument, and how do you choose the number?`,
    thinking: `First articulate what unlimited ffill claims: that the last observed price remains a fair estimate forever. For a one-day exchange holiday that claim is reasonable. For a stock that gets delisted, unlimited ffill carries its final print to the end of your dataset -- a zombie price contributing zero returns and fake stability to every statistic that touches it. Same for a long trading halt: the frozen price hides exactly the period where the true value was moving violently. The limit parameter caps how many consecutive NaNs get filled, so it acts as a statute of limitations on the staleness claim. Choose it from the longest gap you consider legitimate on that calendar: on a single-venue trading calendar, legitimate gaps are 0 days (holidays are not even in the index); on a union calendar, the longest run of other-venue-only days -- typically 3-5. Anything longer stays NaN and demands investigation rather than silent papering-over.`,
    answer: `Unlimited ffill asserts the last price stays valid forever -- which turns delistings into zombie flat-lines and halts into invisible risk. Passing limit=n only bridges gaps up to n days, leaving longer gaps as NaN so they surface for investigation. Choose n as the longest legitimate gap on your calendar: near zero on a true single-exchange calendar, roughly a week on a union calendar spanning venues with different holidays. Delistings should ideally be truncated before any filling, not filled around.`,
    python: `import pandas as pd

# reindex to master, then fill -- but only across SHORT, legitimate gaps
aligned = px.reindex(master)
filled = aligned.ffill(limit=3)      # bridge up to 3 consecutive missing days

# what limit=3 protects you from:
#   - delisted stock: last print would otherwise repeat for years
#   - long halt: frozen price would hide the risk exactly when it spiked
# those now stay NaN and show up here:
gap_report = filled.isna().sum().sort_values(ascending=False)

# find each column's longest gap to sanity-check the limit choice
def longest_gap(s: pd.Series) -> int:
    isna = s.isna()
    # consecutive-run trick: group NaN runs by the cumsum of "not NaN"
    runs = isna.groupby((~isna).cumsum()).sum()
    return int(runs.max()) if len(runs) else 0

worst = aligned.apply(longest_gap)   # per-column worst-case gap length
# if worst >> your limit for a live stock, the feed has a real problem`,
    trap: `Running ffill() with no limit as a routine cleanup step. It always "works", and every delisted name in your history becomes an eternal flat price -- deflating portfolio volatility, faking zero-return days, and quietly resurrecting dead stocks into your tradable universe.`,
    followUp: `Why is forward-fill the only defensible direction for prices -- what look-ahead crime does bfill commit that ffill does not?`,
  },
  {
    id: "qr-calendars-07-bday-arithmetic",
    module: "calendars",
    title: "Business-day arithmetic",
    difficulty: "core",
    question: `A trade executes on Wednesday July 3, 2024, and settles T+1 (one business day later). July 4 is a market holiday. How do you compute settlement dates for a whole column of trades, correctly and vectorized?`,
    thinking: `First reject the tempting wrong answer: trade_date + pd.Timedelta(days=1) adds a calendar day, landing this trade on July 4 -- a holiday when nothing settles. Business-day arithmetic needs an offset object that knows both weekends and the holiday list: pandas' CustomBusinessDay wraps exactly that. Then ask which holiday list. Settlement follows the settlement venue's calendar (for US equities, effectively the Fed/DTC schedule), which is close to but not identical to the exchange trading calendar -- the interview point is knowing they can differ, not memorizing either. Also nail the edge semantics: rolling forward from a date that is itself a business day should not move it, and adding one business day from Wednesday July 3 must skip both Thursday the 4th and land on Friday the 5th. Finally, vectorize: adding an offset to a whole datetime column works directly and pandas handles it efficiently -- no row loop.`,
    answer: `Never add calendar Timedeltas for settlement -- build a CustomBusinessDay carrying the settlement calendar's holidays, and add it to the trade-date column: trades["settle"] = trades["trade_date"] + CustomBusinessDay(1, calendar=cal). July 3 plus one business day skips July 4 and lands Friday July 5. Two refinements: settlement follows the settlement system's calendar, which is not always the exchange's; and the operation vectorizes over the whole column directly.`,
    python: `import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from pandas.tseries.offsets import CustomBusinessDay

# offset that knows weekends AND holidays
# (illustrative calendar -- production uses the settlement venue's own list)
bd = CustomBusinessDay(calendar=USFederalHolidayCalendar())

t = pd.Timestamp("2024-07-03")     # Wednesday before July 4th
settle = t + 1 * bd                # -> Friday 2024-07-05 (skips the holiday)

# WRONG: calendar-day arithmetic lands on the holiday itself
wrong = t + pd.Timedelta(days=1)   # -> 2024-07-04, market closed

# vectorized over a whole trade blotter -- no loops
trades["settle_date"] = trades["trade_date"] + 1 * bd

# related idioms worth knowing:
n_days = pd.bdate_range("2024-07-01", "2024-07-31", freq=bd)  # sessions in July
roll = pd.offsets.CustomBusinessDay(0, calendar=USFederalHolidayCalendar())
# adding a 0-day offset "rolls" a weekend/holiday date to the next session`,
    trap: `Using pd.Timedelta(days=n) or np.busday functions with the default weekmask and no holiday list. Both are off exactly around holidays -- rare enough to pass casual testing, frequent enough to misdate thousands of settlements a year in production.`,
  },
  {
    id: "qr-calendars-08-cross-market-align",
    module: "calendars",
    title: "Aligning US and Japanese equities",
    difficulty: "core",
    question: `You are researching a US-listed stock against its Japanese parent company. Japan has Golden Week and other holidays the US does not, and vice versa. How do you align the two daily series for a spread analysis?`,
    thinking: `Enumerate what misalignment does before choosing a fix. On a Japanese holiday the US stock trades but the parent does not: naive positional pairing shifts one series against the other from that day on, and even index-aligned pairing gives you a NaN or -- worse, if pre-filled -- a stale Tokyo price masquerading as fresh. First decision: inner join (dates both markets traded) versus union-plus-fill. For measuring the spread's statistical behavior -- mean, variance, cointegration -- inner is cleaner: every pair is genuinely contemporaneous. For running a live signal you need a value every US day, so union with a limited forward-fill of the Japanese side, plus an explicit staleness flag so the signal knows when it is looking at old Tokyo information. Second, subtler point: even on shared dates, Tokyo closed hours before New York opened, so the "daily spread" always compares prices about 14 hours apart -- that is an asynchronicity fact to model, not a bug to fix with fills.`,
    answer: `Depends on the use. For statistics on the spread -- variance, cointegration tests -- align on the intersection of the two calendars so every pair is genuinely contemporaneous. For a live signal, reindex both to the US calendar, forward-fill the Japanese leg with a small limit, and carry a staleness indicator so holiday-week signals are discounted or suppressed. And state the caveat: even on common dates, Tokyo's close precedes New York's by many hours, so daily pairs are asynchronous by construction.`,
    python: `import pandas as pd
import numpy as np

us = adr_px.dropna()        # US-listed line, US calendar
jp = parent_px.dropna()     # Tokyo line, Japanese calendar

# --- research alignment: intersection = truly contemporaneous pairs ---
common = us.index.intersection(jp.index)
pair = pd.DataFrame({"us": us, "jp": jp}).loc[common]
spread = np.log(pair["us"]) - np.log(pair["jp"])   # log spread (fx aside)

# --- live-signal alignment: US calendar, JP leg filled with a limit ---
live = pd.DataFrame({
    "us": us,
    "jp": jp.reindex(us.index).ffill(limit=5),   # bridge Golden Week, no more
}, index=us.index)

# staleness flag: how many days old is the JP price we are using?
jp_seen = jp.reindex(us.index)
days_since = jp_seen.notna().astype(int)
# cumcount trick: age resets to 0 on each real JP observation
grp = jp_seen.notna().cumsum()
live["jp_age"] = jp_seen.groupby(grp).cumcount()
# signal logic can now fade or skip entries when jp_age > 0`,
    trap: `Forward-filling the Japanese series without a staleness flag and then computing the spread's z-score. Around Golden Week the spread moves entirely because one leg is frozen -- the model reads a fat "dislocation" and trades it, when the only dislocation is that Tokyo was on holiday.`,
    followUp: `The pair is quoted in USD and JPY. On a Japanese holiday, USDJPY still trades. Does the FX leg of your spread follow the Tokyo equity calendar or its own, and what does that do to your fill policy?`,
  },
  {
    id: "qr-calendars-09-midnight-utc-bars",
    module: "calendars",
    title: "The midnight-UTC daily bar",
    difficulty: "core",
    question: `A new vendor delivers "daily" bars for global equities, every row stamped 00:00:00 UTC. Before using this in research, what questions do you ask, and what can go wrong if you don't?`,
    thinking: `A daily bar's timestamp is a label, and 00:00 UTC tells you nothing about which trading session the bar summarizes -- so interrogate the convention. Ask: does the 2024-03-07 00:00 UTC row for a Tokyo stock contain Tokyo's session of March 7 (which ended 06:00 UTC on the 7th), or the session that ended before that instant, i.e. March 6? Vendors do both. Getting it wrong shifts every Japanese series one day against your US series -- and a one-day shift in returns is catastrophic for research: lead-lag studies invert, and any cross-market signal picks up phantom predictability that is really just mislabeled contemporaneity. That phantom edge is the classic way this bug is discovered: the backtest looks brilliant. Also ask: what happens on half days, does the close include the auction, and are all venues on the same convention or per-venue? Verify empirically -- take a known volatile event (a US CPI release) and check which dated bar moves in each market.`,
    answer: `The stamp is a label, so I need the vendor's convention: for each venue, does the row dated D contain venue-local session D, or the last session completed before D? I would verify empirically -- pick a sharp global event and confirm which dated bar reacts in each market. If I guess wrong, Asian series shift a day relative to US ones, and cross-market studies show spurious predictability -- a backtest that looks great precisely because the data is broken. Also confirm half-day handling and whether the close includes the auction.`,
    trap: `Accepting a suspiciously strong "US predicts Asia next day" result at face value. With mislabeled bars, Asia's dated-D bar can actually contain the session influenced by (or even following) the US dated-D session -- the signal is a timestamp artifact, and it will earn exactly nothing live.`,
    followUp: `You confirm the convention differs per venue. Design the normalization layer: what timestamp do you re-stamp every bar with, and why is "session close time in UTC" a better canonical label than the session date?`,
  },
  {
    id: "qr-calendars-10-weekly-resample",
    module: "calendars",
    title: "Daily to weekly returns",
    difficulty: "core",
    question: `You have daily simple returns and need weekly returns for a lower-frequency model. Someone writes r.resample("W-FRI").sum(). What is wrong, what is right, and what happens in weeks where Friday is a holiday?`,
    thinking: `Recall what simple returns are: price relatives minus one, and they chain multiplicatively -- the week's growth factor is the product of the days' growth factors. Summing daily simple returns is only a first-order approximation; the error is the cross-terms, which are small per week but systematic, and they compound in anything cumulative. So the correct aggregation is (1+r).prod() - 1 inside each weekly bucket. (If you had log returns, summing would be exactly right -- know which type you hold.) Then think through the label mechanics: resample("W-FRI") buckets days into weeks ending Friday and labels each bucket with its Friday. A holiday Friday does not break the bucket -- the week's trading days still compound -- but the label now names a date with no session, and a downstream join keyed on trading days will drop or misalign it. Also decide the prod-over-empty edge: an all-NaN week should be NaN, not the misleading 0 that a naive prod gives.`,
    answer: `Simple returns compound multiplicatively, so the weekly return is the product of (1 + daily) minus one -- summation drops the cross-terms and biases everything cumulative. Correct: (1 + r).resample("W-FRI").prod() - 1, with care that all-NaN weeks return NaN rather than zero. Log returns, by contrast, do sum exactly. Holiday Fridays don't break bucketing -- days still compound within the week -- but the bucket label is a non-trading Friday, which can misalign later joins against trading-day-indexed data.`,
    python: `import pandas as pd

# WRONG: arithmetic sum ignores compounding cross-terms
weekly_approx = r.resample("W-FRI").sum()

# RIGHT: compound the growth factors inside each week
weekly = (1 + r).resample("W-FRI").prod() - 1

# edge case: a week with no observations
# prod over an empty/all-NaN bucket returns 1.0 -> weekly return 0.0 (a lie!)
# use min_count to force NaN when nothing was observed:
weekly = (1 + r).resample("W-FRI").prod(min_count=1) - 1

# demonstrate the bias with a volatile week: +10% then -10%
demo = pd.Series([0.10, -0.10])
approx = demo.sum()                 #  0.0000  (sum says flat)
exact = (1 + demo).prod() - 1       # -0.0100  (truth: down 1%)

# log returns are the additive species -- if you hold those, sum away:
# weekly_log = log_r.resample("W-FRI").sum(min_count=1)`,
    trap: `Using .prod() without min_count=1. An entirely missing week (market closure, data gap) silently becomes a 0% return instead of NaN, because the empty product is 1 -- injecting fake flat weeks that dampen volatility estimates.`,
    followUp: `Your weekly model trades at Friday's close. The weekly return labeled Friday includes Friday itself -- can a signal computed from this series be traded at that same close, or have you just built in look-ahead?`,
  },
  {
    id: "qr-calendars-11-dst-intraday",
    module: "calendars",
    title: "DST and intraday alignment",
    difficulty: "hard",
    question: `You align minute bars from New York and London to study lead-lag around the US open. Twice a year your alignment breaks by an hour for a few weeks. What is happening, and what is the robust design?`,
    thinking: `Diagnose first: the US and UK do not switch daylight saving time on the same weekend. The US springs forward in early March; the UK in late March -- and the autumn switches differ too. So for a few weeks a year the NY-London offset is 4 hours instead of the usual 5. Any alignment done in local wall-clock time -- "London 14:30 pairs with NY 09:30" -- silently shifts by an hour in those windows, exactly the kind of intermittent bug that corrupts a lead-lag study without ever raising. The robust design principle: wall-clock time is a display format, not a coordinate system. Convert every venue's timestamps to UTC immediately at ingestion (localize to the venue zone the vendor documents, then convert), do every join and alignment in UTC, and only translate back to local time for human-facing outputs. One subtlety survives even in UTC: the market open moves in UTC when NY shifts, so event-time studies should be anchored to the session's open event, not to a fixed UTC clock time.`,
    answer: `The US and UK change DST on different dates, so for a few weeks each spring and autumn the NY-London gap is 4 hours, not 5 -- any wall-clock-based pairing slips an hour exactly then. Robust design: treat local time as display only. Localize each feed to its documented venue zone at ingestion, convert to UTC, and align exclusively in UTC. For event studies around the open, anchor to the session-open event rather than a UTC clock time, since the open itself moves in UTC across DST changes.`,
    python: `import pandas as pd

# ingestion: pin each feed to its venue zone, then move to UTC immediately
ny = ny_bars.copy()
ny.index = ny.index.tz_localize("America/New_York").tz_convert("UTC")

ldn = ldn_bars.copy()
ldn.index = ldn.index.tz_localize("Europe/London").tz_convert("UTC")

# all alignment happens in UTC -- DST differences are now handled for free
both = ny.join(ldn, how="inner", lsuffix="_ny", rsuffix="_ldn")

# event-time anchoring: the NY open is 13:30 or 14:30 UTC depending on
# season, so locate it per-day instead of hardcoding a UTC time
ny_dates = ny.index.tz_convert("America/New_York")
is_open_bar = (ny_dates.hour == 9) & (ny_dates.minute == 30)
open_stamps = ny.index[is_open_bar]          # each day's true open, in UTC

# note tz_localize handles the two DST edge cases explicitly if they occur:
#   nonexistent times (spring-forward hole): nonexistent="shift_forward"
#   ambiguous times (fall-back repeat):      ambiguous="infer"`,
    trap: `Aligning on wall-clock offsets ("London = NY + 5") or, equally bad, stripping timezones and joining naive timestamps. Both pass tests written in mid-summer and silently misalign for the ~5 weeks a year when the two DST regimes disagree -- long enough to poison a study, rare enough to evade review.`,
    followUp: `Your vendor's London feed turns out to be stamped in UTC already, but the NY feed is in local exchange time. What single ingestion-layer contract prevents this class of bug from ever reaching research code?`,
  },
  {
    id: "qr-calendars-12-asof-fx-join",
    module: "calendars",
    title: "As-of joins across feeds",
    difficulty: "hard",
    question: `You need each stock's 4pm New York close converted to euros using the FX rate prevailing at that moment. FX ticks arrive on their own irregular timestamps. An exact-timestamp join returns almost nothing. What is the right tool and what are its sharp edges?`,
    thinking: `Recognize the shape of the problem: two event streams with unrelated timestamps, and for each event in one you want the most recent event from the other. Exact joins fail because the probability of identical stamps is essentially zero. The tool is the as-of join -- pd.merge_asof -- which for each left row picks the last right row at or before it. Now enumerate the sharp edges, because they are the interview. Direction: backward is the only look-ahead-safe choice; forward or nearest would hand your 4pm valuation an FX print from the future. Sortedness: merge_asof requires both frames sorted by the join key and will raise otherwise -- do not "fix" that by sorting a copy and losing your row order silently. Tolerance: without one, a stale rate from hours ago silently fills in after an FX feed outage; with tolerance you get NaN and a visible problem. Timezones: both streams must be in the same aware zone -- convert both to UTC first, or the "most recent" tick is computed on incomparable clocks.`,
    answer: `Use pd.merge_asof with direction="backward": for each equity close it takes the latest FX tick at or before that instant -- the point-in-time-correct rate. Requirements and edges: both frames sorted by timestamp and in the same timezone (convert both to UTC first); direction backward only, since nearest or forward smuggles future information into the valuation; and set a tolerance so a feed outage produces an honest NaN instead of a silently stale rate. By="ticker" handles grouped joins if rates differ per instrument.`,
    python: `import pandas as pd

# both streams to UTC-aware timestamps FIRST -- asof compares clocks directly
eq = eq_closes.copy()     # one row per stock per day, ts_utc = 4pm NY in UTC
fx = fx_ticks.copy()      # irregular EURUSD ticks, ts_utc

eq = eq.sort_values("ts_utc")     # merge_asof REQUIRES sorted keys
fx = fx.sort_values("ts_utc")

joined = pd.merge_asof(
    eq, fx,
    on="ts_utc",
    direction="backward",              # latest tick AT OR BEFORE the close:
                                       # the only look-ahead-safe direction
    tolerance=pd.Timedelta("15min"),   # stale beyond 15min -> NaN, not a lie
)

# audit what the tolerance caught -- these are feed gaps, not noise
missing_fx = joined["eurusd"].isna().sum()

# convert: USD close over EURUSD -> EUR close
joined["close_eur"] = joined["close_usd"] / joined["eurusd"]

# if joining many FX pairs to many stocks, use by= for per-group asof:
# pd.merge_asof(eq, fx, on="ts_utc", by="ccy_pair", direction="backward")`,
    trap: `direction="nearest". It reads as harmless -- "just take the closest tick" -- but half the time the closest tick is after the close, so your valuation uses information from the future. In a backtest this is look-ahead; in production it is a rate that did not exist yet. Backward, always, for point-in-time work.`,
    followUp: `The FX desk says the honest rate for a 4pm NY equity close is the 4pm WM/Refinitiv fix, not the last tick. What is the difference between "last tick before T" and "the fixing at T", and when does it matter?`,
  },
  {
    id: "qr-calendars-13-alignment-leak",
    module: "calendars",
    title: "The stale-alignment leak",
    difficulty: "hard",
    question: `A researcher reindexes 40 global assets to the union of all their calendars, forward-fills everything, and reports a beautiful risk model: low volatilities, smooth correlations, great diversification. Why should you distrust every one of those numbers?`,
    thinking: `Trace what union-plus-unlimited-ffill manufactures. Every venue holiday inserts a filled row whose return is exactly zero. Zero-return days mechanically shrink measured volatility -- each asset's vol is now averaged over real days and fake flat days. They also spike lag-1 autocorrelation artificially and, crucially, they corrupt every off-diagonal: on Japan's holiday the Japanese asset shows 0 while the US asset moves, dragging the measured correlation toward zero and making "diversification" appear where none exists. So low vol, smooth correlations, and great diversification are precisely the signature of the bug -- the result looks better because it is wrong. Layer on the asynchronous-close effect (Tokyo closed 14 hours before New York even on shared days, which also biases daily correlations down -- the Epps-type effect) and the risk model systematically understates both individual and joint risk. The fixes: compute moments on the intersection calendar or with pairwise-complete real observations, mask filled values out of return calculations, and use weekly returns to soften asynchronicity.`,
    answer: `Forward-filling on the union calendar injects a zero return for every venue holiday. Zeros deflate each asset's measured volatility, and -- because the other market moves on those days -- drag cross-correlations toward zero, so the model reports diversification that is purely a data artifact. Asynchronous closes bias daily correlations down further. The portfolio's true risk is higher on both counts. Fix: estimate moments only on genuinely observed, contemporaneous returns -- intersection calendar or masked fills -- and check robustness at weekly frequency where asynchronicity fades.`,
    trap: `Auditing the pipeline by eyeballing the price matrix -- filled prices look perfectly plausible. The corruption only exists in return space (impossible exact zeros) and in the moments computed from it. The tell is statistical: count exact-zero returns per asset and compare with the venue's holiday count; a match convicts the fill.`,
    followUp: `You switch the risk model to weekly returns on the intersection calendar and correlations jump from 0.35 to 0.55. Which number does the portfolio's realized P&L variance actually obey, and how would you verify that out of sample?`,
  },
  {
    id: "qr-calendars-20260808-half-day-sessions",
    module: "calendars",
    title: "Half-day and early-close sessions",
    difficulty: "warmup",
    question: `Your trading calendar marks every weekday as either "open" or "holiday". December 24th is neither -- it is a half-volume session that closes at 1pm instead of 4pm. An intraday feature that normalizes by "fraction of the session elapsed" looks broken only on this one day, every single year. What is wrong, and how do you fix the calendar?`,
    thinking: `The bug is a modeling choice, not a data error: a calendar that stores open/closed as a boolean has thrown away information the feature actually needs, namely each day's session length. Half days -- the day after Thanksgiving, Christmas Eve, July 3rd in the US -- close around 1pm on roughly half the normal minutes. Any feature computed as "minutes since open divided by minutes in a full session", or any intraday z-score benchmarked against an average session, silently assumes every day has the same length and breaks exactly on these days. The fix is to store explicit open and close TIMESTAMPS per date, not a trading/non-trading flag, ideally sourced from a maintained exchange-calendar library rather than hand-rolled, so every normalization divides by that day's actual session length.`,
    answer: `The calendar is storing a boolean when the feature needs a session LENGTH. Half days have genuine 1pm closes, so "elapsed over full session" silently divides by the wrong denominator. Fix by storing explicit per-date open/close timestamps -- from a maintained exchange calendar, not a hand-rolled holiday list -- and computing elapsed fraction against that day's actual close, not a hardcoded 4pm.`,
    python: `import pandas as pd

# WRONG: a single hardcoded close time used for every date
SESSION_CLOSE = "16:00"   # breaks silently every Dec 24, day after Thanksgiving...

# RIGHT: per-date session close, half days included explicitly
EARLY_CLOSES = {          # dates -> actual close time, from the exchange calendar
    "2026-11-27": "13:00",
    "2026-12-24": "13:00",
}

def session_close(date: pd.Timestamp) -> pd.Timestamp:
    key = date.strftime("%Y-%m-%d")
    close_time = EARLY_CLOSES.get(key, "16:00")
    return pd.Timestamp(f"{key} {close_time}")

def frac_of_session_elapsed(ts: pd.Timestamp) -> float:
    day_open = pd.Timestamp(f"{ts.strftime('%Y-%m-%d')} 09:30")
    day_close = session_close(ts)
    total = (day_close - day_open).total_seconds()
    elapsed = (ts - day_open).total_seconds()
    return max(0.0, min(1.0, elapsed / total))   # correct on Dec 24 too`,
    trap: `Hardcoding "16:00" as the market close anywhere in feature code instead of reading it from the calendar per date. It works 250-odd days a year and quietly corrupts the same handful of half days every single year, which is exactly the kind of bug that survives code review because it "mostly works".`,
    followUp: `Half days also carry thin volume, not just short duration. Should that day's return get full weight in a volatility estimate that assumes i.i.d. daily variance, and how would you flag it?`,
  },
  {
    id: "qr-calendars-20260809-annualization-constant",
    module: "calendars",
    title: "The fixed 252 annualization constant",
    difficulty: "warmup",
    question: `You annualize a Sharpe ratio by multiplying the daily Sharpe by sqrt(252) in every script you write, and a colleague points out that 2024 actually had 252 trading days but 2023 had 250, and crypto data has 365. Does the constant matter, and how do you handle it correctly?`,
    thinking: `Trace where 252 actually comes from: it is the long-run average of US equity trading days per year, holidays included, not a universal constant -- individual years range roughly 250 to 253 depending on how holidays land on weekdays. For one strategy's own history, using sqrt(252) consistently is an internally-consistent, industry-standard convention, and swapping in the exact year's day count changes the annualized number by well under one percent -- not worth chasing. The real danger appears when you compare across DIFFERENT calendars: annualizing a crypto strategy's daily Sharpe with sqrt(252) when it actually trades all 365 days a year overstates its annualized Sharpe by roughly the square root of 365 over 252, about 20 percent -- large, systematic, and easy to miss when two tearsheets sit side by side.`,
    answer: `Within one calendar, sqrt(252) is a stable convention and swapping in the exact year's trading-day count changes results by well under 1% -- not worth the complexity. The real risk is cross-calendar comparison: annualizing a 365-day crypto strategy with sqrt(252) inflates its Sharpe by about 20% relative to using sqrt(365). Always annualize with the asset's own actual trading-day count, and state the convention explicitly when comparing Sharpes across asset classes.`,
    python: `import numpy as np

# same underlying daily Sharpe, two different assets
sr_daily = 0.08

equities_ann = sr_daily * np.sqrt(252)   # standard US equity convention
crypto_ann = sr_daily * np.sqrt(365)     # crypto trades every calendar day

# same daily skill, annualized Sharpe differs by sqrt(365/252) ~ 1.20 --
# a fair cross-asset comparison must annualize each on ITS OWN calendar
inflation_if_mislabeled = crypto_ann / equities_ann
print(round(inflation_if_mislabeled, 3))   # ~1.203

# within one equity calendar, the exact day count barely matters:
for actual_days in [250, 251, 252, 253]:
    print(actual_days, round(sr_daily * np.sqrt(actual_days), 4))
# spread across the whole range is under 0.6% of the Sharpe value`,
    trap: `Directly comparing a headline "Sharpe 2.4" from a crypto desk against a "Sharpe 2.0" from an equities strategy without checking which annualization each used. If the crypto number used sqrt(365) and the equities number used sqrt(252), part of the crypto strategy's apparent edge is pure annualization convention, not skill.`,
    followUp: `A futures strategy trades a market that is open about 260 days a year, but the underlying commodity has seasonal patterns tied to the calendar year, not the trading calendar. Does that change which day count you annualize with?`,
  },
  {
    id: "qr-calendars-20260810-settlement-date",
    module: "calendars",
    title: "T+1 settlement dates with a holiday calendar",
    difficulty: "core",
    question: `You need to compute each trade's settlement date under T+1 (one business day after trade date), and the trading calendar has US market holidays plus weekends to respect. A naive trade_date + pd.Timedelta(days=1) is wrong whenever the trade lands on a Friday or just before a holiday. How do you compute this correctly and vectorized across a whole trade blotter?`,
    thinking: `The core mistake is treating "one business day" as calendar-day arithmetic -- and only the two happen to coincide most of the time, which is exactly what makes the bug hide until a Friday or holiday trade slips through review. The right tool is pandas' offset machinery: an offset built from a supplied holiday list already knows to skip weekends and those specific dates, and adding it to a Series of dates vectorizes over the whole blotter in one call -- no explicit loop, no per-row branching for "was this a Friday". Also separate two holiday sets you might otherwise conflate: exchange trading holidays (when the market itself is closed) and settlement or bank holidays (when the clearing and banking system is closed) -- a day can be a bank holiday without being a market holiday, and settlement respects the latter.`,
    answer: `Do not add raw calendar days. Build a business-day offset from the relevant holiday calendar -- settlement or bank holidays, which can differ from the exchange's trading-holiday list -- and add that offset to the trade date column directly. That vectorizes over the whole blotter and correctly skips weekends and holidays, including consecutive ones, without any per-row special casing for Fridays.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay

# holidays relevant to SETTLEMENT, not necessarily identical to the
# exchange's trading-holiday list -- banks can be closed when markets trade
settlement_holidays = pd.to_datetime([
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25",
])

t_plus_1 = CustomBusinessDay(n=1, holidays=settlement_holidays)

blotter = pd.DataFrame({
    "trade_id": [1, 2, 3],
    "trade_date": pd.to_datetime(["2026-05-22", "2026-05-25", "2026-05-15"]),
    # a Friday, a Monday holiday, and an ordinary Friday
})

# vectorized over the whole blotter -- no loop, no Friday special case
blotter["settle_date"] = blotter["trade_date"] + t_plus_1

# sanity: settle_date must always land on a real business day
zero_step = CustomBusinessDay(n=0, holidays=settlement_holidays)
assert (blotter["settle_date"] + zero_step == blotter["settle_date"]).all()`,
    trap: `Hardcoding "+3 calendar days" as a stand-in for T+1 "to be safe", or adding pd.Timedelta(days=1) and manually nudging Saturday and Sunday forward by hand. Both silently mis-settle around every US holiday that lands on a weekday, and the manual weekend nudge alone does not know about holidays at all.`,
    followUp: `The exchange's trading-holiday calendar and the bank settlement-holiday calendar disagree on Good Friday -- markets are closed, banks are open. Which calendar should govern settlement, and what breaks if you use the wrong one?`,
  },
  {
    id: "qr-calendars-20260811-day-count-conventions",
    module: "calendars",
    title: "Day-count conventions: Act/360 vs Act/365 vs 30/360",
    difficulty: "core",
    question: `You are computing the interest accrued on a repo funding leg between two dates and a colleague asks which day-count convention the calculation uses. What do Act/360, Act/365 (Fixed), and 30/360 each mean, why do they give different numbers for the identical two dates, and which corners of the market default to which?`,
    thinking: `A day-count convention answers one narrow question: what fraction of a year elapsed between two dates, for the purpose of scaling an annualized rate into a period's interest. Act/360 counts the actual number of calendar days between the dates but divides by an assumed 360-day year -- a market convention, not an error, and because 365 over 360 is bigger than one, it produces a slightly LARGER fraction (and so more accrued interest) than counting a true 365-day year would for the same actual days elapsed. Act/365 Fixed counts actual days over a flat 365, ignoring leap years entirely. 30/360 does not even count actual days -- it assumes every month has exactly 30 days and every year 360, so it can disagree with the other two even in SIGN of the day gap around month-end dates. None of these is universally right: Act/360 is standard for USD money markets, repo, and SOFR-linked funding; Act/365 Fixed shows up in GBP markets; 30/360 is the traditional US corporate bond coupon convention. The practical danger is not picking the wrong one in isolation -- it is using two different conventions on the two legs of the same trade (say, financing cost on Act/360 against a strategy return computed as a calendar-day simple return) and quietly biasing your net P&L by the gap between them, compounded over every rebalance.`,
    answer: `Act/360 divides actual calendar days elapsed by an assumed 360-day year and is standard for USD money-market and repo funding; Act/365 Fixed divides by a flat 365 and shows up in GBP markets; 30/360 assumes 30-day months and a 360-day year and is the traditional US corporate bond convention -- it does not even count real calendar days. They diverge because each rescales the same actual time gap by a different denominator, and 30/360 can disagree with the others in sign around month-end. The real risk is mixing conventions across the two legs of one trade, which silently biases financing cost or accrued interest every period.`,
    python: `import pandas as pd

start = pd.Timestamp("2026-01-15")
end = pd.Timestamp("2026-04-15")   # 90 actual calendar days apart
actual_days = (end - start).days

rate = 0.05   # annualized rate being accrued

# Act/360: actual days over an assumed 360-day year -- USD money markets, repo
frac_act360 = actual_days / 360.0
accr_act360 = rate * frac_act360

# Act/365 Fixed: actual days over a flat 365 -- common in GBP markets
frac_act365 = actual_days / 365.0
accr_act365 = rate * frac_act365

# 30/360: assumes 30-day months, 360-day year -- traditional US bond coupons.
# does NOT count real calendar days -- computed from the date components:
def days_30_360(d0, d1):
    d0d = min(d0.day, 30)
    d1d = min(d1.day, 30) if d0d == 30 else d1.day
    return (d1.year - d0.year) * 360 + (d1.month - d0.month) * 30 + (d1d - d0d)

frac_30360 = days_30_360(start, end) / 360.0
accr_30360 = rate * frac_30360

print(actual_days, round(accr_act360, 5), round(accr_act365, 5), round(accr_30360, 5))
# same two dates, three different accrued-interest numbers -- none is "wrong",
# each is answering a different market's contractual definition of a year`,
    trap: `Treating "365" as the universally safe, conservative default because it "counts real days". Act/365 is not conservative relative to Act/360 -- since 360 is the smaller denominator, Act/360 accrues MORE interest for the same actual days, so defaulting to 365 on a funding leg that is contractually Act/360 systematically UNDERSTATES your true financing cost, not overstates it.`,
    followUp: `A cross-currency financing trade pays USD Act/360 on one leg and receives GBP Act/365 on the other. Even if the quoted annualized rates look identical, does the trade break even over a year? (No -- Act/360's smaller denominator makes it accrue faster per actual day, so the USD leg's true cost exceeds the GBP leg's true income at the same quoted rate; you must convert both to a common basis before comparing.)`,
  },
  {
    id: "qr-calendars-20260812-trading-days-vs-calendar-days",
    module: "calendars",
    title: "Trading days vs calendar days for lookback windows",
    difficulty: "warmup",
    question: `Your spec says "60-day momentum" but doesn't say which kind of day. You write df["close"].pct_change(60) directly on a price series indexed only by trading days. What are you actually computing, and where would a naive calendar-day approach go wrong instead?`,
    thinking: `Since the index already contains only trading days -- weekends and holidays were never rows to begin with -- an integer window like pct_change(60) or rolling(60) counts 60 ROWS, which means 60 trading days, roughly 84 to 87 calendar days once you account for weekends and holidays. That is the standard meaning of "N-day momentum" in quant research. The trap is reindexing onto a calendar-day DatetimeIndex first (forward-filling weekends "to be safe") and then taking the same integer window: 60 rows on that index only spans about 60 times 5/7, roughly 43 trading days, a silently shorter and partly duplicated-value window than the spec intended.`,
    answer: `Because the index is trading-day-only, pct_change(60) counts 60 ROWS, i.e. 60 trading days, roughly 84-87 calendar days -- the standard meaning of "N-day momentum". If you instead reindexed onto a calendar-day DatetimeIndex (forward-filling weekends) before calling rolling(60), the same 60-row window would only span about 43 trading days, quietly shrinking your lookback. Always know whether an integer window is running on a trading-day or calendar-day index before trusting the number in the spec.`,
    python: `import pandas as pd

# trading-day-only index -- weekends/holidays are simply absent as ROWS
px = pd.Series(closes, index=trading_day_index)

# pct_change(60) / rolling(60) count 60 ROWS -- correct for "60 trading days"
mom_60td = px.pct_change(60)

# THE MISTAKE: reindex onto a calendar-day index first (weekends inserted,
# forward-filled), THEN take a 60-row window
calendar_idx = pd.date_range(px.index.min(), px.index.max(), freq="D")
px_calendar = px.reindex(calendar_idx).ffill()
mom_60_wrong = px_calendar.pct_change(60)
# 60 rows here span only ~60 * 5/7 ~= 43 trading days -- a shorter, diluted
# window than intended, padded with repeated (ffilled) weekend values

# to window by CALENDAR time regardless of index density, use an offset
# string instead of an integer -- rolling("90D") counts elapsed calendar days
mom_90cd = px.rolling("90D").apply(lambda w: w.iloc[-1] / w.iloc[0] - 1)`,
    trap: `Reindexing prices onto a calendar-day DatetimeIndex "to be safe" before computing an integer-window rolling stat. The window still counts rows, but now most of the extra rows are forward-filled duplicates of the last real price, so the effective trading-day lookback shrinks by roughly 2/7 with no error or warning.`,
  },
  {
    id: "qr-calendars-20260813-month-end-rebalance-dates",
    module: "calendars",
    title: "Generating month-end rebalance dates",
    difficulty: "warmup",
    question: `You need the list of actual trading dates your monthly-rebalanced strategy trades on -- the last trading day of each calendar month, not the calendar's last day of the month, which is frequently a weekend or holiday. How do you generate that list correctly from a price panel's trading calendar?`,
    thinking: `The wrong instinct is to build calendar month-end dates with a date offset like pd.tseries.offsets.MonthEnd and use those directly -- July 31st, 2026 might be a Saturday, and no trade happens on a day the exchange is closed. The right anchor is your trading calendar itself, not the generic Gregorian calendar: group your actual trading-day index by year and month, and take the LAST trading day observed in each group -- that is guaranteed to be a real session because it came from the trading calendar, not from an offset that knows nothing about holidays. This is the same "derive from what actually happened, don't compute from the abstract calendar" instinct as trading-day vs calendar-day lookback windows, just applied to picking specific dates instead of window lengths.`,
    answer: `Group the trading-day DatetimeIndex by year and month and take the max (last) date in each group -- that date is guaranteed to be an actual session since it came from the observed calendar, not from a generic offset. Do not use pd.tseries.offsets.MonthEnd or a plain date_range with freq="M" directly as trade dates: the calendar month's last day is frequently a weekend or holiday your exchange never traded on.`,
    python: `import pandas as pd

# trading_days: DatetimeIndex of every actual session in your price panel
trading_days = pd.DatetimeIndex(sorted(px["date"].unique()))

# group by (year, month) on the REAL trading calendar, take the last session
month_ends = (
    pd.Series(trading_days, index=trading_days)
    .groupby([trading_days.year, trading_days.month])
    .max()
    .sort_values()
)
month_ends = pd.DatetimeIndex(month_ends.values)

# WRONG comparison: generic calendar month-end, ignorant of holidays/weekends
naive = pd.date_range(trading_days.min(), trading_days.max(), freq="ME")
# naive dates land on weekends whenever the calendar month truly ends there --
# using them directly to slice the price panel produces empty/NaN rows

mismatch = (~naive.isin(trading_days)).sum()
print("naive month-ends that are not real sessions:", mismatch)`,
    trap: `Using freq="BM" (business month end) instead of freq="ME" and assuming that fixes it. "Business day" only means Monday-through-Friday -- it still has no idea about exchange holidays like Thanksgiving or Christmas, so a BM-generated date can land on a real holiday and still miss the actual last trading session of the month.`,
  },
  {
    id: "qr-calendars-20260814-busday-count",
    module: "calendars",
    title: "Counting trading days with np.busday_count",
    difficulty: "warmup",
    question: `You need the number of trading days between a signal date and its 5-trading-day-later evaluation date, skipping weekends and a holiday calendar. Someone on the team just does (end - start).days. What's wrong, and what's the fix?`,
    thinking: `(end - start).days counts every calendar day in between, weekends and holidays included, so it silently overstates how many actual trading sessions elapsed. If you're using that number to annualize a return, size a lookback window, or check that exactly 5 sessions passed before evaluating a signal, you'll be systematically off by however many weekend days (and holidays) fall in the range -- worse the longer the window. np.busday_count(start, end, holidays=...) is built for exactly this: pass a weekmask (defaults to Mon-Fri) and an explicit holiday list, and it counts business days in the half-open interval [start, end). The fix isn't just "divide by 5/7" -- holidays vary by exchange and year, so an explicit holiday list (or a real trading-calendar library) is the only robust answer.`,
    answer: `(end - start).days counts calendar days, so it overcounts trading days by however many weekends (and holidays) fall in the window -- worse for longer spans. Use np.busday_count(start, end, holidays=[...]) which counts business days in a half-open interval and lets you pass an explicit holiday list or custom weekmask. For real exchange calendars (half-days, exchange-specific holidays) reach for a maintained trading calendar library instead of hand-rolling the holiday list.`,
    python: `import numpy as np
import pandas as pd

start = np.datetime64("2024-06-03")
end = np.datetime64("2024-06-14")

# trading days between two dates, excluding weekends and any listed holidays
holidays = ["2024-06-19"]   # e.g. Juneteenth -- outside this range, shown for the pattern
n_trading_days = np.busday_count(start, end, holidays=holidays)
print("trading days:", n_trading_days)   # 9

# the naive bug: counts every calendar day, weekends included
naive = (pd.Timestamp(end) - pd.Timestamp(start)).days
print("naive calendar days:", naive)     # 11 -- overcounts by the two weekend days`,
    trap: `Approximating trading days as calendar_days * 5/7 -- close on average over a full year, but wrong for any specific short window, and it ignores holidays entirely.`,
  },
  {
    id: "qr-calendars-20260815-custom-business-day",
    module: "calendars",
    title: "CustomBusinessDay: encoding an exchange's own holiday calendar",
    difficulty: "core",
    question: `You start covering LSE-listed stocks and build your date index with pd.bdate_range(start, end) -- the same call you've always used for US names. The resulting dates include UK bank holidays like the late-May and August bank holidays, where your vendor has no data at all. What's wrong with the calendar, and how do you fix it per-exchange?`,
    thinking: `bdate_range and the plain BDay offset only know Monday-through-Friday -- they have zero notion of holidays, US or otherwise, so "business day" there just means "not a weekend." That happened to look right for US equities only because someone (maybe you) was separately dropping NYSE holidays elsewhere, or never noticed the gap. Every exchange has its own holiday set, so the fix is CustomBusinessDay, which takes an explicit holidays list or a full pandas.tseries.holiday.AbstractHolidayCalendar with the exchange's actual rules. The real risk of skipping this isn't cosmetic: reindexing your data onto a calendar that includes a day the exchange was closed manufactures a phantom trading day, which then either shows a stale forward-filled price mislabeled as fresh, or a NaN in a spot the pipeline doesn't expect and silently forward-fills anyway.`,
    answer: `bdate_range only excludes weekends, not holidays, so it's wrong for any exchange whose holidays differ from what you've implicitly assumed. Use pd.tseries.offsets.CustomBusinessDay with an explicit holidays list (or a full AbstractHolidayCalendar subclass encoding the exchange's rules) per market, and build a separate calendar object for each exchange you cover -- a US calendar reused for LSE or TSE names will misplace trading days on both sides: showing phantom sessions on their holidays and missing real half-days like Christmas Eve.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay

# minimal: explicit holiday list per exchange
uk_holidays = pd.to_datetime([
    "2026-01-01", "2026-04-03", "2026-04-06",  # New Year, Good Fri, Easter Mon
    "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
])
lse_bday = CustomBusinessDay(holidays=uk_holidays)

lse_dates = pd.date_range("2026-05-20", "2026-06-01", freq=lse_bday)
# 2026-05-25 (bank holiday) is correctly excluded

# each exchange gets its OWN calendar object -- never reuse across markets
us_bday = pd.tseries.offsets.BDay()  # fine only if you separately drop NYSE holidays
nyse_dates = pd.bdate_range("2026-05-20", "2026-06-01")  # would wrongly include US Memorial Day too`,
    trap: `Using one global "business day" calendar (often implicitly the US one, since that's usually built first) across every market the desk trades. It silently misaligns non-US names on both their local holidays and yours, and the bug only surfaces as scattered stale-price or NaN incidents that look unrelated until someone maps them back to specific dates.`,
    followUp: `LSE also has occasional early closes (e.g., Christmas Eve) that aren't full holidays. Does CustomBusinessDay handle partial sessions, and if not, where does that logic have to live instead?`,
  },
  {
    id: "qr-calendars-20260816-time-based-rolling-window",
    module: "calendars",
    title: "Time-based rolling windows: rolling('30D') vs rolling(30)",
    difficulty: "warmup",
    question: `Your daily price panel has occasional missing trading days -- a holiday a vendor didn't flag, a listing that started mid-year. Should a 20-day momentum feature use df["close"].rolling(20) or df["close"].rolling("20D"), and what actually differs between them?`,
    thinking: `An integer window counts ROWS: rolling(20) always averages exactly the last 20 observations, no matter how many calendar days they happen to span. A string offset window counts elapsed TIME: rolling("20D") needs a sorted DatetimeIndex and averages whatever falls within the trailing 20 calendar days -- however many rows that is, shrinking right after a gap since fewer observations exist in that stretch. For ordinary equity momentum you almost always want the first behavior, because "20 trading days" is the economically meaningful lookback -- a fixed number of price observations -- not "20 calendar days" of a market that wasn't even open most of that span. The time-based window earns its keep in a different situation: aligning a sparse or irregularly-timed series (something that updates weekly, or a feed with real outages) onto elapsed time, where you genuinely want window membership to adapt to how much real time has passed rather than pretending sparse observations are adjacent trading-day bars.`,
    answer: `rolling(20) is a fixed-count window: exactly the last 20 rows, regardless of the calendar time they span. rolling("20D") is a time-based window: every row within the trailing 20 calendar days, whatever count that is -- it requires a sorted DatetimeIndex and shrinks around gaps. Use the integer window for trading-day momentum; reach for the offset string only when aligning sparse or irregular series onto elapsed real time.`,
    python: `import pandas as pd

idx = pd.to_datetime(
    ["2026-01-02", "2026-01-05", "2026-01-06",
     "2026-01-20", "2026-01-21", "2026-01-22"]
)
# a 2-week gap between Jan 6 and Jan 20 -- e.g. a trading halt
px = pd.Series([100, 101, 99, 102, 103, 104], index=idx)

# fixed-count window: always averages exactly 3 OBSERVATIONS, even
# though the 3rd window straddles a 2-week real-time gap
count_window = px.rolling(3).mean()

# time-based window: averages whatever falls in the trailing 3
# CALENDAR days -- right after the gap that's just 1 observation
time_window = px.rolling("3D").mean()

print(count_window.iloc[3])  # uses rows at Jan 5, 6, 20 -- always 3
print(time_window.iloc[3])   # only Jan 20 itself is within 3 days`,
    trap: `Using rolling("20D") on a MultiIndex panel (date, ticker) without first grouping by ticker. The time window slides across TICKERS too on a flat frame, silently blending unrelated names' observations near the boundary. Always groupby(level="ticker").rolling("20D"), never rolling("20D") on a mixed panel directly.`,
    followUp: `A field only updates weekly (e.g., short interest) but you need it on the daily grid. Would you reindex-then-ffill or use a time-based rolling on the raw irregular series -- and when does the difference actually matter?`,
  },
  {
    id: "qr-calendars-20260817-fiscal-year-anchored-offsets",
    module: "calendars",
    title: "Fiscal-year-anchored offsets: QS-JAN vs QS-APR for non-calendar fiscal years",
    difficulty: "warmup",
    question: `A company's fiscal year starts in April, not January (common for retailers and some Asian issuers). You need a series of that company's fiscal-quarter-start dates to align quarterly fundamentals data. What's wrong with just using pd.date_range(freq="QS"), and how do you fix it?`,
    thinking: `freq="QS" anchors quarter starts to the calendar year -- Jan, Apr, Jul, Oct -- which happens to be right for a calendar-year filer but silently wrong for anyone else. pandas' anchored offsets let you pick the anchor month directly: "QS-APR" means quarter starts anchored so the fiscal year begins in April, giving you Apr, Jul, Oct, Jan instead. This isn't cosmetic -- if you align a retailer's fundamentals using calendar quarter-starts, you'll bucket a print into the wrong fiscal quarter, and every fundamentals-driven feature computed off the wrong period boundary is a few weeks to a few months out of alignment relative to what actually happened. Always check the exchange/filing calendar for a name's actual fiscal year-end, not assume calendar-year.`,
    answer: `date_range(freq="QS") anchors to the calendar year, so it's silently wrong for fiscal years that don't start in January. Use the anchored variant, freq="QS-APR" (or the matching month), which shifts every quarter-start to align with the company's actual fiscal calendar -- getting this wrong misattributes fundamentals to the wrong fiscal quarter, offsetting every downstream feature by up to a quarter.`,
    python: `import pandas as pd

# WRONG for an April fiscal-year-start company: assumes calendar year
calendar_qtrs = pd.date_range("2025-01-01", periods=4, freq="QS")
# -> Jan, Apr, Jul, Oct 2025

# RIGHT: anchor the quarter-start offset to April
fiscal_qtrs = pd.date_range("2025-01-01", periods=4, freq="QS-APR")
# -> Apr, Jul, Oct 2025, Jan 2026 -- matches the company's actual FY

# same anchoring works for fiscal year-end too
fiscal_year_ends = pd.date_range("2025-01-01", periods=2, freq="A-MAR")
# -> fiscal years ending in March, e.g. many Japanese and UK filers`,
    trap: `Assuming every company in your universe shares one fiscal calendar. A US retailer, a Japanese conglomerate, and a UK bank in the same panel can each anchor differently -- you need the anchor month per issuer, not one global freq string for the whole universe.`,
    followUp: `How would you store this per-ticker instead of hardcoding one anchor? (Keep a fiscal_year_end_month column per ticker from the reference data vendor, and generate each name's own anchored date_range in a groupby rather than assuming one calendar for the universe.)`,
  },
  {
    id: "qr-calendars-20260818-weekmask-sun-thu",
    module: "calendars",
    title: "Custom weekmask: markets with a Sunday-Thursday trading week",
    difficulty: "warmup",
    question: `You're building a master calendar that includes Saudi Arabia's Tadawul exchange, which trades Sunday through Thursday, not Monday through Friday like US markets. If you reindex Tadawul prices onto a standard pd.bdate_range, what breaks, and how do you build a calendar that actually matches?`,
    thinking: `The default business-day frequency ("B") hardcodes Monday-Friday as the working week -- it's not derived from any actual exchange, it's just a US/Europe convention baked into the offset. Reindexing a Sunday-Thursday market onto a Monday-Friday grid means Friday and Saturday show up as spurious trading days (forward-filled with a stale Thursday close) while Sunday, an actual trading day with real new information, gets dropped from the index entirely -- exactly backwards. pandas' CustomBusinessDay offset takes a weekmask argument (a string like "Sun Mon Tue Wed Thu") that overrides which weekdays count as business days, so bdate_range with freq=CustomBusinessDay(weekmask=...) generates the correct grid. For a multi-region universe, this means the "master calendar" isn't one object -- each market segment needs its own weekmask, unioned together before you reindex anything cross-market.`,
    answer: `The default "B" frequency assumes a Monday-Friday week, which is wrong for Tadawul's Sunday-Thursday schedule -- reindexing onto it fabricates Friday/Saturday as stale trading days and silently drops real Sunday data. Use pandas.tseries.offsets.CustomBusinessDay with weekmask="Sun Mon Tue Wed Thu" to build a calendar that matches the actual exchange schedule, and for a multi-region universe, build each region's calendar separately with its own weekmask before unioning them.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay

# Tadawul trades Sun-Thu; default 'B' freq assumes Mon-Fri and is wrong here
tadawul_week = CustomBusinessDay(weekmask="Sun Mon Tue Wed Thu")

tadawul_days = pd.bdate_range("2026-08-16", "2026-08-27", freq=tadawul_week)
print(tadawul_days.day_name().tolist())
# ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday',
#  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']

# a desk's master calendar for a mixed US + Saudi universe: union, not intersect
us_days = pd.bdate_range("2026-08-16", "2026-08-27")   # default Mon-Fri
master = us_days.union(tadawul_days)`,
    trap: `Assuming weekmask alone is enough and forgetting the exchange's own holiday calendar on top of it -- CustomBusinessDay also takes a holidays= argument, and a Sunday-Thursday market still has its own Eid or National Day closures that a generic weekmask won't capture.`,
    followUp: `How would you handle a name that's cross-listed on both Tadawul and a US ADR line? (Build separate calendars per listing and align at the reconciliation step by explicit date mapping, not by assuming one shared trading calendar covers both.)`,
  },
  {
    id: "qr-calendars-20260819-rolling-closed",
    module: "calendars",
    title: "rolling(window, closed=...): the edge-inclusion trap",
    difficulty: "core",
    question: `You compute a trailing realized-volatility feature on irregular intraday timestamps with price.rolling("2D", closed="right").std() so it can run on ticks that don't land on a fixed grid. A colleague says closed="right" is dangerous here -- it might leak the current tick's own price into its own window, or worse, leak future ticks. Is that right, and what does closed actually control on a time-offset window?`,
    thinking: `For an offset-based rolling window (a string like "2D" instead of an integer row count), the two boundary timestamps are "now minus the offset" and "now," and closed decides which of those two get included. closed="right" -- the default -- includes the current row as the right boundary; closed="left" excludes it. Neither choice has anything to do with future leakage: offset windows are backward-looking by construction, full stop, regardless of closed -- a row after the current timestamp is never eligible under any setting. So the colleague's fear of future leakage is misplaced. The real design question is different: should this tick's own price be part of its own trailing stat (closed="right", correct when the current observation legitimately belongs in its own window) or should the window represent strictly-prior history (closed="left", useful when the current row is about to serve as a label in the same pipeline step and must not also sit inside its own feature)? Get that backwards and you've either double-used a data point across a feature/label pair, or needlessly starved the window of its most recent, most relevant observation while chasing a leakage risk that was never actually there.`,
    answer: `closed on a time-offset rolling window controls which of the two window-boundary timestamps -- the one an offset back and the current one -- are included, not whether future data leaks in; offset windows never include rows after the current timestamp regardless of closed. Default closed="right" includes the current row itself, correct when today's own observation legitimately belongs in its own trailing stat. Use closed="left" only when the current row is about to serve as a label in the same step and must not also appear inside its own feature window -- that's a feature/label overlap problem, not a look-ahead problem.`,
    python: `import pandas as pd

# irregular intraday ticks -- offset windows handle this; integer windows
# can't, since "last 20 rows" isn't "last 2 days" on uneven tick spacing
idx = pd.to_datetime([
    "2026-08-01 09:31", "2026-08-01 10:15", "2026-08-01 14:02",
    "2026-08-04 09:33", "2026-08-04 15:58",
])
px = pd.Series([101.0, 101.4, 100.9, 102.1, 101.8], index=idx)

# closed="right" (default): window [t - 2D, t] INCLUDES t itself --
# correct when this tick's own price belongs in its own trailing stat
vol_incl = px.rolling("2D", closed="right").std()

# closed="left": window [t - 2D, t) EXCLUDES t itself -- use only when t's
# price is about to be a LABEL and must not also sit inside its own feature
vol_excl = px.rolling("2D", closed="left").std()

# neither changes whether FUTURE rows leak in -- offset windows are always
# backward-looking from t; that protection is unconditional either way`,
    trap: `Reaching for closed="left" as a fix for "lookahead" when the real bug (or non-bug) was somewhere else. Offset rolling windows are backward-looking by construction -- future rows are never included under any closed setting -- so treating closed as a lookahead lever solves a problem that didn't exist, and can silently starve the window of its most recent, most informative observation for no benefit.`,
    followUp: `Your feature runs on daily bars on a clean calendar index instead of irregular intraday ticks. Does switching to an integer window, rolling(20), change any of this reasoning? (Mostly moot -- with a regular index there's no boundary-timestamp ambiguity for closed to resolve; the equivalent choice becomes simply whether to use rolling(20) as-is, which includes today, or shift the input by 1 first if the feature needs to represent "the prior 20 days" excluding today.)`,
  },
  {
    id: "qr-calendars-20260820-third-friday-quad-witching",
    module: "calendars",
    title: "Third-Friday-of-month arithmetic and quad witching",
    difficulty: "core",
    question: `Your options desk needs the exact date of each month's standard monthly expiration -- the third Friday of the month -- for all of 2026. They also flag that March, June, September, and December expirations ("quad witching") coincide with additional index-future and index-option expiries and reliably produce unusual volume. How do you compute "third Friday of month" vectorized for a whole calendar with no loop, and what data-quality implication does the quad-witching flag carry?`,
    thinking: `"Third Friday" is arithmetic on the calendar, not a fact worth hardcoding, since the exact date drifts every year depending on how the month starts -- reach for pandas' offset machinery rather than a per-year lookup table someone has to remember to update. Then separate the calendar fact from the data-quality implication, because that is the real interview point: volume and volatility both spike mechanically on these dates as expiring options get closed out, hedges get unwound, and futures roll -- a mechanical, calendar-driven cause, not new information. An outlier or bad-tick filter tuned on ordinary days will misclassify a legitimate quad-witching volume spike as an error, and in the other direction, an event study asking "does a big-volume day predict anything" gets contaminated if quad-witching days are mixed in with genuinely informative high-volume days, since the former have a known, recurring, non-informational cause.`,
    answer: `Compute it via pd.offsets.WeekOfMonth(week=2, weekday=4) applied to the first of each month -- week is zero-indexed so week=2 is the third occurrence, weekday=4 is Friday -- vectorized over a whole date range with no loop. Flag March, June, September, and December as quad-witching months explicitly: their expiration volume and volatility spikes are mechanical and recurring, not anomalies or fresh information, so any outlier filter or event study must either exclude these dates or treat them as a labeled regular event rather than either cleaning them away or trading them as if they were ordinary signal.`,
    python: `import pandas as pd

months = pd.date_range("2026-01-01", "2026-12-31", freq="MS")
third_friday = months + pd.offsets.WeekOfMonth(week=2, weekday=4)
# week=2 means the THIRD occurrence (0-indexed), weekday=4 is Friday

quad_witching_months = {3, 6, 9, 12}
is_quad = third_friday.month.isin(quad_witching_months)

expirations = pd.DataFrame({"expiration": third_friday, "quad_witching": is_quad})

# downstream: exclude or flag these dates before running an outlier filter
quad_dates = expirations.loc[expirations["quad_witching"], "expiration"]
# volume_flag = volume.index.isin(quad_dates)`,
    trap: `Hardcoding a fixed date range like "the third Friday always falls between the 15th and 21st" and picking a mid-range date, or worse, hand-maintaining one specific date per year in a lookup table that silently goes stale the moment nobody updates it for the next calendar year. WeekOfMonth computes it correctly forever with no maintenance.`,
    followUp: `Quad witching inflates a single day's volume dramatically. If your position-sizing rule caps size as a fraction of a rolling average-daily-volume window, what does an un-excluded quad-witching day do to sizing on the ordinary days right after it? (It inflates the trailing ADV estimate for as long as that day sits inside the rolling window, letting the sizer take oversized positions on genuinely ordinary days simply because a mechanical volume spike is still averaged into the denominator -- exclude witching-day volume from ADV windows used for position sizing.)`,
  },
  {
    id: "qr-calendars-20260821-roll-conventions",
    module: "calendars",
    title: "Roll conventions: modified following vs preceding for a holiday rebalance date",
    difficulty: "warmup",
    question: `Your strategy rebalances on the last calendar day of each month, but this year that date -- say June 30 -- falls on a Sunday, and June 29 is a Saturday. Your code just picks the nearest earlier trading day. A colleague asks whether you're using following, preceding, or modified following -- what's the difference, and why would picking the wrong one shift returns systematically?`,
    thinking: `Think of the target date as a nominal anchor that must be rolled onto a real trading day, and there is more than one legitimate rule for which direction to roll, each used by different corners of finance for different reasons. Following rolls forward to the next trading day after the anchor. Preceding rolls backward to the last trading day at or before the anchor -- what your code did by picking "nearest earlier". Modified following rolls forward like following, unless that forward roll would push the date into the next calendar month, in which case it rolls backward instead -- the convention used for most bond and swap coupon dates specifically so a month-end payment never leaks into next month's accrual period. For a monthly rebalance the choice determines whether you are trading with information available through the LAST session of the intended month (preceding) or the FIRST session of the next month (following) -- preceding is the safer point-in-time-correct default, since following can accidentally use the next month's opening price as if it were still this month's signal. Whichever you pick, apply it identically every month, because switching rules ad hoc based on convenience is how a rebalance calendar quietly encodes lookahead.`,
    answer: `Preceding rolls back to the last trading day at or before the anchor date; following rolls forward to the next one; modified following rolls forward unless that would cross into the next calendar month, in which case it falls back to preceding -- the standard for bond and swap coupons so a payment date never bleeds into the next accrual period. For a signal-driven monthly rebalance, preceding is usually the point-in-time-safe default, since following can silently pull in the next month's first session as if it still belonged to the intended month. The systematic risk either way is inconsistency: apply one rule uniformly, because switching between them month to month quietly injects both lookahead and calendar-timing noise.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay
from pandas.tseries.holiday import USFederalHolidayCalendar

cal = CustomBusinessDay(calendar=USFederalHolidayCalendar())
sessions = pd.bdate_range("2026-06-01", "2026-07-05", freq=cal)

def roll_preceding(anchor, sessions):
    # last trading day AT OR BEFORE the anchor -- never crosses into next month
    return sessions[sessions <= anchor].max()

def roll_following(anchor, sessions):
    # next trading day AT OR AFTER the anchor -- can cross into next month
    return sessions[sessions >= anchor].min()

def roll_modified_following(anchor, sessions):
    fwd = roll_following(anchor, sessions)
    return fwd if fwd.month == anchor.month else roll_preceding(anchor, sessions)

anchor = pd.Timestamp("2026-06-30")   # a Sunday this year
print(roll_preceding(anchor, sessions))          # Friday 2026-06-26
print(roll_following(anchor, sessions))          # Wednesday 2026-07-01 -- next month!
print(roll_modified_following(anchor, sessions)) # falls back to preceding: 2026-06-26`,
    trap: `Mixing conventions across the codebase without noticing -- the signal-generation step uses preceding (last real trading day of the month) while the execution step uses following (first available trading day), so the rebalance trades a session or two after the signal claims to have been formed, quietly reintroducing the exact lag ambiguity the point-in-time module is built to eliminate.`,
    followUp: `Your rebalance anchor is quarter-end for a slower strategy, and one quarter-end falls on New Year's Day, a holiday shared by essentially every global market. Does preceding still behave sensibly there? (Mechanically yes -- it just rolls back further, to December 31 or 30 -- but it is worth checking the rolled-back date isn't now unusually far from the intended anchor, since a multi-day holiday cluster can roll a quarter-end signal several sessions earlier than any other quarter that year, subtly changing how much information it had versus other quarters.)`,
  },
  {
    id: "qr-calendars-20260822-fx-day-rollover",
    module: "calendars",
    title: "FX/crypto trading-day boundary: the 5pm New York rollover",
    difficulty: "core",
    question: `You are building daily bars for a 24-hour FX pair (EURUSD) and naively bucket ticks by calendar date in UTC. A teammate says FX desks define the trading day as rolling over at 5pm New York time, not midnight UTC. Why does that convention exist, and what breaks if you ignore it?`,
    thinking: `The interbank FX market has no exchange and no official close, so the industry needed some anchor for "today" versus "tomorrow" -- 5pm New York was adopted because it roughly matches the handoff from the New York desk to Wellington and Sydney, the start of the next settlement day for spot FX, and it is what overnight swap points, rollover financing, and most vendor daily bars are keyed to. Bucket by UTC midnight instead and you split the New York afternoon session across two of your "days" relative to what every FX-native source means by today -- a rate move between 5pm and midnight New York time lands in your tomorrow's bar but in everyone else's today. That misalignment quietly breaks anything that has to agree with an external FX-native series: daily return comparisons, swap/rollover day-count, and any join against a broker's or vendor's official daily close.`,
    answer: `There is no exchange close in interbank FX, so the market settled on 5pm New York as the de facto rollover -- roughly the handoff to the next region's desk and the anchor for overnight swap/rollover financing -- and vendor daily bars are built around it. Bucketing by UTC midnight instead splits the New York afternoon across two of your days relative to every FX-native source, so your daily returns and swap-point day-counts silently disagree with brokers, vendors, and desks. Fix: shift timestamps to align with 5pm New York before bucketing into daily bars, not UTC midnight.`,
    python: `import pandas as pd

# ticks: irregular EURUSD prints with UTC timestamps
ticks = pd.DataFrame({
    "ts_utc": pd.to_datetime([
        "2026-08-21 20:00:00", "2026-08-21 21:30:00",   # before NY 5pm rollover
        "2026-08-21 22:15:00", "2026-08-22 02:00:00",   # after it -- "next" FX day
    ], utc=True),
    "price": [1.0850, 1.0852, 1.0855, 1.0849],
})

# WRONG: bucket on UTC midnight -- splits the NY afternoon at the wrong point
wrong_day = ticks["ts_utc"].dt.date

# RIGHT: shift by the UTC offset of 5pm New York, then take the date.
# tz_convert to NY first so the DST-aware offset is handled for you,
# then subtract 17 hours so 5pm NY becomes the new "midnight" for bucketing
ny_time = ticks["ts_utc"].dt.tz_convert("America/New_York")
fx_day = (ny_time - pd.Timedelta(hours=17)).dt.date

ticks["fx_day"] = fx_day
daily = ticks.groupby("fx_day")["price"].agg(["first", "last"])
# the 22:15 and 02:00 UTC ticks now land in the SAME fx trading day,
# matching how a desk or vendor would bucket the same ticks`,
    trap: `Hardcoding a single fixed UTC offset for "5pm New York" year-round. New York's own DST changes that offset twice a year (21:00 UTC in winter, 22:00 UTC in summer), so a fixed-offset rollover misbuckets an hour of ticks precisely in the weeks around each US DST transition -- tz_convert to America/New_York first so the DST adjustment is handled automatically rather than hand-maintained.`,
  },
  {
    id: "qr-calendars-20260823-period-vs-timestamp",
    module: "calendars",
    title: "pd.Period vs Timestamp: representing a reporting period unambiguously",
    difficulty: "core",
    question: `You store quarterly fundamentals with a single date column holding values like 2026-03-31, meant to mean "the quarter ending March 2026." You join that column against another company's fundamentals on exact date match to compare same-quarter figures. One company's fiscal quarter actually ends March 28, not March 31. What's the underlying design mistake, and how does pd.Period fix it?`,
    thinking: `A Timestamp is a single point in time -- comparing two Timestamps for equality asks "did these two things happen at literally the same instant," which is the wrong question when what you actually mean is "do these two labels refer to the same reporting period." Storing a reporting period as a bare Timestamp forces every consumer to guess that convention, and it silently breaks the moment two companies don't share the same fiscal quarter-end date -- an exact-date join then either misses a real match or, worse, matches two Timestamps that happen to coincide by coincidence rather than by fiscal meaning. pd.Period, by contrast, is a first-class span with an explicit frequency: pd.Period(2026-03-31, freq=Q) represents the whole quarter as a labeled bucket, not an instant, so two periods compare equal by fiscal quarter identity regardless of each company's specific quarter-end date, and asfreq/to_timestamp give you an explicit, intentional choice of which boundary (start or end) to materialize back into a point in time when you actually need one.`,
    answer: `The mistake is representing a reporting PERIOD with a data type built for a POINT IN TIME -- Timestamp equality tests "same instant," not "same fiscal quarter," so an exact-date join silently mismatches once two companies' quarter-end dates differ by even a few days. pd.Period(freq="Q") represents the span itself and compares by period identity, so two companies' Q1 2026 line up correctly regardless of their specific quarter-end date, and asfreq/to_timestamp then make explicit, deliberate choices about which boundary to convert back to a point in time when one is actually needed.`,
    python: `import pandas as pd

# two companies with DIFFERENT fiscal quarter-end dates, same fiscal quarter
company_a = pd.DataFrame({"ticker": ["A"], "quarter_end": pd.to_datetime(["2026-03-31"])})
company_b = pd.DataFrame({"ticker": ["B"], "quarter_end": pd.to_datetime(["2026-03-28"])})

# WRONG: exact-date join on raw Timestamps -- these never match, even
# though both rows mean "fiscal Q1 2026" to a human reading them
merged_wrong = company_a.merge(company_b, on="quarter_end", how="inner")
print(len(merged_wrong))   # 0 -- silently dropped, not an error

# RIGHT: convert each date to the PERIOD it falls in, then join on that
company_a["fq"] = company_a["quarter_end"].dt.to_period("Q")
company_b["fq"] = company_b["quarter_end"].dt.to_period("Q")
merged_right = company_a.merge(company_b, on="fq", how="inner", suffixes=("_a", "_b"))
print(merged_right[["ticker_a", "ticker_b", "fq"]])   # matches on fiscal-quarter identity

# materializing a Period back to a Timestamp is an explicit, deliberate choice
print(company_a["fq"].iloc[0].to_timestamp(how="end"))   # 2026-03-31 23:59:59.999999`,
    trap: `Assuming to_period("Q") always uses calendar quarters and forgetting a company can have a non-calendar fiscal year -- passing freq="Q-JAN" style anchored offsets (or resampling with the company's actual fiscal year-end month) is necessary once fiscal years don't align to the calendar, or periods will silently misalign exactly the way the original bare-Timestamp join did.`,
  },
  {
    id: "qr-calendars-20260824-week-ending-friday",
    module: "calendars",
    title: "Resampling to week-ending Friday: the label-vs-holiday off-by-one",
    difficulty: "core",
    question: `You compute weekly returns with close.resample("W-FRI").last().pct_change(). On a week where Friday is a market holiday, the resulting "Friday" bar's value turns out to equal Thursday's close -- but when you merge this weekly series onto a table indexed by actual trading dates, that row silently fails to match anything. What's going on, and how do you fix it?`,
    thinking: `Separate what .resample("W-FRI") groups from what it labels. It bins the data into calendar weeks ending on Friday and stamps every bin with that calendar Friday's date, regardless of whether trading actually happened that day. .last() then returns whichever price fell inside the bin -- Thursday's close, if Friday was a holiday and no row exists for it -- so you get a real, correct value attached to a date label that never traded. The bug only shows up downstream: an exact-date merge against a table of genuine trading dates finds nothing for that Friday, because it legitimately isn't in the trading calendar, and the row silently drops instead of raising. The fix is to stop treating a resample label as "the date the value came from" -- either derive weekly bins from the actual trading calendar so the label is always a real trading day, or join with merge_asof(direction="backward") so a calendar-Friday label still finds the nearest real trading date.`,
    answer: `resample("W-FRI") groups by calendar week and always labels the bin with that week's calendar Friday, whether or not the market was open that day; .last() then returns whatever price actually fell in the bin, which is Thursday's close on a holiday week. The label is a calendar boundary, not a promise that data exists on that exact date, so an exact-date merge against a real trading calendar silently fails to match on holiday weeks. Fix by deriving the weekly bin dates from your actual trading calendar, or replace the exact-date merge with merge_asof(direction="backward").`,
    python: `import pandas as pd

dates = pd.bdate_range("2026-08-03", "2026-08-14")
dates = dates[dates != pd.Timestamp("2026-08-07")]  # Friday Aug 7 is a holiday
closes = pd.Series(range(len(dates)), index=dates, dtype=float)

weekly = closes.resample("W-FRI").last()
# the Aug-7 bin is labeled 2026-08-07 (a calendar Friday) even though
# the value inside it is actually Thursday Aug 6's close -- the label
# is a calendar boundary, not evidence that date traded

trading_dates = pd.DataFrame({"traded": True}, index=dates)
exact_merge = weekly.to_frame("close").join(trading_dates)
# exact_merge.loc["2026-08-07", "traded"] is NaN -- that date never traded

fixed = pd.merge_asof(
    weekly.to_frame("close").reset_index(names="asof"),
    trading_dates.reset_index(names="date"),
    left_on="asof", right_on="date", direction="backward",
)
# now every weekly row resolves to the nearest REAL trading date at or before it`,
    trap: `Assuming a resample label always names a date on which the underlying data point actually occurred. Whenever the anchor date can fall on a non-trading day -- month-end, week-end, quarter-end frequencies near a holiday -- the label and the true observation date can quietly diverge.`,
    followUp: `The same fund also reports weekly NAV on the calendar Friday even during a full week-long market closure. What happens to your weekly bar in that case, and how would you detect a week with zero trading days rather than just a normal holiday week?`,
  },
  {
    id: "qr-calendars-20260825-non-nanosecond-datetime",
    module: "calendars",
    title: "Non-nanosecond datetime resolution and the 1677-2262 overflow",
    difficulty: "core",
    question: `You try to load a table of century-old delisted-company incorporation dates, and one row for a company founded in 1500 raises OutOfBoundsDatetime when pandas parses it. A teammate says "pandas dates just can't go that far back." What's actually going on, and how do you handle it?`,
    thinking: `Remember that a classic pandas Timestamp is backed by a 64-bit integer count of nanoseconds since the Unix epoch, and that integer only has enough range to represent dates from roughly April 1677 to April 2262 -- a date outside that window can't be expressed as a nanosecond count at all, so parsing raises rather than silently truncating, which is the safer failure mode. Since pandas 2.0, though, Timestamp and datetime64 columns support coarser resolutions too -- seconds, milliseconds, microseconds -- each trading precision for range, since fewer bits are needed per unit when you're not counting nanoseconds; a second-resolution column ranges over roughly 292 billion years, comfortably covering 1500. So the fix is telling pandas which resolution you actually need at read time rather than accepting the nanosecond default meant for high-frequency trade timestamps. Also flag the mixed-use risk: once one column in a pipeline sits at ns resolution and another at s resolution, arithmetic between them still works, but comparisons and merges deserve an explicit dtype check during a migration.`,
    answer: `Base pandas Timestamps store nanoseconds since epoch in a 64-bit integer, which bounds the representable range to roughly April 1677 through April 2262 -- a date from 1500 genuinely cannot be expressed in nanoseconds, so it raises rather than silently corrupting. Since pandas 2.0, datetime64 columns can be created at second, millisecond, or microsecond resolution instead of nanosecond, trading precision you don't need for far more range -- parse with a coarser unit, e.g. astype("datetime64[s]"), or request that dtype explicitly at read time. Reserve nanosecond resolution for genuinely high-frequency data like trade or quote timestamps, where you actually need it.`,
    python: `import pandas as pd

# nanosecond Timestamp range is bounded by a 64-bit ns counter to roughly
# April 1677 through April 2262 -- a founding date from 1500 is out of range
try:
    pd.Timestamp("1500-01-01")
except Exception as e:
    print(type(e).__name__)   # OutOfBoundsDatetime

# pandas >= 2.0: datetime64 supports coarser resolutions than nanosecond,
# each trading precision for a much wider representable range
s_seconds = pd.Series(["1500-01-01", "1850-06-01"]).astype("datetime64[s]")
print(s_seconds.dtype)   # datetime64[s] -- comfortably covers 1500

# reading a file: request the resolution you actually need, not the
# nanosecond default meant for trade/quote-level timestamps
df = pd.read_csv("incorporations.csv", parse_dates=["founded"])
df["founded"] = df["founded"].astype("datetime64[s]")

# mixing resolutions across columns still arithmetics fine, but always
# check dtype explicitly before merging or comparing across a migration
assert df["founded"].dtype == "datetime64[s]"`,
    trap: `Reaching for pd.Timestamp.min/max as static "the absolute floor and ceiling of dates in pandas," then hardcoding a filter against them. Those bounds are specific to nanosecond resolution; the moment a column is created at second or millisecond resolution the true representable range is enormously wider, so a filter written against the old ns-resolution bounds silently rejects perfectly valid dates.`,
    followUp: `A downstream join key ends up comparing a datetime64[ns] column against a datetime64[s] column from a newly migrated table. Does the comparison raise, silently coerce, or silently misbehave -- and how do you make the resolution mismatch visible before it reaches a merge?`,
  },
  {
    id: "qr-calendars-20260826-dst-rule-change-2007",
    module: "calendars",
    title: "Historical DST rule changes: why a hardcoded offset breaks on old dates",
    difficulty: "hard",
    question: `You're building a 20-year history of intraday bars for US equities. A junior engineer converts every local timestamp to UTC using a single hardcoded rule for when daylight saving applies (say, "DST from April through October"). The 2007 Energy Policy Act extended US daylight saving time by about four weeks starting that year. What breaks in this backtest, and how should timezone handling actually work across a rule change like this?`,
    thinking: `A hardcoded DST window bakes in ONE version of a rule that has actually changed over time -- the US moved its DST start/end dates in 2007, so a date in early April 2005 was standard time under the old rule but falls inside daylight time under the rule used from 2007 onward. Applying today's DST calendar (or any single hand-rolled one) to dates before the rule changed silently shifts those bars' UTC timestamps by an hour for exactly the weeks that used to sit on the other side of the boundary. This is precisely why timezone databases like IANA tzdata exist and ship as versioned data instead of a formula you reimplement yourself: each historical date needs to resolve against the rule that was actually in force then, and pandas' tz_localize does that correctly if you localize with a real IANA zone name (e.g. via zoneinfo) instead of a hardcoded window.`,
    answer: `A hardcoded DST window bakes in a single version of a rule that has actually changed -- the 2007 Energy Policy Act moved US DST to start about three weeks earlier and end about a week later, so dates inside that shifted range resolve to a different UTC time depending on whether the pre-2007 or post-2007 rule applies. Reimplementing "is it DST" with one hardcoded calendar gets pre-2007 history wrong by an hour for exactly those weeks. The fix is to localize with a real IANA tz name (America/New_York via zoneinfo or pytz) so each historical timestamp resolves against the rule that was actually in force on that date, not one formula applied retroactively.`,
    python: `import pandas as pd
from zoneinfo import ZoneInfo

# WRONG: hand-rolled "DST runs April through October" -- true post-2007, false before
def naive_is_dst(ts: pd.Timestamp) -> bool:
    return pd.Timestamp(ts.year, 4, 1) <= ts <= pd.Timestamp(ts.year, 10, 31)

dates = pd.to_datetime(["2005-04-02 09:30", "2008-04-02 09:30"])
hardcoded_utc = [d - pd.Timedelta(hours=(4 if naive_is_dst(d) else 5)) for d in dates]

# RIGHT: localize against the real IANA rule, which knows 2007 changed things
tz = ZoneInfo("America/New_York")
correct_utc = dates.tz_localize(tz).tz_convert("UTC")

for d, wrong, right in zip(dates, hardcoded_utc, correct_utc):
    print(d.date(), "hardcoded:", wrong.tz_localize(None), "correct:", right.tz_localize(None))
# 2005-04-02 sits before that year's actual DST start -- hardcoded gets it wrong`,
    trap: `Testing tz conversion only on recent dates, where the hardcoded DST window happens to match the current rule, and concluding the pipeline is correct -- the bug only shows up in the pre-2007 slice of a 20-year history, which is exactly the part least likely to get scrutinized in a quick sanity check.`,
    followUp: `Your calendar library needs a specific IANA tzdata version to resolve these old rules correctly, but the OS's system tzdata package is a year out of date. What could that cost you in practice, and how would you catch it before it corrupts a backtest?`,
  },
  {
    id: "qr-calendars-20260827-lunar-new-year-holidays",
    module: "calendars",
    title: "Lunar New Year and other non-fixed-date holidays breaking a hardcoded calendar",
    difficulty: "warmup",
    question: `Your Hong Kong equities pipeline hardcodes a list of market holiday dates, refreshed once a year by copy-pasting the exchange's holiday circular. Every January it needs manual updating or the pipeline silently misaligns. Why does this specific market break a "just hardcode the list" approach worse than, say, US equities, and what's the more robust fix?`,
    thinking: `The underlying difference is that some holidays are fixed to the Gregorian calendar (July 4th is always July 4th) while others are defined against a different calendar entirely -- Lunar New Year follows the lunisolar calendar and can land anywhere from late January to mid-February depending on the year, and ecclesiastical holidays like Good Friday move by their own lunar rule. A hardcoded list isn't wrong in principle, it's just labor: it must be regenerated every single year from an authoritative source, and if that regeneration step is a manual copy-paste, it will eventually be forgotten or transcribed wrong for one date. The robust fix isn't smarter code, it's removing the human from the yearly step -- source the calendar from a maintained package that ships exchange-specific holiday calendars, so the moving-holiday logic lives in a dependency updated on its own release cycle instead of your memory.`,
    answer: `Fixed-date holidays like July 4th never move, but lunisolar or ecclesiastical holidays -- Lunar New Year, Good Friday -- shift by weeks from year to year, so a hardcoded list needs perfect manual regeneration every single year or it silently drifts out of sync. The fix is to stop hand-maintaining it: pull the holiday calendar from a maintained package like pandas_market_calendars, which ships exchange-specific calendars (including HKEX) that get updated on the library's own release cycle instead of depending on someone remembering every January.`,
    python: `import pandas as pd
import pandas_market_calendars as mcal

hkex = mcal.get_calendar("HKEX")

# schedule already excludes ALL holidays for the requested range, moving
# or fixed -- no manual list to regenerate when Lunar New Year shifts
schedule = hkex.schedule(start_date="2026-01-01", end_date="2026-03-01")
trading_days = schedule.index

# a stale hardcoded list copied from last year's circular still marks
# LAST year's Lunar New Year date, which is now a real trading day
stale_hardcoded = pd.to_datetime(["2026-01-01", "2026-02-10"])
still_wrongly_marked = stale_hardcoded.intersection(trading_days)
print("stale entries that are actually trading days this year:", list(still_wrongly_marked))`,
    trap: `Assuming a holiday list that worked correctly last year will work correctly this year just because nothing in the code changed. The code is fine; the DATA embedded in it -- the specific dates -- has an expiration date built in for any market with lunisolar or ecclesiastical holidays, and nothing about running the pipeline will warn you it expired.`,
  },
  {
    id: "qr-calendars-20260828-calendar-library-vs-hardcoded",
    module: "calendars",
    title: "A hardcoded holiday list vs a maintained trading-calendar library",
    difficulty: "warmup",
    question: `A teammate builds a trading calendar for a backtest by hardcoding NYSE holidays as a python list of date strings, one year at a time. What breaks about this approach, and what would you use instead?`,
    thinking: `A hardcoded list is really a snapshot of a schedule that keeps changing: someone has to remember to append next year's dates before the backtest silently runs on a wrong session count, it never accounts for one-off closures that aren't on any regular calendar (a national day of mourning, a weather closure), and it doesn't scale once you need a second exchange with a different holiday set. A maintained library like pandas_market_calendars encodes each exchange's actual, officially sourced schedule -- including early closes like the day after Thanksgiving -- and gets updated by the maintainers as holidays are legislated or amended, the same way you wouldn't hand-roll your own leap-year logic when the standard library already gets it right.`,
    answer: `Use a maintained calendar library such as pandas_market_calendars, which encodes each exchange's real schedule, including early closes and one-off closures, and gets updated as holidays change -- for example Juneteenth becoming an NYSE holiday starting in 2022. A hardcoded list needs a human to remember to extend it every single year, and the failure mode is silent: the backtest just runs on the wrong session count with no error raised anywhere.`,
    python: `import pandas_market_calendars as mcal

nyse = mcal.get_calendar("NYSE")

# the library knows about regular holidays, early closes, AND one-off
# closures -- none of which a hand-maintained list would capture
schedule = nyse.schedule(start_date="2026-11-20", end_date="2026-11-30")
print(schedule.index)
# Nov 26 (Thanksgiving) is absent entirely; Nov 27 shows an early close
print(schedule.loc["2026-11-27"])  # market_close is 13:00, not 16:00

trading_days = nyse.valid_days(start_date="2026-01-01", end_date="2026-12-31")
print(len(trading_days))  # correct annual session count, no manual upkeep`,
    trap: `Not updating the hardcoded list for a mid-year addition or a one-off closure, so the backtest silently includes or excludes a session it shouldn't -- and because nothing raises an error, the wrong session count just quietly shifts every rolling-window feature and every day-count-based annualization by one day for the rest of history.`,
    followUp: `You now need a calendar that's the intersection of NYSE and Tokyo Stock Exchange trading days, for a cross-listed pair strategy. How would you build that from two separate calendar objects rather than hand-merging two holiday lists?`,
  },
  {
    id: "qr-calendars-20260829-busday-offset-roll",
    module: "calendars",
    title: "np.busday_offset's roll parameter: what happens when the anchor date is a holiday",
    difficulty: "core",
    question: `You need "the trading day exactly 3 business days after each rebalance announcement date," computed with np.busday_offset(dates, 3, roll="raise"). On one row the announcement date itself falls on a Saturday. What happens, and what roll value would you actually want in production?`,
    thinking: `busday_offset first has to resolve the anchor date to a valid business day before it can count offsets from it, and roll controls exactly that resolution step -- it does nothing to the counting itself. roll="raise", the default, is deliberately strict: it throws rather than silently guessing whether a non-business-day anchor should roll forward or back, which is the right default for catching upstream data bugs (a bad date should never enter a calendar pipeline uncorrected). In production you almost always want an explicit choice instead -- "forward" rolls the invalid anchor to the next business day before counting, "backward" to the previous one -- and the choice matters economically: rolling a Saturday announcement forward to Monday changes which day you start counting 3 business days from versus rolling back to Friday.`,
    answer: `busday_offset(dates, 3, roll="raise") throws a ValueError the moment it hits a non-business-day anchor -- it refuses to guess. In production you'd pick roll="forward" (treat a weekend announcement as if it landed on the next business day) or roll="backward" explicitly, because which one you choose shifts every subsequent date computed off that anchor, and letting the default raise is actually the right way to catch a bad announcement date rather than silently misdating it.`,
    python: `import numpy as np

announcement_dates = np.array(["2026-08-29", "2026-08-31"], dtype="datetime64[D]")
# 2026-08-29 is a trading day; 2026-08-31 is a Saturday

try:
    np.busday_offset(announcement_dates, 3, roll="raise")
except ValueError as exc:
    print("raise caught a bad anchor:", exc)

# forward: treat the Saturday as if it were the following Monday, then count 3 days
forward = np.busday_offset(announcement_dates, 3, roll="forward")
print("roll=forward:", forward)

# backward: treat the Saturday as if it were the preceding Friday, then count 3 days
backward = np.busday_offset(announcement_dates, 3, roll="backward")
print("roll=backward:", backward)
# forward and backward disagree on the second date -- the choice is not cosmetic`,
    trap: `Assuming roll only matters for weekends and picking "forward" without checking it against how the business logic actually defines an announcement made "on" a holiday -- if the exchange convention is that a holiday announcement is effective the prior session, roll="forward" silently produces a date one business day later than the convention intends.`,
    followUp: `Now you need the same computation but skipping exchange holidays too, not just weekends. What has to change about the busdaycal argument, and does the roll behavior at a holiday differ from its behavior at a weekend?`,
  },
  {
    id: "qr-calendars-20260830-normalize-merge-trap",
    module: "calendars",
    title: "The normalize() trap when merging date-only data onto timestamped data",
    difficulty: "warmup",
    question: `You have daily closes indexed by pd.Timestamp("2026-08-14") (implicitly midnight) and a second dataframe of macro releases whose date column was parsed from a CSV as pd.Timestamp("2026-08-14 08:30:00") -- release time included. You merge on that column and get almost no matches, even though both cover the same days. What happened, and what's the one-line fix?`,
    thinking: `pd.Timestamp is a full datetime under the hood, and midnight is just one specific value of the time component, not a special "date-only" marker -- so 2026-08-14 00:00:00 and 2026-08-14 08:30:00 are simply two different timestamps as far as an exact-match merge is concerned, even though a human reading both columns sees "the same day." A plain merge (not merge_asof) requires bit-for-bit equal keys, so every row with a nonzero time-of-day silently fails to match and gets dropped or NaN-filled depending on join type -- no error, just a mysteriously empty result. The fix is to normalize both sides onto a common representation before joining: either .dt.normalize() to zero out the time component and keep a Timestamp, or .dt.date to convert to a date-only object, applied consistently to both frames' join keys. The lesson generalizes: whenever a merge is silently producing far fewer matches than expected, printing the dtype AND a few raw values of both join keys is the fastest diagnostic, because pandas' default display often hides the nonzero time component that's actually breaking the match.`,
    answer: `A pd.Timestamp with a time-of-day of 08:30 is a different value from midnight on the same calendar date, so an exact-key merge treats them as non-matching keys even though both represent "August 14th" to a human. Fix by normalizing both join keys onto a shared representation before merging -- df["date"].dt.normalize() to zero out the time component (staying a Timestamp) or .dt.date to drop to a plain date -- applied to both sides consistently, not just one.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2026-08-13", "2026-08-14", "2026-08-17"]),  # midnight
    "close": [190.1, 191.4, 189.9],
})
releases = pd.DataFrame({
    # parsed straight from a CSV that includes a release timestamp
    "date": pd.to_datetime(["2026-08-14 08:30:00", "2026-08-17 08:30:00"]),
    "cpi_surprise": [0.1, -0.2],
})

# WRONG: exact-key merge on mismatched time-of-day -- both rows fail to match
bad = prices.merge(releases, on="date", how="left")
print(bad["cpi_surprise"].isna().sum())   # 2 -- neither row matched, silently

# RIGHT: normalize the timestamped side down to midnight before merging
releases_fixed = releases.assign(date=releases["date"].dt.normalize())
good = prices.merge(releases_fixed, on="date", how="left")
print(good["cpi_surprise"].isna().sum())  # 1 -- only the genuinely missing day

# diagnostic habit: when a merge under-matches, print raw values, not just
# the (often time-truncated) default display
print(releases["date"].iloc[0], releases["date"].iloc[0].time())`,
    trap: `Trusting the default DataFrame print/repr to reveal the bug. pandas often displays a Timestamp column without showing 00:00:00 explicitly, so eyeballing both frames' date columns side by side can look identical even when one secretly carries a nonzero time component.`,
    followUp: `Instead of a plain merge, you switch to pd.merge_asof with direction="backward" and no tolerance. Does that "fix" the mismatch, and what silently different join is it actually performing compared to normalizing first? (It stops dropping rows but changes the join semantics entirely -- from a same-day match to a most-recent-release-at-or-before match, which can also pull in a release from a prior day if none exists that day.)`,
  },
  {
    id: "qr-calendars-20260831-tz-localize-ambiguous-nonexistent",
    module: "calendars",
    title: "tz_localize's ambiguous and nonexistent parameters: DST transition edge cases",
    difficulty: "hard",
    question: `You tz_localize a timestamp index of intraday trade timestamps to America/New_York. Twice a year this raises -- once with an AmbiguousTimeError, once with a NonExistentTimeError. What's actually happening at each transition, and how do you handle it without silently corrupting timestamps?`,
    thinking: `Fall-back (November) sets clocks back an hour, so the wall-clock hour 1:00-2:00am happens TWICE in one calendar day -- once still in EDT, once in EST. A naive timestamp of 1:30am doesn't say which occurrence it meant, hence ambiguous. Spring-forward (March) sets clocks forward an hour, so the wall-clock hour 2:00-3:00am never happens at all -- clocks jump straight from 1:59:59 to 3:00:00 -- so localizing 2:30am points at a local time that never existed, hence nonexistent. US equities are closed at those hours so this rarely bites daily bars, but it's a live trap for FX, crypto, and international intraday data, or for any pipeline that shifts UTC timestamps into local time by hand. tz_localize exposes ambiguous= and nonexistent= to resolve both explicitly rather than silently guessing.`,
    answer: `Fall-back (November) creates one wall-clock hour that occurs twice -- ambiguous which UTC offset a naive timestamp meant. Spring-forward (March) skips an hour entirely -- nonexistent, no valid local time exists there. tz_localize exposes ambiguous= and nonexistent= to resolve both explicitly (infer, NaT, shift_forward/backward, or an explicit boolean mask) instead of silently guessing. The simplest fix for a data pipeline: store everything in UTC internally and only tz_convert to local time for display.`,
    python: `import pandas as pd

idx = pd.DatetimeIndex(["2026-11-01 01:30:00"])   # fall-back: 1-2am occurs TWICE

# ambiguous: which occurrence (EDT or EST) did this naive timestamp mean?
try:
    idx.tz_localize("America/New_York")
except Exception as e:
    print(type(e).__name__)   # AmbiguousTimeError

# resolve explicitly instead of guessing -- here, mark it NaT so the
# pipeline flags it for review rather than silently picking a side
resolved = idx.tz_localize("America/New_York", ambiguous="NaT")
print(resolved)

spring = pd.DatetimeIndex(["2026-03-08 02:30:00"])   # spring-forward: 2-3am never happens
spring_resolved = spring.tz_localize(
    "America/New_York", nonexistent="shift_forward"   # bump to the next valid wall time
)
print(spring_resolved)

# the real fix for a pipeline: never localize naive local times at all --
# store everything in UTC from ingestion and only tz_convert for display
utc_ts = pd.Timestamp("2026-11-01 05:30:00", tz="UTC")
print(utc_ts.tz_convert("America/New_York"))   # no ambiguity possible in UTC`,
    trap: `Catching the exception and wrapping localization in a bare try/except that drops the row or defaults to a guess. That silently drops or mislabels real data instead of resolving the specific offset with ambiguous=/nonexistent=, and the failure mode (a missing or shifted hour) is invisible unless someone audits row counts around DST dates.`,
    followUp: `If your vendor timestamps are already delivered in UTC and you only tz_convert for a display layer, do you ever actually hit these errors in the pipeline itself? (No -- you never localize a naive index, only convert an already-aware one, which is exactly why storing everything as UTC upstream is the real fix, not just handling the exception better downstream.)`,
  },
  {
    id: "qr-calendars-20260901-bdate-vs-exchange-calendar",
    module: "calendars",
    title: "date_range(freq='B') vs a real exchange calendar: business days aren't trading days",
    difficulty: "warmup",
    question: `A teammate builds their master date index with pd.date_range(start, end, freq="B") and calls it the trading calendar. What's wrong with that, and what would you use instead?`,
    thinking: `freq="B" only encodes "Monday through Friday" -- it has no idea that July 4th, Thanksgiving, or Christmas are exchange holidays, so it will happily generate a business day for every one of them. Using it as the master index means every holiday silently becomes a phantom trading day: a forward-filled price sits there looking like a fresh quote, a return computed against it is a spurious zero (or worse, a real gap gets misattributed to the wrong number of elapsed days), and any join against genuine trading-day data creates rows with no matching data behind them. The fix is a real trading calendar -- either a maintained library that encodes each exchange's actual holiday schedule and early closes, or at minimum np.busday_offset/CustomBusinessDay fed an explicit holiday list. The distinction matters most exactly around holidays, which is also when data quality tends to be worst, so it is a bug that hides until you happen to inspect the right week.`,
    answer: `freq="B" only knows Monday-through-Friday; it has no concept of exchange holidays, so Thanksgiving, Christmas, and July 4th all show up as phantom trading days in the index. Any forward-fill or return computation against that index treats a holiday as a real session. Use a real trading calendar instead -- a maintained library encoding each exchange's actual holidays and early closes, or CustomBusinessDay with an explicit holiday list -- so the master index only contains days the exchange was actually open.`,
    python: `import pandas as pd
import numpy as np

# freq="B" is Mon-Fri only -- it does not know 2024-07-04 is a holiday
naive_index = pd.bdate_range("2024-07-01", "2024-07-08")
print(naive_index)   # includes 2024-07-04, a real NYSE holiday

# CustomBusinessDay with an explicit holiday list fixes it without
# pulling in a full calendar library
holidays = ["2024-07-04"]
trading_day = pd.offsets.CustomBusinessDay(holidays=holidays)
real_index = pd.bdate_range("2024-07-01", "2024-07-08", freq=trading_day)
print(real_index)    # skips 2024-07-04

# the symptom in practice: forward-filling a price series onto the naive
# index manufactures a "quote" on a day the exchange was closed
prices = pd.Series([100.0, 101.0], index=pd.to_datetime(["2024-07-02", "2024-07-05"]))
phantom = prices.reindex(naive_index).ffill()
print(phantom.loc["2024-07-04"])   # 100.0 -- a price that was never actually quoted`,
    trap: `Assuming freq="B" is "close enough" because most months have no holidays. It silently corrupts exactly the days around long weekends and year-end, which are also disproportionately likely to have real volatility or corporate actions worth getting right.`,
  },
  {
    id: "qr-calendars-20260902-floor-ceil-round-timestamps",
    module: "calendars",
    title: "Bucketing microsecond timestamps into fixed bars: floor vs round vs ceil",
    difficulty: "warmup",
    question: `You have raw trade timestamps with microsecond precision and need to bucket them into 1-minute OHLCV bars. What's the idiomatic pandas way to get each trade's bar boundary, and does it matter whether you floor, round, or ceil?`,
    thinking: `dt.floor, dt.round, and dt.ceil all snap a timestamp to the nearest multiple of a given frequency, but they disagree at the boundary in a way that matters for bar construction. floor('1min') always truncates DOWN to the bar's start -- a trade at 09:30:47.9 belongs to the 09:30 bar, matching the usual bar-start-timestamp convention. round('1min') can push a trade sitting past the midpoint of its minute UP into the next bar's label, which silently disagrees with floor for roughly half of all trades and breaks consistency if some other part of the pipeline assumes bar-start labeling. ceil is the mirror image, useful only if bars are labeled by their close instead. All three are fully vectorized over a Series, so there's no performance reason to reach for a manual integer-division trick.`,
    answer: `Use trades['ts'].dt.floor('1min') to get each trade's bar-start timestamp -- it always truncates down, so a trade any time during a minute is grouped consistently with that minute's bar. round('1min') is the wrong choice here: it can push late-in-minute trades into the next bar, disagreeing with floor for about half the data and breaking whatever labeling convention (bar-open vs bar-close) the rest of the pipeline assumes.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime([
        "2026-09-02 09:30:00.125",
        "2026-09-02 09:30:47.900",
        "2026-09-02 09:31:00.001",
        "2026-09-02 09:31:59.999",
    ]),
    "price": [100.0, 100.05, 100.10, 100.02],
    "size": [200, 150, 300, 100],
})

# floor() truncates each timestamp DOWN to the start of its 1-minute bucket --
# a trade at 09:30:47.9 belongs to the 09:30:00 bar, not the 09:31:00 bar
trades["bar_start"] = trades["ts"].dt.floor("1min")

bars = trades.groupby("bar_start").agg(
    open=("price", "first"),
    high=("price", "max"),
    low=("price", "min"),
    close=("price", "last"),
    volume=("size", "sum"),
)
print(bars)`,
    trap: `Using .dt.round() out of habit because it "sounds" like the safer default. It silently reassigns roughly half of all trades to the wrong bar relative to a bar-start convention, and the bug only shows up as slightly-off OHLC values rather than a crash -- easy to miss in a spot check, costly in a backtest that's sensitive to intra-bar timing.`,
  },
  {
    id: "qr-calendars-20260903-timestamp-unit-mismatch",
    module: "calendars",
    title: "Merging two vendor feeds with mismatched timestamp units (ms vs ns)",
    difficulty: "core",
    question: `You're merging a trades feed from vendor A, whose timestamp column is int64 nanoseconds since epoch, with a quotes feed from vendor B, whose timestamp column is int64 milliseconds since epoch. A naive merge_asof on the raw integer columns runs without error, but every matched quote looks wrong. What happened, and how do you fix it?`,
    thinking: `merge_asof compares raw numeric values, and int64 nanoseconds vs int64 milliseconds differ by a factor of a million -- so a trade timestamp and a quote timestamp that both look like large, plausible int64s actually represent wildly different moments in time, and the backward-nearest match picks whatever row happens to fall closest under that garbled numeric ordering. Nothing raises an error, because both columns are perfectly valid int64s from merge_asof's point of view; it has no way to know they mean different things. The fix isn't a fudge factor, it's converting both columns to actual datetime64 dtype with pd.to_datetime(col, unit=...) so the unit is explicit and correct, and only then handing them to merge_asof, which now compares real elapsed time instead of incompatible raw integers. The general lesson: whenever two data sources get joined on a nominally-comparable numeric timestamp column, check the units match before trusting the join, not after seeing implausible results.`,
    answer: `The raw integer columns are in different units, so merge_asof compares milliseconds against nanoseconds as if they were the same scale, silently matching each trade to a wrong quote without ever erroring. Convert both to true datetime64 first -- pd.to_datetime(ns_col, unit="ns") and pd.to_datetime(ms_col, unit="ms") -- before merging, so merge_asof compares actual timestamps instead of incompatible raw integers.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts_ns": [1_700_000_000_123_456_789, 1_700_000_000_456_789_012],  # int64 nanoseconds
    "price": [101.5, 101.6],
})
quotes = pd.DataFrame({
    "ts_ms": [1_700_000_000_100, 1_700_000_000_400],  # int64 milliseconds
    "bid": [101.4, 101.5],
    "ask": [101.6, 101.7],
})

# converting with the correct unit= makes both columns true datetime64,
# so the join compares real elapsed time instead of raw, incompatible integers
trades["ts"] = pd.to_datetime(trades["ts_ns"], unit="ns")
quotes["ts"] = pd.to_datetime(quotes["ts_ms"], unit="ms")

merged = pd.merge_asof(
    trades.sort_values("ts"), quotes.sort_values("ts"),
    on="ts", direction="backward",
)
print(merged[["ts", "price", "bid", "ask"]])`,
    trap: `Trusting merge_asof's silence -- it never raises on a unit mismatch, since both columns are valid int64s from its point of view. The bug only surfaces as spreads or fill prices that look implausible, which is easy to blame on bad data rather than a units bug, especially when the mismatch is consistent enough to still produce a monotonically-sorted merge.`,
    followUp: `How would you catch this kind of unit mismatch automatically rather than eyeballing the merged output? (Sanity-check the converted datetime ranges against an expected wall-clock window right after conversion, e.g. assert the min/max fall within the trading session you expect, so a units bug shows up as an assertion failure right after conversion, not as a subtly wrong join three steps later.)`,
  },
  {
    id: "qr-calendars-20260904-fiscal-year-resample",
    module: "calendars",
    title: "Fiscal year vs calendar year: resampling on a non-standard fiscal year end",
    difficulty: "hard",
    question: `A company's fiscal year ends June 30, not December 31 -- plenty of retailers and several large caps report this way. You need to resample its quarterly fundamentals into fiscal-year buckets to compute year-over-year growth. Using pandas' default resample("YE") would bucket by calendar year instead. How do you resample correctly on a custom fiscal year end, and why does getting this wrong quietly corrupt YoY comparisons?`,
    thinking: `Pandas' resample and Period machinery aren't limited to calendar-year boundaries -- the frequency alias "YE-JUN" tells resample to anchor each year-end bucket at June 30 instead of December 31, and "QE-JUN" does the same for fiscal quarters. Get this wrong and it's not an error, it's silently wrong buckets: a naive calendar-year resample on a June-fiscal-year company splits its FY2026 (Jul 2025-Jun 2026) across two calendar-year buckets, so a YoY comparison ends up averaging together data from two different fiscal years and mislabeling which "year" a quarter belongs to. It gets worse across a universe of companies with different fiscal year ends -- comparing "this quarter" cross-sectionally only makes sense if you're comparing genuinely same-period fiscal quarters, not whatever the calendar happens to call Q1.`,
    answer: `Anchor the resample frequency to the company's actual fiscal year-end month using pandas' offset alias, e.g. df.resample("QE-JUN") for a June fiscal year end, rather than the default calendar-year "QE"/"YE". Getting this wrong doesn't error -- it silently splits a single fiscal year across two calendar-year buckets, corrupting any YoY or QoQ growth calculation built on top of it.`,
    python: `import pandas as pd
import numpy as np

# quarterly EPS for a company with a June 30 fiscal year end (e.g. many retailers)
dates = pd.date_range("2024-09-30", periods=8, freq="QE-JUN")  # fiscal quarter ends
eps = pd.Series(np.linspace(1.0, 2.4, 8), index=dates, name="eps")
print(eps)

# WRONG: default "YE" resample anchors to Dec 31, splitting each fiscal
# year (Jul-Jun) across two calendar-year buckets
wrong_fy = eps.resample("YE").sum()
print(wrong_fy)   # each bucket mixes two different fiscal years' quarters

# RIGHT: anchor the annual bucket to the same June fiscal year end
right_fy = eps.resample("YE-JUN").sum()
print(right_fy)   # each bucket is exactly FY Jul-Jun, ready for a clean YoY diff

yoy_growth = right_fy.pct_change()
print(yoy_growth)`,
    trap: `Assuming "quarterly data" is safe to resample with the default "QE" because it's "already quarterly" -- if the source quarters are already fiscal quarters (period-end dates like Sep 30/Dec 31/Mar 31/Jun 30 for a June FY), resample("QE") still relabels them onto calendar quarter boundaries during any aggregation across a mixed-FY universe, scrambling which company's Q1 lines up with which.`,
    followUp: `How would you compute a cross-sectional YoY growth ranking across a universe where some companies report on calendar year and others on staggered fiscal years? (Convert every company's series to a common "fiscal quarters since IPO"-style relative index, or explicitly label each row with its own reported fiscal period from the filing rather than inferring one from the calendar, then rank within the same relative fiscal offset instead of the same calendar date.)`,
  },
  {
    id: "qr-calendars-20260905-weekly-cot-onto-daily",
    module: "calendars",
    title: "Aligning a weekly-reported series onto a daily trading calendar",
    difficulty: "core",
    question: `The CFTC's Commitment of Traders (COT) report is published once a week, as of every Tuesday's close, but you want to use it as a daily feature in a panel that trades every business day. How do you get a weekly-frequency series correctly onto a daily calendar without introducing lookahead?`,
    thinking: `Two mistakes are common here and both are lookahead in disguise. First, naively reindexing the weekly series onto daily dates and forward-filling from the Tuesday label itself assumes the report is usable the moment it's dated, but COT data isn't published until the following Friday afternoon -- so any daily row between Tuesday and Friday that already sees the Tuesday number is reading data from the future relative to when it actually existed. Second, resampling with a plain .asfreq('D') without ffill just produces NaN on every non-Tuesday, which isn't useful as a daily feature at all. The right approach is to reindex on the report's actual publish date, not its as-of date, then forward-fill from there -- every daily row before the true publish timestamp stays NaN or holds the prior week's already-public number, and only rows on or after the Friday release pick up the new value. This publish-date-vs-as-of-date gap is exactly the discipline that generalizes to any periodically-reported series (COT, CFTC swaps data, ADP employment) joining a daily panel.`,
    answer: `Reindex and forward-fill using the report's actual publish timestamp, not its as-of (period-end) date -- COT is dated for Tuesday but not released until Friday, so a daily row between Tuesday and Friday must still see last week's number. Set the index to publish date, reindex onto the daily calendar, and ffill from there; that keeps every daily row using only data that was actually public on that day.`,
    python: `import pandas as pd

# COT report: as-of Tuesday, but not actually published until the following Friday
cot = pd.DataFrame({
    "as_of_date": pd.to_datetime(["2026-01-06", "2026-01-13"]),      # Tuesdays
    "publish_date": pd.to_datetime(["2026-01-09", "2026-01-16"]),    # following Fridays
    "net_spec_position": [12_400, 15_100],
})

daily_calendar = pd.date_range("2026-01-05", "2026-01-20", freq="B")

# index on publish_date -- that's the date the number actually became knowable,
# not the as_of_date the report happens to be labeled with
cot_indexed = cot.set_index("publish_date")["net_spec_position"]
daily_feature = cot_indexed.reindex(daily_calendar).ffill()
print(daily_feature)
# every business day from 01-05 through 01-08 is NaN (nothing published yet);
# 01-09 through 01-15 holds the Jan-6-as-of number; 01-16 onward holds the next one`,
    trap: `Reindexing on as_of_date and forward-filling from there instead of publish_date -- it looks identical in the steady state (both eventually settle on the same ffilled values) but shifts every value 3 calendar days earlier than it was actually knowable, silently handing every Wednesday-Thursday row of a backtest data it wouldn't have had in real time.`,
    followUp: `What if the vendor's timestamp only records as_of_date and you don't have the true publish date on file? (Hardcode the known fixed reporting lag as an explicit shift -- e.g. add the standard 3-day COT release lag to as_of_date -- rather than treating as_of_date as usable immediately; document the assumption since a lag change or holiday-shifted release will silently break it.)`,
  },
  {
    id: "qr-calendars-20260906-dst-ambiguous-nonexistent",
    module: "calendars",
    title: "DST transitions: ambiguous and nonexistent local timestamps in tz_localize",
    difficulty: "hard",
    question: `You localize a column of naive US market-hours timestamps to America/New_York with tz_localize, and the job crashes twice a year -- once in spring, once in fall -- with errors about ambiguous or nonexistent times. What's actually going on, and how do you make the localization robust?`,
    thinking: `Daylight saving transitions create two distinct local-time pathologies that tz_localize refuses to silently guess through. In fall, clocks go back one hour, so a local time like 1:30 AM occurs TWICE in the same calendar day -- once before the fallback and once after -- so "1:30 AM Nov 1" alone doesn't say which UTC instant it means: that's ambiguous. In spring, clocks jump forward, so a time like 2:30 AM never happens at all that day -- that's nonexistent, a local timestamp with no corresponding UTC instant. pandas raises by default rather than picking one arbitrarily, because a silent wrong guess would corrupt exactly the intraday timestamps right around those two specific days a year. The fix is deciding a policy per case: ambiguous="infer" resolves the repeated hour using surrounding transition order when timestamps are monotonically increasing, and nonexistent="shift_forward" moves a missing instant to the next valid one since it genuinely never occurred. The more durable habit for market data specifically is storing and computing everything in UTC internally, converting to local time only for display, which sidesteps both pathologies for any actual computation.`,
    answer: `Fall-back creates ambiguous local times (e.g. 1:30 AM occurs twice) and spring-forward creates nonexistent ones (e.g. 2:30 AM never occurs) -- tz_localize raises on both by default rather than guessing wrong on exactly the two days a year this matters most. Handle it explicitly: ambiguous="infer" (or an explicit True/False/NaT) for the repeated hour, nonexistent="shift_forward" (or "NaT") for the missing hour. The more robust long-term fix is storing and computing everything in UTC, converting to local time only for display.`,
    python: `import pandas as pd

naive = pd.Series(pd.to_datetime([
    "2026-11-01 01:30:00",   # falls in the repeated hour on fall-back day
    "2026-03-08 02:30:00",   # never happens on spring-forward day
]))

# WRONG habit: tz_localize with no policy raises on both rows above
# naive.dt.tz_localize("America/New_York")  # AmbiguousTimeError / NonExistentTimeError

# RIGHT: state an explicit policy for each pathology instead of hoping it never hits
localized = naive.dt.tz_localize(
    "America/New_York",
    ambiguous="infer",            # uses surrounding order to pick pre- or post-transition
    nonexistent="shift_forward",  # the instant didn't exist -- shift to the next valid one
)
print(localized)

# the durable fix: keep a UTC column as the source of truth, convert to local
# only for display -- this sidesteps ambiguous/nonexistent entirely for
# anything computed downstream, since UTC has no DST transitions at all
utc_source = pd.to_datetime(["2026-11-01 05:30:00"], utc=True)
print(utc_source.tz_convert("America/New_York"))`,
    trap: `Reaching for ambiguous="NaT" or a bare try/except around tz_localize just to make the crash go away, without deciding what should actually happen to that row. Silently turning a real trade timestamp into NaT drops it from every downstream time-indexed computation with no record of why, right on two of the most microstructure-sensitive days of the year.`,
    followUp: `If two vendors' feeds handle the fall-back hour differently -- one repeats local time honestly, one silently skips straight to the next hour to avoid the ambiguity -- how would you detect that mismatch in a reconciliation job? (Compare each feed's row count and elapsed wall-clock span for that specific hour against a UTC-timestamped reference feed; a feed that skipped the repeated hour will show exactly one hour "missing" only on that one day of the year, which a plain daily row-count check averaged over the year would never surface.)`,
  },
  {
    id: "qr-calendars-20260907-intraday-auction-window-mask",
    module: "calendars",
    title: "Flagging opening and closing auction prints with a time-of-day mask",
    difficulty: "core",
    question: `You have a DataFrame of intraday trade timestamps (tz-aware, America/New_York) for a US equity and want to exclude the opening auction (9:30:00 exact) and closing auction (16:00:00 exact) prints before computing continuous-session VWAP, since auction prints can have outsized size and a different price-formation process. How do you build that mask correctly, and what's the subtlety with using .dt.time?`,
    thinking: `The natural instinct is comparing df["ts"].dt.time against datetime.time(9, 30) and datetime.time(16, 0), and that's directionally right, but two things trip people up. First, .dt.time strips the timezone and just gives wall-clock time in whatever tz the Series is currently in -- if the Series got tz_converted to UTC upstream at some point in the pipeline, the same comparison silently checks against the wrong wall-clock hour entirely, since 9:30 ET isn't 9:30 UTC. Second, auction prints don't always land on the exact microsecond of 9:30:00.000000 -- some feeds timestamp them a few milliseconds late, so an exact equality check can miss some auction prints and let them leak into the continuous-session VWAP. The robust version explicitly re-confirms the tz before comparing, and uses a narrow window (e.g. within 1 second of the nominal auction time) rather than exact equality, treating "exact match" as the naive case worth testing against a real feed before trusting it.`,
    answer: `Compare df["ts"].dt.time against datetime.time(9,30) and datetime.time(16,0), but confirm the Series is actually in America/New_York first -- dt.time reads wall-clock time in whatever tz the Series currently holds, so a Series converted to UTC upstream silently checks the wrong hour with no error. Also prefer a narrow window around the nominal time rather than exact equality, since real auction prints can timestamp a few milliseconds late and slip past a strict == check.`,
    python: `import pandas as pd
from datetime import time, timedelta

trades = pd.DataFrame({
    "ts": pd.to_datetime([
        "2026-01-05 09:30:00.012000", "2026-01-05 09:30:05", "2026-01-05 15:59:58",
        "2026-01-05 16:00:00.004000", "2026-01-05 12:00:00",
    ]).tz_localize("America/New_York"),
    "price": [190.50, 190.30, 191.10, 191.05, 190.80],
    "size": [50_000, 200, 400, 60_000, 100],
})

# confirm tz before trusting dt.time -- a Series silently converted to UTC
# upstream would make this comparison check the wrong wall-clock hour
assert str(trades["ts"].dt.tz) == "America/New_York"

open_auction, close_auction = time(9, 30), time(16, 0)
window = timedelta(seconds=1)   # real auction prints can timestamp a few ms late

def near(ts_time, target, tol=window):
    # compare as same-day datetimes so timedelta arithmetic works on time-of-day
    base = pd.Timestamp("2000-01-01")
    a = base + pd.Timedelta(hours=ts_time.hour, minutes=ts_time.minute,
                             seconds=ts_time.second, microseconds=ts_time.microsecond)
    b = base + pd.Timedelta(hours=target.hour, minutes=target.minute)
    return abs(a - b) <= tol

is_auction = trades["ts"].dt.time.apply(lambda t: near(t, open_auction) or near(t, close_auction))
continuous_session = trades[~is_auction]
print(continuous_session)`,
    trap: `Using exact equality (dt.time == time(9, 30)) against a live feed. Auction prints commonly post a handful of milliseconds after the nominal time, so a strict equality check silently keeps those late-tagged auction prints in the "continuous session" data instead of excluding them.`,
    followUp: `How would this need to change for a half-day (early close at 13:00 instead of 16:00)? (The closing-auction time itself is calendar-dependent, so it can't be a single hardcoded time(16,0) constant -- it needs to come from the same trading-calendar source that already knows which dates are early-close, joined in before building the mask.)`,
  },
  {
    id: "qr-calendars-20260908-incomplete-final-bar",
    module: "calendars",
    title: "The incomplete final bar in a live resample",
    difficulty: "warmup",
    question: `You resample a live stream of tick trades into 5-minute OHLC bars with trades.resample("5min").agg(...) and feed the bars straight into a feature pipeline running throughout the trading day. What is wrong with the very last bar every time you pull the data mid-session, and how do you guard against it?`,
    thinking: `resample groups timestamps into fixed buckets and happily produces a bar for whatever data has arrived so far in the CURRENT, still-open bucket -- it has no concept of "this bucket hasn't finished yet" versus "this bucket is complete", both look like an ordinary row in the output. Pulled at 10:32 with 5-minute bars, the 10:30-10:35 bucket only contains two minutes of trades, so its close is not the period's true close, its volume is a fraction of a normal bar's, and any feature computed from it (a volume z-score, a bar-over-bar return) compares an apples five-minute bar against an oranges two-minute one. A bucket is only safe to consume once real time has actually passed its right edge, which the resample call itself has no way to know.`,
    answer: `resample builds a bar for the currently-open bucket the instant any trade lands in it, with no signal that the bucket is still accumulating -- so the last bar pulled mid-session is a partial period masquerading as a complete one, with tiny volume and a close that will keep changing. Guard it by dropping (or flagging) any bar whose right edge is later than or equal to the current wall-clock time before it enters a feature pipeline.`,
    python: `import pandas as pd

# simulate: 5-minute bars requested at 10:32, mid-bucket
now = pd.Timestamp("2026-09-08 10:32:00")
trades = pd.DataFrame({
    "price": [100.0, 100.2, 100.1],
    "size": [500, 300, 200],
}, index=pd.to_datetime([
    "2026-09-08 10:31:10", "2026-09-08 10:31:40", "2026-09-08 10:32:05",
]))

bars = trades.resample("5min").agg({"price": "ohlc", "size": "sum"})
bars.columns = ["_".join(c) if isinstance(c, tuple) else c for c in bars.columns]

# a bar's right edge = its label (left-closed default) plus the bar width
bar_width = pd.Timedelta("5min")
right_edge = bars.index + bar_width

# only bars fully in the past are safe -- the last one (10:30) is NOT,
# since its right edge (10:35) is still ahead of "now" (10:32)
complete = bars[right_edge <= now]
print(complete)   # empty here -- the only bar so far is still forming`,
    trap: `Filtering on "does this bar have a reasonable size/volume" as a proxy for completeness instead of checking wall-clock time directly. A genuinely quiet five minutes with low volume looks identical to a partial bucket by that heuristic, so the filter either drops real quiet bars or lets partial bars through depending on the threshold -- neither is the actual invariant you want.`,
    followUp: `The same problem exists on the OTHER end of the day: the first bar after a lunch halt or a trading pause. What does resample do to a bucket that spans a period when the market was simply closed, and why is that a different failure mode than the partial-bar problem?`,
  },
  {
    id: "qr-calendars-20260909-half-day-intraday-bar-count",
    module: "calendars",
    title: "Half-day (early close) sessions breaking a fixed bar-count intraday feature",
    difficulty: "core",
    question: `You build an intraday feature as "volume in the last 30 one-minute bars of the session." It works fine most days, but on the day after Thanksgiving and Christmas Eve -- early-close half days -- the feature looks wrong. What's happening and how do you fix it?`,
    thinking: `A feature defined by bar COUNT implicitly assumes every session has the same number of bars, but a half day (say markets close at 1pm instead of 4pm) has roughly half the regular-session minutes, so "last 30 bars" on a half day reaches back into what would normally be mid-afternoon -- a different part of the trading day with different characteristic volume than the actual close. The fix is to stop indexing by bar count and start indexing by TIME relative to the actual session close for that specific date, which requires knowing the calendar -- early closes aren't discoverable from the price data itself, you need an authoritative source like a real exchange calendar, not a hardcoded "4pm every day" assumption. Once you're keyed off a lookup that says "this session closes at 1pm," the feature becomes "volume in the last 30 minutes before session close," which is now genuinely comparable across regular and half days.`,
    answer: `A fixed bar count silently means a different window of the day on an early-close session, since fewer minutes elapse before the close. Fix by defining the feature relative to each session's actual close time, pulled from an exchange calendar that knows about early closes, not a fixed bar count or clock time -- "last 30 minutes before today's close" instead of "last 30 bars."`,
    python: `import pandas as pd

# session_close is looked up per-date from an exchange calendar,
# NOT assumed to be 16:00 every day -- half days close at 13:00
session_close = {
    "2026-11-27": pd.Timestamp("2026-11-27 13:00"),  # day after Thanksgiving
    "2026-11-30": pd.Timestamp("2026-11-30 16:00"),  # regular day
}

bars = pd.DataFrame({
    "ts": pd.date_range("2026-11-27 12:30", "2026-11-27 13:00", freq="min"),
    "volume": range(31),
})

def last_n_minutes_volume(bars: pd.DataFrame, date_str: str, minutes: int) -> float:
    close = session_close[date_str]
    window_start = close - pd.Timedelta(minutes=minutes)
    # window is relative to the REAL close, so it's comparable across
    # regular and half days -- never "last N bars" by row count
    mask = (bars["ts"] > window_start) & (bars["ts"] <= close)
    return bars.loc[mask, "volume"].sum()

print(last_n_minutes_volume(bars, "2026-11-27", minutes=30))`,
    trap: `Assuming the exchange calendar can be inferred from the price data itself -- e.g. "the last bar of the day tells me when the session closed." On a half day that gets it right retroactively, but any feature computed intraday, BEFORE the close has happened, has no way to know from the data alone that today is a half day; it needs an explicit calendar lookup made in advance.`,
    followUp: `How would you unit test this feature to make sure it's correct on both a regular day and a half day, without needing to wait for an actual holiday to roll around?`,
  },
  {
    id: "qr-calendars-20260910-day-of-month-rebalance",
    module: "calendars",
    title: "Rebalancing on 'the 15th' when it is not a trading day",
    difficulty: "core",
    question: `Your mandate says "rebalance on the 15th of each month." Some months the 15th is a Saturday; some months it's a market holiday. A junior researcher writes code that looks up rows where date.day == 15 and silently gets zero rows in those months, so the backtest just skips the rebalance entirely that month. What is the right way to define "the 15th" as a trading-calendar concept, and what convention do you pick?`,
    thinking: `Recognize that "the 15th" is a calendar-day concept but your data only has trading days, so a literal day == 15 filter is really asking whether a trading session happens to land exactly on that date, which roughly one month in three it does not. Silently skipping the rebalance is the worst outcome: it is invisible, and it means some months carry stale weights an extra 30 days with no code path ever flagging it. The fix is to define a rolling rule up front -- when the target date is not a session, roll forward to the next session or back to the previous one, and pick ONE direction and apply it consistently, because forward versus backward changes both how many days the position sits stale and what information the rebalance can see. Implement it as an explicit search for the nearest valid session on or after the target date, per month, rather than an equality filter, and assert every month produced exactly one rebalance date.`,
    answer: `Do not filter for date.day == 15 -- that returns nothing on months where the 15th falls on a weekend or holiday, and the rebalance silently never happens. Instead, for each month compute the 15th as a target date and roll it forward, or consistently backward, to the nearest actual trading session using the calendar's own session index, then assert exactly one rebalance date results per month. Rolling forward is usually safer for point-in-time discipline, since rolling backward can pull the rebalance a few days earlier than the mandate intends.`,
    python: `import pandas as pd

# sessions: the master trading-calendar DatetimeIndex (see the calendar module)
sessions = pd.bdate_range("2026-01-01", "2026-12-31")  # stand-in for a real exchange calendar

def rebalance_dates(sessions: pd.DatetimeIndex, day_of_month: int = 15) -> pd.DatetimeIndex:
    months = pd.period_range(sessions.min(), sessions.max(), freq="M")
    out = []
    for m in months:
        target = pd.Timestamp(year=m.year, month=m.month, day=day_of_month)
        # roll FORWARD to the next actual session on or after the target --
        # never silently skip a month because the exact date isn't a session
        candidates = sessions[sessions >= target]
        if len(candidates) and candidates[0].month == m.month:
            out.append(candidates[0])
    return pd.DatetimeIndex(out)

rebal = rebalance_dates(sessions)
# every month should contribute exactly one rebalance date
assert len(rebal) == len(pd.period_range(sessions.min(), sessions.max(), freq="M"))`,
    trap: `Silently filtering with date.day == 15 and never checking the resulting count per month. The backtest runs, produces P&L, and looks completely normal -- the missing rebalances only show up as unusually stale weight matrices in a month-by-month turnover audit nobody thought to run.`,
    followUp: `Your mandate actually says "rebalance on the 15th, or the next business day." Does rolling forward into a day when fresh month-end data has already been published change what the rebalance can legitimately see, versus rolling to a fixed nth trading day of the month instead?`,
  },
  {
    id: "qr-calendars-20260911-between-time-window",
    module: "calendars",
    title: "between_time() for extracting a fixed intraday window",
    difficulty: "warmup",
    question: `You have a DataFrame of 1-minute bars for one trading day, indexed by a tz-aware DatetimeIndex, and you need just the last 5 minutes before the close (15:55 to 16:00 ET) to compute a closing-auction proxy. What's the right tool, and what two things can silently break it?`,
    thinking: `between_time(start, end) is built for exactly this: it filters a DatetimeIndex to a fixed time-of-day window regardless of which calendar date each row falls on, so it works identically across every day in a multi-day frame with no date-by-date loop. Two things break it silently. First, the index must actually be sorted -- time-of-day filtering assumes monotonic order and can return a wrong or empty slice on unsorted data, so sort_index() first. Second, timezone matters: "15:55" means nothing without knowing which zone it's wall-clock time in. If the index is tz-naive but the data was actually recorded in UTC, "15:55" quietly filters the wrong 5 minutes -- off by a fixed amount during EST, and by a DIFFERENT amount if the file straddles a DST change. Always tz_localize/tz_convert to the venue's own timezone before applying a time-of-day filter.`,
    answer: `Use between_time("15:55", "16:00") -- it filters purely on time-of-day across every date in the index, no explicit loop needed. Two silent failure modes: the index must be sorted first (between_time assumes monotonic order, or the slice can come back wrong or empty), and the times are only meaningful in the venue's own timezone -- filtering a UTC-naive index with wall-clock ET times silently grabs the wrong minutes, and by a different amount depending on whether the day was in EST or EDT.`,
    python: `import pandas as pd

idx = pd.date_range("2024-06-10 09:30", "2024-06-10 16:00", freq="1min", tz="America/New_York")
bars = pd.DataFrame({"close": range(len(idx))}, index=idx)

# must be sorted first -- between_time assumes monotonic time order
bars = bars.sort_index()

# time-of-day filter, tz-aware, so "15:55" means New York wall-clock time,
# correct whether the day happens to be EST or EDT
last_5min = bars.between_time("15:55", "16:00")

# THE trap: an index that LOOKS like ET but is actually tz-naive UTC
naive_idx = pd.date_range("2024-06-10 13:30", "2024-06-10 20:00", freq="1min")  # UTC clock, no tz info
naive_bars = pd.DataFrame({"close": range(len(naive_idx))}, index=naive_idx)
wrong = naive_bars.between_time("15:55", "16:00")   # filters UTC 15:55-16:00,
# which is 11:55 AM-12:00 PM ET during EDT -- nowhere near the actual close`,
    trap: `Applying between_time to a tz-naive index without confirming what timezone the timestamps actually represent. The call never errors -- it just filters whatever wall-clock hour you asked for, silently returning mid-day data when you meant the close.`,
    followUp: `Your 1-minute bars have a few gaps from a data outage right around 15:57. Does between_time care, and what changes if a downstream feature needs EXACTLY 5 rows back, rather than whatever rows happen to fall inside the time window?`,
  },
  {
    id: "qr-calendars-20260912-tokyo-lunch-break",
    module: "calendars",
    title: "The Tokyo lunch break: a scheduled gap, not missing data",
    difficulty: "warmup",
    question: `You are building 5-minute intraday bars for a Japanese equity and computing a rolling "minutes since last trade" feature. Every day around midday the feature spikes to roughly 90 minutes even though nothing is wrong with the feed. What is happening, and how should the calendar handle it?`,
    thinking: `The Tokyo Stock Exchange runs a scheduled midday recess, roughly 11:30 to 12:30 local time, during which no trading happens at all -- unlike a market such as the NYSE that trades continuously through midday. A naive intraday calendar built as "every 5-minute slot between session open and session close" implicitly assumes continuous trading, so it treats the lunch gap as a chunk of missing bars, and any staleness or time-since-last-observation feature spikes right at lunch, every single day, looking exactly like a broken feed. It is not broken -- it is a real, documented feature of the trading day. The fix is to build the intraday calendar directly from the exchange's actual session schedule: a morning session, a scheduled break, and an afternoon session, rather than one continuous window. With that calendar in place, "time since last observation" simply is not computed -- or is explicitly masked -- during the recess, instead of being fed to a model as if it were a genuine signal about liquidity drying up.`,
    answer: `The Tokyo Stock Exchange has a scheduled midday recess -- no trading for about an hour around lunch -- unlike continuously-trading markets like the NYSE. Building the intraday calendar as if trading were continuous makes the recess look like a data gap, spiking any staleness feature every single day. Fix: construct the intraday calendar from the exchange's documented two-session schedule -- morning session, scheduled break, afternoon session -- so the recess is an explicit, expected non-trading window, and mask time-since-last-trade features during it instead of computing them as if data were missing.`,
    python: `import pandas as pd

# TSE's documented regular session schedule (local time), used to build
# the calendar explicitly instead of assuming one continuous session
MORNING = ("09:00", "11:30")
AFTERNOON = ("12:30", "15:00")

def session_bars(date: pd.Timestamp, freq: str = "5min") -> pd.DatetimeIndex:
    day = str(date.date())
    morning = pd.date_range(
        pd.Timestamp(day + " " + MORNING[0]),
        pd.Timestamp(day + " " + MORNING[1]), freq=freq,
    )
    afternoon = pd.date_range(
        pd.Timestamp(day + " " + AFTERNOON[0]),
        pd.Timestamp(day + " " + AFTERNOON[1]), freq=freq,
    )
    return morning.union(afternoon)     # the recess is simply absent, on purpose

bars_index = session_bars(pd.Timestamp("2026-09-14"))
bars = pd.DataFrame({"close": range(len(bars_index))}, index=bars_index)

minutes_since_last = bars.index.to_series().diff().dt.total_seconds() / 60.0
# every gap equals the bar frequency EXCEPT the single genuine jump from
# 11:30 to 12:30 -- one honest, expected value, not a daily false alarm
print(minutes_since_last.describe())`,
    trap: `Applying a US-style single continuous session template to every exchange in a global intraday dataset. It happens to work for the NYSE and quietly breaks every calculation that touches time-since-last-update or intraday volume profiles for Tokyo, Shanghai, and the several other Asian markets that all run a scheduled lunch recess.`,
    followUp: `Some exchanges shortened or eliminated their lunch break over the years (Tokyo itself extended its afternoon session in 2024). What does a calendar library that hard-codes session times as one fixed template, rather than reading them per historical date, silently get wrong about older intraday data?`,
  },
  {
    id: "qr-calendars-20260913-dst-timedelta-vs-dateoffset",
    module: "calendars",
    title: "Adding 'one day' across a DST change: Timedelta vs DateOffset",
    difficulty: "core",
    question: `You need the timestamp exactly 24 hours after a given intraday trade time, and separately, the timestamp for "the same wall-clock time tomorrow" for a daily rebalance. You write ts + pd.Timedelta(days=1) for both. One of them is correct across a daylight-saving transition and one silently isn't. Which is which, and why?`,
    thinking: `Two pandas objects both look like "add a day" but represent different concepts. Timedelta is a fixed duration of absolute elapsed time -- exactly 24 hours, full stop -- so adding it across a spring-forward transition (where one wall-clock hour is skipped) lands on a wall-clock time that has SHIFTED by an hour, because 24 real hours elapse to a different local clock reading than the one you started at. DateOffset(days=1) is a calendar concept instead: it preserves the wall-clock reading (same hour, same minute) in the given timezone, letting the actual elapsed physical duration be 23 or 25 hours as needed to make that true. So "24 hours after a trade" genuinely wants Timedelta, but "the same wall-clock rebalance time tomorrow" wants DateOffset -- using the wrong one for the rebalance case silently shifts your daily decision time by an hour on the two days a year DST flips.`,
    answer: `Timedelta represents a fixed duration of absolute time, so adding pd.Timedelta(days=1) across a DST transition shifts the resulting wall-clock time by an hour, since exactly 24 real hours have elapsed but the local clock reading has moved. DateOffset(days=1) instead preserves the wall-clock time and lets the true elapsed duration be 23 or 25 hours as needed. "24 hours after this trade" wants Timedelta; "the same wall-clock rebalance time tomorrow" wants DateOffset -- using Timedelta for the rebalance case silently shifts your daily decision time by an hour on the two DST-transition days each year.`,
    python: `import pandas as pd

# US spring-forward 2024: local clocks jump 2:00am -> 3:00am on Mar 10
ts = pd.Timestamp("2024-03-09 09:30", tz="America/New_York")

# Timedelta = a FIXED duration of absolute/elapsed time (exactly 24h),
# so it silently crosses the missing hour and lands at LOCAL 10:30,
# not 9:30 -- wrong if you wanted "the same wall-clock rebalance time"
plus_timedelta = ts + pd.Timedelta(days=1)

# DateOffset(days=1) is a CALENDAR concept: it preserves the wall-clock
# reading (9:30) and lets the true elapsed physical duration be 23h
plus_dateoffset = ts + pd.DateOffset(days=1)

print(plus_timedelta)    # 2024-03-10 10:30:00-04:00 -- wall clock moved!
print(plus_dateoffset)   # 2024-03-10 09:30:00-04:00 -- wall clock preserved`,
    trap: `Assuming Timedelta and DateOffset(days=1) are interchangeable because they give identical results on tz-naive data -- they are, since tz-naive timestamps have no DST information at all. The divergence only appears once you attach a real timezone, so a bug from mixing them up can pass every test on tz-naive sample data and only surface months later in production against tz-aware feeds.`,
    followUp: `Your feed's timestamps are tz-naive local time with no DST information ever attached to them. Does that sidestep this whole problem, or does it just relocate the same ambiguity somewhere else -- specifically, into how you interpret the single hour that either repeats or doesn't exist each year?`,
  },
  {
    id: "qr-calendars-20260914-resample-origin-offset",
    module: "calendars",
    title: "resample's origin parameter for anchoring intraday bars that don't start at midnight",
    difficulty: "core",
    question: `You have raw tick data for a futures contract that trades nearly 24 hours but whose session actually rolls over at 17:00 Chicago time, not midnight. When you resample('1D') the tick data, pandas buckets by calendar midnight-to-midnight by default, splitting each trading session across two calendar days. How do you get resample to bucket by the exchange's actual session boundary instead?`,
    thinking: `resample's default anchor is midnight of the data's own timezone, which is a convention, not a law -- pandas explicitly exposes an origin parameter (a Timestamp to anchor the bins at) and an offset parameter (a Timedelta shift applied to wherever the default anchor would be) precisely so you can override that convention. The right mental model: resample first picks an anchor point, then lays down bins of the given frequency stretching forward and backward from it -- so passing origin equal to a timestamp at 17:00 forces every bin edge to land on 17:00 rather than 00:00, because bins are spaced exactly one day apart from that anchor. Getting the calendar mechanics right is exactly the point here -- a fund that resamples this instrument's ticks into "daily" bars using calendar midnight will silently mix two different trading sessions into one bar, which corrupts every daily feature built on top.`,
    answer: `Pass origin equal to a Timestamp sitting at the desired 17:00 anchor (or offset equal to a Timedelta shift from the default midnight anchor) to resample('1D', origin=...) -- bins are then spaced one day apart from that anchor instead of from calendar midnight, so each bin exactly spans one exchange session instead of splitting it across two calendar days.`,
    python: `import pandas as pd

idx = pd.date_range("2026-09-13 15:00", "2026-09-15 19:00", freq="1h", tz="America/Chicago")
ticks = pd.Series(range(len(idx)), index=idx)

# default: bins anchored at midnight -- splits the 17:00-rollover
# session across two calendar days
wrong = ticks.resample("1D").count()

# anchor bins at the exchange's actual 17:00 session boundary instead
session_anchor = pd.Timestamp("2026-09-13 17:00", tz="America/Chicago")
right = ticks.resample("1D", origin=session_anchor).count()

print(wrong.index[:2])
print(right.index[:2])   # bin edges now land on 17:00, not midnight`,
    trap: `Assuming origin must be the exact first timestamp of your data. It just needs to sit on the desired grid -- any Timestamp at 17:00 on any date works as the anchor, since resample only uses it to determine bin spacing and phase, not as a literal starting row.`,
    followUp: `The exchange also has occasional early-close days at 13:00. Does a fixed origin= handle that, or do you need a genuine trading-calendar library to get variable session boundaries right?`,
  },
  {
    id: "qr-calendars-20260915-date-range-inclusive-boundary",
    module: "calendars",
    title: "date_range's inclusive parameter: off-by-one errors at range boundaries",
    difficulty: "core",
    question: `You build a backtest window with pd.date_range(start="2024-01-01", end="2024-01-31", freq="B") intending to include both endpoints, then elsewhere filter your price panel to dates strictly before a rebalance date using the same style of range. You keep hitting off-by-one mismatches -- one extra or one missing day -- between different parts of the codebase. What behavior do you need to standardize on?`,
    thinking: `date_range's endpoints are inclusive of both start and end by default when they land on the requested frequency -- the opposite of Python's native slicing and range() convention, and that mismatch is exactly where bugs creep in once different pieces of code implicitly assume different conventions. The inclusive parameter names this directly: "both" (the default), "left", "right", or "neither" let you say exactly what you mean instead of leaving it as an unstated assumption baked into whatever endpoint math someone wrote. Before writing any date-window code, decide in words whether the boundary date belongs in the window -- a lookback feeding a rebalance date should very likely EXCLUDE the rebalance day itself, since the feature must be fully formed before that day's trade -- then encode that decision explicitly with inclusive= rather than trusting a default that quietly varies by call site.`,
    answer: `date_range defaults to including both start and end (inclusive="both"), which is easy to forget since it's the opposite convention from Python's slicing and range(). Standardize by passing inclusive= explicitly wherever a window's edge behavior matters -- inclusive="left" for a lookback that must stop before the rebalance date itself, for instance -- instead of relying on the default and re-deriving boundary logic differently in each piece of code that builds a range.`,
    python: `import pandas as pd

# default inclusive="both" -- Jan 31 IS included, unlike range() or a[:n]
both = pd.date_range("2024-01-29", "2024-01-31", freq="D")
# DatetimeIndex(['2024-01-29', '2024-01-30', '2024-01-31'])

# a lookback window that must be fully formed BEFORE the rebalance date
# should exclude the rebalance day itself -- say so explicitly
rebalance_date = pd.Timestamp("2024-01-31")
lookback_days = 20
lookback_window = pd.date_range(
    end=rebalance_date, periods=lookback_days + 1, freq="B", inclusive="left"
)
# "left" drops the rebalance_date endpoint -- the window stops the day before

# codify the convention once so every caller shares the same boundary rule
def trailing_window(as_of: pd.Timestamp, n_days: int) -> pd.DatetimeIndex:
    return pd.date_range(end=as_of, periods=n_days + 1, freq="B", inclusive="left")`,
    trap: `Assuming date_range behaves like Python's range() or a[:n] slice, where the end is exclusive. Two engineers writing "the same" trailing-window helper independently -- one assuming inclusive, one assuming exclusive -- produces windows off by exactly one day, subtle enough to pass most tests and only surface as a one-day lookahead in a live PIT audit.`,
    followUp: `Your window's end date falls on a weekend, but freq="B" only walks business days. Does date_range silently roll the endpoint, error, or just skip generating a period there -- and which behavior do you actually want for a rebalance schedule?`,
  },
  {
    id: "qr-calendars-20260916-tz-convert-vs-localize",
    module: "calendars",
    title: "tz_convert vs tz_localize: relabeling a clock vs shifting it",
    difficulty: "warmup",
    question: `You have a Series of trade timestamps. One teammate calls tz_localize("America/New_York") on it, another calls tz_convert("America/New_York"). Both produce timestamps that print with a New York offset, but on different inputs one of them is silently wrong. What's the actual difference?`,
    thinking: `Separate the two ideas: a timestamp's clock reading and its timezone label. tz_localize takes tz-NAIVE timestamps -- ones with no timezone attached at all -- and attaches a label without moving the clock reading; "09:30" stays "09:30", now understood to mean 09:30 in that zone. tz_convert takes tz-AWARE timestamps that already carry a correct label and RE-EXPRESSES the same instant in a different zone, which does change the printed clock time (09:30 New York becomes 14:30 London, same instant). So the question that decides which one you want is: does this Series already know what timezone its numbers are in? If it's naive vendor data where you know by convention it's exchange-local time, localize. If it's already tz-aware (say, stored in UTC) and you want to view it in New York time, convert. Calling localize on data that's actually UTC silently mislabels every timestamp as if it were already local, shifting your effective time by the UTC offset with no error raised.`,
    answer: `tz_localize attaches a timezone label to naive timestamps without changing the clock value -- use it when you know the raw numbers already represent local time in that zone. tz_convert re-expresses an already tz-aware timestamp in a different zone, changing the printed clock value while preserving the underlying instant. Calling localize on data that's actually UTC (or vice versa) doesn't error -- it just mislabels every row, silently shifting your effective timestamps by the zone's UTC offset.`,
    python: `import pandas as pd

# naive vendor timestamps -- by convention, these ARE exchange-local time
naive = pd.Series(pd.to_datetime(["2024-06-03 09:30", "2024-06-03 16:00"]))

# RIGHT for naive local data: localize attaches the label, clock unchanged
ny_local = naive.dt.tz_localize("America/New_York")
# ny_local still reads 09:30 / 16:00, now tz-aware as America/New_York

# already tz-aware (e.g. stored in UTC from another feed)
utc_aware = ny_local.dt.tz_convert("UTC")
# utc_aware reads 13:30 / 20:00 -- SAME instants, re-expressed in UTC

# convert back to New York: clock value changes, instant doesn't
back_to_ny = utc_aware.dt.tz_convert("America/New_York")
assert (back_to_ny == ny_local).all()

# THE BUG: localizing data that was actually already UTC
wrong = utc_aware.dt.tz_localize(None).dt.tz_localize("America/New_York")
# this treats 13:30 UTC as if it were 13:30 New York -- a silent 4-hour shift,
# no error, and it will look "plausible" unless you check against a known event`,
    trap: `Calling tz_localize on a Series that is already tz-aware -- pandas raises there, which is a mercy. The dangerous version is stripping the tz first (tz_localize(None)) and then relocalizing to the wrong zone, which "succeeds" and silently shifts every timestamp by the zone offset with no error at all.`,
    followUp: `Your exchange-local naive timestamps span a DST transition. tz_localize hits a timestamp that either occurs twice (fall back) or never occurs (spring forward). What do the ambiguous and nonexistent parameters do, and what's a defensible default for trade data?`,
  },
  {
    id: "qr-calendars-20260917-nyse-lse-dst-mismatch",
    module: "calendars",
    title: "NYSE/LSE overlap window: why US and UK DST transitions don't move together",
    difficulty: "hard",
    question: `You want to compute, for each trading day, how many minutes NYSE (9:30-16:00 America/New_York) and LSE (08:00-16:30 Europe/London) are simultaneously open -- the window where a cross-listed arbitrage trade is executable on both legs at once. A teammate hardcodes it as "9:30am-11:30am Eastern, every day" and moves on. What's wrong with that, and how do you compute it correctly?`,
    thinking: `The overlap depends on both venues' LOCAL open and close, each converted to a common frame (UTC). Both the US and UK observe daylight saving, but they don't switch on the same calendar date -- the US moves on the second Sunday of March and the first Sunday of November, the UK moves on the last Sunday of March and the last Sunday of October. That mismatch creates one-to-two-week windows each spring and fall where only one side has changed its clocks, so the relative offset between US Eastern and UK time briefly shifts from its usual 5 hours to 4 hours. A window hardcoded in one side's local clock time is silently wrong -- both the number of overlap minutes and which absolute UTC minutes they fall on -- during exactly those transition weeks, even though it looks fine the other ~50 weeks of the year.`,
    answer: `The US and UK both observe daylight saving but shift on different calendar dates, so for one-to-two weeks each spring and fall the usual 5-hour offset between them narrows to 4 hours. A window hardcoded in one side's local time is wrong specifically during those mismatch weeks. Compute it properly instead: localize each exchange's session open and close in its own timezone for that exact date, convert both to UTC, and intersect the two intervals -- recomputed per date, never assumed constant across the year.`,
    python: `import pandas as pd

def overlap_minutes(date_str: str) -> float:
    # each exchange's local session localized in ITS OWN tz, then converted
    # to a shared frame (UTC) -- never assume a fixed cross-timezone offset
    day = pd.Timestamp(date_str)
    nyse_open = (day + pd.Timedelta(hours=9, minutes=30)).tz_localize("America/New_York").tz_convert("UTC")
    nyse_close = (day + pd.Timedelta(hours=16)).tz_localize("America/New_York").tz_convert("UTC")
    lse_open = (day + pd.Timedelta(hours=8)).tz_localize("Europe/London").tz_convert("UTC")
    lse_close = (day + pd.Timedelta(hours=16, minutes=30)).tz_localize("Europe/London").tz_convert("UTC")

    lo = max(nyse_open, lse_open)
    hi = min(nyse_close, lse_close)
    return max((hi - lo).total_seconds() / 60, 0.0)

# both sides on their DST state together (US EDT, UK BST) -- normal 5-hour offset
print(overlap_minutes("2024-04-15"))   # 120.0
# gap week: UK already fell back to GMT (last Sun of Oct), US hasn't yet
# (first Sun of Nov) -- offset briefly narrows to 4 hours, overlap widens
print(overlap_minutes("2024-10-28"))   # 180.0
# both back on standard time -- overlap reverts to the normal 120 minutes
print(overlap_minutes("2024-11-04"))   # 120.0`,
    trap: `Hardcoding a single fixed local-time window (or a fixed UTC offset) for the overlap. It silently produces the wrong number of overlap minutes, and the wrong absolute clock time, during the one-to-two week windows each spring and fall when the US and UK's DST transitions fall out of sync.`,
    followUp: `How would you detect, without hardcoding either country's transition dates, which days of the year fall inside one of these mismatched gap weeks?`,
  },
  {
    id: "qr-calendars-20260918-third-friday-expiry",
    module: "calendars",
    title: "Computing the third Friday of the month for options expiration",
    difficulty: "core",
    question: `You need a rebalance schedule that fires on monthly equity options expiration -- the third Friday of each month -- across several years, adjusted for the rare case that Friday is a holiday. How do you compute that date reliably with pandas, and what is the one thing you must not hardcode?`,
    thinking: `Break "third Friday" into an arithmetic fact and a calendar fact, and handle them separately. The arithmetic fact: the third Friday of a month always falls between the 15th and the 21st inclusive, since the first Friday is somewhere in days 1-7 and each subsequent Friday is seven days later. So generate a day range covering 15..21, filter to weekday Friday, and you have it, with no need for a fragile day-count formula. The calendar fact: some third Fridays are exchange holidays (rare, but Good Friday can fall near there in some years, or a national day of mourning), and then the actual expiration or your rebalance date shifts by convention -- usually to the prior business day, per the exchange's rules, not simply "the next weekday." Do not hardcode a specific month's date by hand once and reuse the offset, since the day-of-week alignment shifts every year -- always derive it programmatically from the calendar.`,
    answer: `For each month, filter dates 15 through 21 to weekday Friday -- that range always contains exactly one Friday since Fridays repeat every 7 days and the first one falls somewhere in days 1-7. Then check that Friday against the actual exchange holiday calendar and roll to the prior valid session if it lands on a holiday, per the exchange's stated convention. Never hardcode a fixed offset from month start, since which day-of-month is the third Friday changes every year with the calendar.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay

def third_fridays(start: str, end: str) -> pd.DatetimeIndex:
    # every day in range, then keep candidates in the 15-21 window
    days = pd.date_range(start, end, freq="D")
    candidates = days[(days.day >= 15) & (days.day <= 21)]
    fridays = candidates[candidates.weekday == 4]   # Monday=0 ... Friday=4
    return fridays

expirations = third_fridays("2024-01-01", "2024-12-31")
print(expirations.day.tolist())   # third-Friday day-of-month varies by month

# roll any expiration that lands on an exchange holiday to the PRIOR session,
# using the real holiday calendar -- never assume "just add/subtract a day"
nyse_holidays = pd.to_datetime(["2024-03-29"])   # Good Friday, illustrative subset
bday = CustomBusinessDay(holidays=nyse_holidays)
rolled = pd.DatetimeIndex([
    d if d not in nyse_holidays else d - bday for d in expirations
])`,
    trap: `Computing "the 15th plus an offset based on the 15th's weekday" by hand and hardcoding the result for the current year into a config constant. It is correct for exactly one calendar and silently wrong every year the 15th's weekday shifts -- which is every year, since a 7-day week does not divide evenly into most months.`,
    followUp: `Your rebalance is meant to trade the day AFTER expiration, not on it. If expiration itself gets rolled back a day for a holiday, does "the day after" mean the day after the original Friday or the day after the rolled date, and why might your PM care about the difference?`,
  },
  {
    id: "qr-calendars-20260919-minutes-since-open",
    module: "calendars",
    title: "Minutes-since-open as a calendar-aware intraday feature",
    difficulty: "warmup",
    question: `You want an intraday feature "minutes since the open" for every 1-minute bar, to capture the well-known U-shaped volume pattern across the trading day. Naively you compute it as the bar's timestamp minus midnight. What's wrong with that, and how do you compute it correctly?`,
    thinking: `The bug is assuming the trading day starts at a fixed clock time relative to midnight, when what you actually want is minutes since THAT DAY's open auction, and the open time itself is calendar-dependent -- 9:30am Eastern for NYSE, but shifted on early-close days, different entirely for other exchanges, and shifted in UTC terms across a DST transition even for the same exchange. Midnight is a fixed, meaningless anchor; the open is a floating, market-defined anchor that a naive fixed offset from midnight only matches on non-DST, non-half-day sessions. Think about what the feature is actually trying to capture -- proximity to the open auction's liquidity and price discovery -- and realize you need the SESSION's actual open timestamp for that specific date, then subtract per-day, per-session, not a single global constant.`,
    answer: `Subtracting midnight assumes a fixed clock offset to the open, which breaks across DST transitions and on early-close days, and is wrong for any other exchange. Instead, get each session's actual open timestamp from the trading calendar for that specific date, and subtract per-day: minutes_since_open = (bar_timestamp - session_open) in minutes. Group by session date so the subtraction always uses that day's own open, not a global constant.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "ts": pd.to_datetime([
        "2026-03-09 09:31:00", "2026-03-09 09:32:00",   # day AFTER a US DST jump
        "2026-03-10 09:31:00",
    ]).tz_localize("America/New_York"),
    "volume": [12000, 9500, 11000],
})

# per-session open times, as they actually occurred -- not a hardcoded
# "09:30" string, since half days and calendar quirks shift this
session_open = bars["ts"].dt.normalize() + pd.Timedelta(hours=9, minutes=30)
# NOTE: this still assumes a fixed 9:30 wall-clock open every session;
# a real trading-calendar library supplies the TRUE per-date open,
# including early closes, which this line alone cannot

bars["minutes_since_open"] = (bars["ts"] - session_open).dt.total_seconds() / 60

# grouping by session date keeps the subtraction anchored per-day,
# so tomorrow's bars never get compared against today's open
bars["session_date"] = bars["ts"].dt.normalize()`,
    trap: `Hardcoding minutes_since_open as bar.dt.hour * 60 + bar.dt.minute minus 570 (9:30 in minutes). It silently produces the wrong number on any day the exchange opens at a different time -- a half day with a different open convention, or simply a different exchange's calendar entirely -- and nothing errors, the feature is just quietly shifted.`,
    followUp: `On a half-day session the market closes at 1:00pm instead of 4:00pm. Does the U-shaped intraday volume pattern your feature is trying to capture still hold on that day, or does compressing it into a shorter window change the shape enough that you'd want a separate "is_half_day" flag alongside the feature?`,
  },
  {
    id: "qr-calendars-20260920-custom-holiday-calendar",
    module: "calendars",
    title: "Custom business-day calendars per exchange: why USFederalHolidayCalendar is the wrong default for a non-US book",
    difficulty: "core",
    question: `You're building a trading-day index for a book that includes Hong Kong-listed names, and either reindex the panel with plain pd.bdate_range (which only excludes weekends, no holidays) or, as a quick fix, pandas.tseries.offsets.CustomBusinessDay(calendar=USFederalHolidayCalendar()). What goes wrong with each choice specifically for the HK names, and what should you use instead?`,
    thinking: `Treat "trading day" as exchange-specific, not universal -- weekends are the same everywhere but holidays absolutely aren't, and a panel spanning multiple exchanges needs a different calendar object per exchange, not one shared calendar. Plain bdate_range only strips weekends, so every US and HK holiday (Lunar New Year, National Day, Independence Day, Thanksgiving) silently becomes a "trading day" in your index with no real data behind it -- any forward-fill or reindex against that grid manufactures a phantom flat observation on a day the exchange was actually closed. Reusing USFederalHolidayCalendar for the HK names is subtler and worse: it looks like a fix because it excludes SOME holidays, giving false confidence, but it excludes the wrong ones -- US Thanksgiving gets removed from an HK trading calendar even though HKEX was open, while Lunar New Year, when HKEX is genuinely shut for several days, gets silently kept as a "trading day." The fix is a calendar library that maintains a real, exchange-specific holiday schedule, applied separately per exchange before any cross-exchange join.`,
    answer: `Plain bdate_range only removes weekends, so every real holiday -- US or HK -- silently survives as a fake "trading day" in the index, and forward-filling against it manufactures phantom flat observations. Reusing USFederalHolidayCalendar for HK names is worse than no calendar at all: it confidently removes the wrong days (US Thanksgiving, a real HK trading day) while keeping the wrong ones open (Lunar New Year, when HKEX is shut). Use an exchange-specific calendar from a maintained library like pandas_market_calendars, applied separately per exchange, not one shared calendar for a multi-exchange panel.`,
    python: `import pandas as pd
import pandas_market_calendars as mcal

# each exchange gets its OWN calendar object -- HK holidays (Lunar New
# Year, HK SAR Establishment Day) have no relationship to US ones
nyse = mcal.get_calendar("NYSE")
hkex = mcal.get_calendar("HKEX")

nyse_days = nyse.valid_days(start_date="2026-01-01", end_date="2026-12-31")
hkex_days = hkex.valid_days(start_date="2026-01-01", end_date="2026-12-31")

# reindexing HK names against the wrong calendar creates phantom rows --
# check for panel dates that are NOT in the exchange's own valid trading
# days, since those rows have no real data behind them
hk_panel = hk_panel.set_index("date")
phantom_days = hk_panel.index.difference(hkex_days.tz_localize(None))
print("suspect HK rows with no real trading day behind them:", len(phantom_days))

# for a combined book, align each leg to ITS OWN calendar first, then
# take the union only where you need a single shared master index
combined_valid_days = nyse_days.union(hkex_days)`,
    trap: `Assuming any populated CustomBusinessDay calendar is "good enough" as long as it excludes some holidays. A calendar built for the wrong exchange is actively worse than no holiday calendar in some respects, since it creates false confidence -- the code visibly handles holidays, so the phantom-day bug hides better than the naive bdate_range version would.`,
    followUp: `Your global panel needs one shared master trading-day index across NYSE and HKEX for a strategy that trades both books together. Do you use the union of both calendars' valid days, the intersection, or something else -- and what does each choice imply about days when only one market is open?`,
  },
  {
    id: "qr-calendars-20260921-bmonthend-last-trading-day",
    module: "calendars",
    title: "BMonthEnd vs a real exchange calendar for the last trading day of the month",
    difficulty: "core",
    question: `You need the LAST TRADING DAY of each month over a multi-year history to mark rebalance dates, but your universe includes both US and Hong Kong listings with different holiday calendars. Using pandas' pd.tseries.offsets.BMonthEnd() on a plain date_range gives you dates that don't match either exchange's actual last trading session in several months. Why, and what's the fix?`,
    thinking: `BMonthEnd rolls to the last WEEKDAY of the month using a generic Mon-Fri rule -- it has no idea US Thanksgiving, Hong Kong's Lunar New Year, or any other exchange holiday exists, so any month where the calendar's actual last trading day happens to be a holiday gets silently misreported as a trading day that never happened. The deeper issue is that "last trading day of the month" isn't one date at all once you have two exchanges with different holiday calendars -- the US and HK last trading days can differ by one or two sessions in the same month. You need each exchange's own trading calendar (a CustomBusinessMonthEnd built off that exchange's actual holiday list, or a maintained calendar library) and to compute the rebalance date PER EXCHANGE, not from one shared generic offset applied to both.`,
    answer: `BMonthEnd only knows Mon-Fri, not actual exchange holidays, so it silently returns a holiday as "the last trading day" whenever a market closes on what would otherwise be a month-end weekday. Fix it with CustomBusinessMonthEnd built from each exchange's real holiday calendar, and compute the rebalance date separately per exchange rather than sharing one offset across US and HK -- their actual last trading sessions can land on different calendar dates in the same month.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessMonthEnd
from pandas.tseries.holiday import USFederalHolidayCalendar

us_holidays = USFederalHolidayCalendar()

# generic BMonthEnd: Mon-Fri only, blind to Thanksgiving-adjacent closures
generic = pd.date_range("2026-01-01", "2026-12-31", freq=pd.tseries.offsets.BMonthEnd())

# CustomBusinessMonthEnd: rolls back past the exchange's own holidays,
# so November lands on the real last trading day, not a Thanksgiving-week
# weekday that the exchange was actually closed on
us_cbme = CustomBusinessMonthEnd(calendar=us_holidays.holidays())
us_rebalance = pd.date_range("2026-01-01", "2026-12-31", freq=us_cbme)

mismatch = generic[generic.month == 11] != us_rebalance[us_rebalance.month == 11]
print("November differs:", mismatch.any())`,
    trap: `Using one BMonthEnd (or one CustomBusinessMonthEnd built off a single country's calendar) as "the" month-end date for a multi-exchange book. Every non-overlapping holiday between the two markets is a day where one exchange's rebalance date is silently wrong for the other.`,
    followUp: `Hong Kong's Lunar New Year moves by up to a month year to year and isn't a fixed date at all. How does that change how you'd source and maintain that exchange's holiday calendar compared to the largely-fixed US calendar?`,
  },
  {
    id: "qr-calendars-20260923-union-vs-intersection-multi-exchange",
    module: "calendars",
    title: "Union vs intersection of trading days for a global multi-exchange universe",
    difficulty: "warmup",
    question: `You're building one master date index for a book that trades US, UK, and Japanese equities together. Should that master calendar be the union of all three exchanges' trading days, or the intersection (days all three are open)? Walk through the tradeoff.`,
    thinking: `This is really two different downstream needs wearing the same word "calendar." If the question is "on which dates do I need SOME price for SOME asset in the book," you want the union -- a day Tokyo trades but London is on holiday still needs a row, because the Japanese names still moved. If the question is "on which dates can I compute a clean, fully-populated cross-sectional feature across the WHOLE universe at once," you want the intersection -- any day even one market is shut, that market's names carry a stale, non-trading price that would corrupt a same-day cross-sectional rank or z-score. Union is the right shape for storage and P&L accounting, where a closed market just means zero return that day for its names, not a missing observation. Intersection is the right shape for cross-sectional signal construction, where a stale price masquerading as a fresh one is worse than having fewer eligible days.`,
    answer: `Use the union for storage and P&L: every day at least one market trades, the book has real economic activity, and closed markets just contribute a zero return for their names. Use the intersection for cross-sectional feature construction: any day even one exchange is shut, that exchange's "prices" are stale, not fresh, so mixing them into a same-day rank or z-score with the other two markets' live prices corrupts the cross-section. Keep both calendars and pick per use case rather than forcing one master index to serve both jobs.`,
    python: `import pandas as pd

# stand-in trading-day indices for three exchanges over one week
us = pd.bdate_range("2026-01-05", "2026-01-09")                       # 5 days, no holiday
uk = pd.bdate_range("2026-01-05", "2026-01-09")                       # 5 days, no holiday
jp = pd.bdate_range("2026-01-05", "2026-01-09").drop(pd.Timestamp("2026-01-05"))  # bank holiday

union_calendar = us.union(uk).union(jp)          # storage / P&L: 5 days
intersection_calendar = us.intersection(uk).intersection(jp)  # cross-section: 4 days

print(len(union_calendar), len(intersection_calendar))   # 5 4

# on the dropped day, Japan's "close" is really Monday's stale print --
# a same-day z-score across all three markets on the union calendar
# would silently rank a non-move as if it were a real observation
missing_for_jp = union_calendar.difference(intersection_calendar)
print(missing_for_jp)`,
    trap: `Building one single "master calendar" for the whole pipeline and using it for both storage and signal construction. It quietly forces a choice that was never made explicitly, and the failure only shows up as an unexplained cross-sectional outlier on exactly the days one region was on holiday.`,
    followUp: `Add a fourth market that's open on a day none of the other three are (a local-only holiday elsewhere). Does that day belong in the union calendar even though exactly one market has any activity at all, and what does a cross-sectional feature computed on that day even mean?`,
  },
  {
    id: "qr-calendars-20260924-market-calendars-schedule",
    module: "calendars",
    title: "pandas_market_calendars: schedule() vs a hand-rolled calendar",
    difficulty: "core",
    question: `Your intraday backtest needs the exact market open and close time for NYSE on a random historical date, including early closes around Thanksgiving and July 3rd. You've been hardcoding "09:30" and "16:00" with a manual list of early-close dates you update by hand once a year. What's wrong with that approach at scale, and what's the standard fix?`,
    thinking: `A hand-maintained early-close list is a single point of failure that silently rots: exchanges add, remove, or shift early-close days, and nothing in your code fails loudly when the list falls out of date -- it just quietly uses the wrong close time on those days, corrupting any feature or fill logic anchored to the session close. The pandas_market_calendars library solves this by encoding each exchange's actual trading calendar, built from that exchange's own published rules rather than a generic business-day approximation, and exposing schedule(), which returns the real open and close timestamp for every session in a date range, half days included, without you tracking exceptions by hand. The mental model shift: don't treat the calendar as "business days minus known holidays" -- treat it as a maintained, versioned dependency you pull in and periodically update, same as a market-data feed.`,
    answer: `Maintaining early closes by hand is the wrong model -- exchange calendars change, and a stale hardcoded list fails silently. Use pandas_market_calendars: get_calendar("XNYS").schedule(start, end) returns the real per-session open and close timestamps, half days included, sourced from that exchange's actual published calendar rather than a generic business-day approximation, and you update it by upgrading the library instead of hand-editing a list.`,
    python: `import pandas_market_calendars as mcal

nyse = mcal.get_calendar("XNYS")

# schedule() returns one row per actual trading session, with the
# real open/close timestamps -- half days come back with an earlier
# market_close automatically, no manual exception list required
sched = nyse.schedule(start_date="2024-11-25", end_date="2024-11-29")
print(sched[["market_open", "market_close"]])
# 2024-11-29 (day after Thanksgiving) shows market_close at 13:00,
# not 16:00 -- the library already knows this is a half day

# use it to build the exact bar-close timestamp for each session,
# rather than assuming a fixed 16:00 every day
session_closes = sched["market_close"]`,
    trap: `Assuming a generic business-day calendar (date_range(freq="B") or a holiday-only CustomBusinessDay) is close enough for intraday work. It gets full-day closures right but has no concept of early closes at all, so any feature that anchors to "the close" silently uses the wrong timestamp on roughly half a dozen sessions a year -- rare enough to pass casual testing, common enough to matter in production.`,
    followUp: `You need the same discipline for a European book trading on Euronext and LSE simultaneously, where early closes don't fall on the same dates as NYSE's. Does schedule() compose cleanly across multiple mcal calendars, or do you need to merge sessions yourself?`,
  },
  {
    id: "qr-calendars-20260925-week-weekday-offset",
    module: "calendars",
    title: "Week(weekday=...) for a fixed-weekday rebalance calendar",
    difficulty: "core",
    question: `Your strategy rebalances every Wednesday. A teammate builds the rebalance calendar with pd.date_range(start, end, freq="W"), and every date that comes back is a Sunday. What went wrong, and how do you actually anchor a weekly date range to Wednesdays?`,
    thinking: `The bare alias "W" is not "weekly" in some neutral sense -- pandas defaults it to week-ending-Sunday, i.e. "W-SUN", so every date_range built with plain "W" lands on Sundays whether or not that was intended. Anchoring to a specific weekday means being explicit: either the anchored alias "W-WED", or the equivalent offset object pd.offsets.Week(weekday=2) (Python's Monday=0 convention, so Wednesday is 2). Both give calendar Wednesdays -- but "calendar Wednesday" and "trading Wednesday" are different claims, the same gap this module keeps returning to: if a given Wednesday happens to be a market holiday, the anchored offset still returns that literal date, and a separate roll-forward or roll-backward step against a real exchange calendar is needed before treating it as an actual rebalance session.`,
    answer: `Plain "W" defaults to week-ending-Sunday ("W-SUN"), so it returns Sundays regardless of intent. Anchor explicitly with "W-WED", or equivalently pd.offsets.Week(weekday=2) (Monday=0, so Wednesday=2). Either way this only guarantees a calendar Wednesday, not a trading Wednesday -- a Wednesday that happens to be a market holiday still comes back from the offset unchanged, so it still needs a roll step against the real exchange calendar before being used as an actual rebalance date.`,
    python: `import pandas as pd

start, end = "2026-01-01", "2026-02-28"

# WRONG: bare "W" silently anchors to week-ending-SUNDAY
sundays = pd.date_range(start, end, freq="W")
print(sundays[:3].day_name().tolist())   # ['Sunday', 'Sunday', 'Sunday']

# RIGHT: explicit anchor letter picks the intended weekday
wednesdays = pd.date_range(start, end, freq="W-WED")
print(wednesdays[:3].day_name().tolist())   # ['Wednesday', 'Wednesday', 'Wednesday']

# equivalent via the offset object directly -- same anchor, different spelling
from pandas.tseries.offsets import Week
wed_offset = Week(weekday=2)   # Monday=0 ... Wednesday=2
first_wed = pd.Timestamp(start) + wed_offset
print(first_wed.day_name())   # 'Wednesday'

# a calendar Wednesday is not guaranteed to be a TRADING Wednesday --
# a market holiday landing on one of these dates still needs a roll
# against a real exchange calendar before it becomes a rebalance date
assert all(d.weekday() == 2 for d in wednesdays)   # calendar-correct...
# ...but this assertion says nothing about whether the market was open`,
    trap: `Trusting freq="W" because "it returned weekly dates and the code ran without error." date_range never validates that the anchor matches intent -- every downstream consumer inherits Sunday rebalance dates silently, and the bug ships until someone actually inspects .day_name() on the output, which most code never does.`,
    followUp: `You now need month-end rebalances that fall on the LAST Wednesday of each month, not just any Wednesday. Does chaining "W-WED" with a month filter give you that correctly, or is there an edge case where a month has no Wednesday in its final week under that filter?`,
  },
  {
    id: "qr-calendars-20260926-resample-ohlc",
    module: "calendars",
    title: "resample().ohlc() for building bars from tick data",
    difficulty: "core",
    question: `You have a tick-level trade log with a price column and a size column, timestamped to the millisecond. You need one-minute OHLC bars for a research feature: open, high, low, close, plus total traded volume per bar. Walk me through building it, and what breaks if you handle price and volume the same way.`,
    thinking: `resample(freq).ohlc() is the direct tool for the price side: given a single Series, it buckets by the frequency and returns four columns -- first, max, min, last -- computed per bucket, exactly the open/high/low/close definition, in one call with no manual groupby. But it only knows how to do that for one Series; it has no idea volume should be summed rather than OHLC'd, so applying it naively to a whole DataFrame either fails or produces a nonsensical OHLC-of-volume. The fix is to tell resample different aggregations for different columns explicitly, via agg with a mapping of column to function (price to "ohlc", size to "sum"), or equivalently resample the two columns separately and join. Then think about what an empty bucket means: a minute with zero trades. ohlc() on an empty bucket returns a row of NaN for all four fields -- which is honest (no price discovery happened) -- and a naive volume sum over an empty bucket correctly returns 0, a different and equally correct answer for a different question, so the two columns' missing-data behavior is not, and should not be made, symmetric.`,
    answer: `Use resample("1min").agg({"price": "ohlc", "size": "sum"}) (or resample the price and size columns separately and join): ohlc() is built for exactly the open/first, high/max, low/min, close/last shape and only applies to one column at a time, while volume needs an independent sum. An empty minute correctly comes back as NaN OHLC (no trade occurred) but a correct 0 for summed volume -- do not force those two behaviors to match.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "ts":    pd.to_datetime([
        "2026-09-26 09:30:01.100", "2026-09-26 09:30:15.400",
        "2026-09-26 09:30:45.900", "2026-09-26 09:32:03.200",
    ]),
    "price": [185.60, 185.64, 185.58, 185.70],
    "size":  [300, 500, 200, 1000],
}).set_index("ts")

# price -> ohlc (first/max/min/last per bucket); size -> sum, in one agg call
bars = ticks.resample("1min").agg({"price": "ohlc", "size": "sum"})
# columns: (price, open) (price, high) (price, low) (price, close), (size, sum)

bars.columns = ["_".join(c) for c in bars.columns]   # flatten the MultiIndex

print(bars)
#                       price_open  price_high  price_low  price_close  size_sum
# 2026-09-26 09:30:00       185.60      185.64     185.58       185.58      1000
# 2026-09-26 09:31:00          NaN         NaN        NaN          NaN         0   <- no trades
# 2026-09-26 09:32:00       185.70      185.70     185.70       185.70      1000

# the 09:31 bar is honestly empty: NaN OHLC (nothing traded, no price to report)
# but a correct 0 for volume -- these are two DIFFERENT correct answers,
# not an inconsistency to "fix" by forward-filling volume too`,
    trap: `Forward-filling the entire empty bar -- open, high, low, AND close -- from the prior bar's close to "fill the gap." That fabricates a minute where the stock traded flat at the last price, when in truth nothing traded at all; if you must forward-fill for a downstream model that cannot handle NaN, fill only the close (a defensible "last known price") and leave volume at its true 0, never synthesize high/low/open activity that never happened.`,
    followUp: `Your resample bins are anchored to midnight UTC by default, so the first bar of the US trading session starts mid-bucket rather than exactly at the 9:30 open. Which resample parameter fixes the bin anchor, and why does this matter more for the first bar of the day than any other?`,
  },
  {
    id: "qr-calendars-20260927-week-of-month-offset",
    module: "calendars",
    title: "WeekOfMonth for a 'third Wednesday' rebalance rule, and why a hardcoded day-of-month fails",
    difficulty: "core",
    question: `A strategy rebalances on the third Wednesday of every month. Generate that schedule for a year of dates in pandas, and explain what goes wrong if someone implements this rule as "the 15th to 21st of each month, take the first Wednesday in that range" using plain integer day-of-month arithmetic.`,
    thinking: `The instinct to hardcode "day 15 through 21" comes from the fact that the third occurrence of any weekday always falls somewhere in that seven-day window -- true, but it turns a one-line calendar rule into a small date-arithmetic program you have to get right yourself: find the window, find which day-of-week each date is, filter to Wednesday, take the first match. Every one of those steps is a place to introduce an off-by-one, and you have reimplemented what pandas.tseries.offsets.WeekOfMonth already encodes directly: week=2 (zero-indexed, so the THIRD week) and weekday=2 (Wednesday, Monday=0). Anchor it with rollforward from the first of each month and pandas walks the calendar's actual weekday structure for you -- no month-length edge cases, no manual modular arithmetic, and it composes cleanly with date_range the same way any other DateOffset does.`,
    answer: `Use pd.tseries.offsets.WeekOfMonth(week=2, weekday=2) -- week is zero-indexed so 2 means the third occurrence, weekday=2 means Wednesday (Monday=0) -- and roll each month start forward with it to get the schedule. The "day 15-21, first Wednesday in range" approach reimplements that same logic by hand with day-of-month integer math, which is exactly the kind of off-by-one-prone, month-length-sensitive code a proper DateOffset exists to replace; prefer the offset over hand-rolled arithmetic every time one exists.`,
    python: `import pandas as pd

# WeekOfMonth(week=2, weekday=2): the THIRD (0-indexed) Wednesday
# of the month. weekday follows Monday=0 ... Sunday=6, same as
# every other pandas day-of-week convention.
third_wed = pd.tseries.offsets.WeekOfMonth(week=2, weekday=2)

# Roll every month's first day forward onto the rule to build a
# full year of rebalance dates -- no manual day-of-month math.
month_starts = pd.date_range('2026-01-01', '2026-12-01', freq='MS')
rebal_dates = month_starts + third_wed

print(rebal_dates[:3])
# 2026-01-21, 2026-02-18, 2026-03-18 -- note these are NOT all
# in the 15-21 window naive intuition suggests; February's third
# Wednesday can land as early as the 15th depending on which
# weekday the 1st falls on, which is exactly the kind of edge
# a hand-rolled '15 to 21' range gets subtly wrong.

# Always intersect with the real exchange calendar afterward --
# WeekOfMonth only knows about weekdays, not holidays, so a
# rebalance landing on a market holiday still needs an explicit
# roll (see the roll-convention card) onto the nearest session.`,
    trap: `Assuming the third Wednesday always falls within the 15th-21st window. It does NOT: if the 1st of the month is a Wednesday, the third Wednesday is the 15th; if the 1st is a Thursday, the first Wednesday is the 7th and the third is the 21st -- but if the 1st is a Tuesday, the first Wednesday is the 2nd and the third lands on the 16th, still inside the window, yet the reasoning that put it there ("first Wednesday on or after the 15th") is fragile the moment someone edits the rule to "third Tuesday" without re-deriving the window bounds.`,
    followUp: `The PM now wants "the last Wednesday of the month" instead of the third. What is the one-parameter change, and is there a subtlety with months that have four vs five Wednesdays? (Use pd.tseries.offsets.WeekOfMonth(week=-1, weekday=2) is not valid -- WeekOfMonth only supports non-negative week; the correct offset for "last occurrence" is LastWeekOfMonth(weekday=2), a distinct offset class precisely because "last" isn't a fixed week index when months have four or five of a given weekday.)`,
  },
  {
    id: "qr-calendars-20260928-isocalendar-week-year-boundary",
    module: "calendars",
    title: "isocalendar() week numbers at the year boundary",
    difficulty: "warmup",
    question: `You build a weekly momentum feature by grouping daily returns with df["date"].dt.isocalendar().week. On December 29, 2025 (a Monday), the week number comes back as 1, not 52 -- and .dt.year on that same date still says 2025. A groupby(["year", "week"]) then silently merges that Monday with days from January 2026's week 1. What's going on, and how do you fix the grouping key?`,
    thinking: `ISO 8601 weeks belong to whichever year contains that week's Thursday, not necessarily the calendar year printed on the date -- so the last few days of December can belong to ISO week 1 of the NEXT year, and the first few days of January can belong to week 52 or 53 of the PREVIOUS year. isocalendar() correctly returns that ISO week number, but if you pair it with .dt.year (the plain calendar year) instead of isocalendar()'s own year field, two genuinely different weeks that both happen to be numbered "1" collide in your groupby key. isocalendar() returns year, week, and day together as a matched set specifically to avoid this -- the fix is using its year column, not .dt.year, as the pairing key.`,
    answer: `isocalendar() reports the ISO year, which can differ from the calendar year right around January 1 -- late-December dates can already be ISO week 1 of next year. Grouping by (dt.year, week) mixes the plain calendar year with the ISO week number and can silently merge two unrelated weeks that both got numbered 1. Fix: use isocalendar()'s own year column alongside its week column as the group key, never dt.year paired with an ISO week.`,
    python: `import pandas as pd

dates = pd.to_datetime(["2025-12-29", "2025-12-31", "2026-01-02", "2026-01-05"])
iso = dates.isocalendar()
print(iso)
# 2025-12-29 (Mon) -> year=2026, week=1  -- ISO year already rolled to 2026
# 2026-01-02 (Fri) -> year=2026, week=1  -- same ISO week, correctly grouped

df = pd.DataFrame({"date": dates, "ret": [0.001, -0.002, 0.003, 0.0005]})
df[["iso_year", "iso_week"]] = df["date"].dt.isocalendar()[["year", "week"]]

# WRONG key: dt.year mismatches isocalendar's year near the boundary
wrong = df.groupby([df["date"].dt.year, "iso_week"])["ret"].sum()

# RIGHT key: use isocalendar's own year, not the calendar year
right = df.groupby(["iso_year", "iso_week"])["ret"].sum()`,
    trap: `Using .dt.year instead of isocalendar()'s year column "because they're almost always the same." They diverge on exactly the days people don't test -- the last Mon-Wed of December and first few days of January -- so the bug survives code review and only shows up as an odd blip in a live weekly feature months later.`,
    followUp: `Same trap applies if your shop uses a Sunday-start fiscal week instead of the ISO Monday-start convention -- does isocalendar() even apply then, or do you need a different construction entirely?`,
  },
  {
    id: "qr-calendars-20260929-phantom-bar-reindex-illiquid",
    module: "calendars",
    title: "Detecting a forward-filled phantom bar when reindexing an illiquid asset onto a liquid asset's calendar",
    difficulty: "core",
    question: `You reindex a small-cap's daily price series onto the S&P 500's trading calendar with a forward-fill so every stock in your panel shares the same date index. Three months later a research teammate finds a "flat return" day for that small-cap that never actually traded. What happened, and how do you keep forward-fill from manufacturing bars that look like real observations?`,
    thinking: `A forward-fill reindex is meant to plug small gaps -- a data outage, a late feed -- not to invent trading activity on a day the asset genuinely didn't trade at all (illiquid names can go days without a print). Once you ffill, a "price" appears on every calendar date whether or not the asset traded, and a naive close-to-close return on that manufactured day is exactly zero -- indistinguishable from a real, resting price on a slow-but-open market. The fix isn't to avoid reindexing (you still need a common date axis for a panel), it's to carry a separate boolean alongside the forward-filled price recording whether that row is real or synthetic, so every downstream consumer -- return calculations, feature builders, backtest fills -- can filter or flag rather than silently trusting a phantom observation.`,
    answer: `Forward-fill reindexing fills every gap identically, whether it's a one-day data outage or three weeks of a stock simply not trading -- so a "flat return" day can mean either. Carry a companion boolean column (e.g. is_stale or was_filled) produced at reindex time, and have every downstream consumer -- returns, features, fills -- check it rather than trusting the filled price as if it were observed.`,
    python: `import pandas as pd

master_calendar = pd.date_range("2026-01-05", "2026-01-09", freq="B")

# a thinly-traded name: no print on 1/6 or 1/7
smallcap = pd.Series(
    [12.10, 12.05, 12.30],
    index=pd.to_datetime(["2026-01-05", "2026-01-08", "2026-01-09"]),
)

reindexed = smallcap.reindex(master_calendar)

# track which rows are real observations BEFORE filling -- ffill
# destroys that information, so capture it on the raw reindex
was_filled = reindexed.isna()

filled_price = reindexed.ffill()

panel = pd.DataFrame({"price": filled_price, "was_filled": was_filled})
#             price  was_filled
# 2026-01-05  12.10       False
# 2026-01-06  12.10        True   <- phantom bar, not a real flat day
# 2026-01-07  12.10        True   <- phantom bar
# 2026-01-08  12.05       False
# 2026-01-09  12.30       False

# a naive return calc would show 0.0 on both phantom days -- mask
# them out (or NaN the return) before feeding a backtest or feature
ret = panel["price"].pct_change()
ret_clean = ret.mask(panel["was_filled"])`,
    trap: `Computing returns straight off the forward-filled price series without checking which rows were actually filled -- every phantom day shows a return of exactly 0.0, which looks like real (if boring) market data rather than "this asset didn't trade."`,
    followUp: `Your smallcap is illiquid enough that it sometimes goes 5+ trading days without a print. At what point does forward-filling become actively wrong rather than a reasonable convenience -- and what's the alternative? (Past a chosen staleness threshold, stop filling and either drop the name from that day's universe or explicitly mark it untradable rather than pretending a price still holds.)`,
  },
  {
    id: "qr-calendars-20260930-leap-day-lookback",
    module: "calendars",
    title: "Feb 29 quietly breaks a hardcoded one-year-ago DateOffset lookback",
    difficulty: "core",
    question: `A feature computes a trailing one-year return using date - pd.DateOffset(years=1) as the lookback date. On February 29, 2024, this resolves to February 28, 2023 without error. Six months later, someone reuses the same helper going the other direction on a Feb 28-anchored date and gets a different kind of surprise. What's DateOffset actually doing at a leap-day boundary, and where can it bite?`,
    thinking: `pd.DateOffset(years=1) doesn't literally mean "365 or 366 days later," it means "same month and day, one calendar year later," and it borrows dateutil's clamping rule for a target date that doesn't exist: Feb 29 plus or minus one year lands on Feb 28 of the other year, silently, no error, no NaT. That's usually the behavior you want for calendar-anchored logic, but it means a lookback and its "reverse" aren't always exact inverses -- Feb 28 2023 plus one year rolls forward to Feb 28 2024, not back to Feb 29 2024, so a round trip through a leap day loses a day asymmetrically. The general lesson: any DateOffset arithmetic anchored on Feb 29 needs an explicit decision about what "the corresponding date" means in a non-leap year, because the library's default clamp is defensible but easy to forget you're relying on.`,
    answer: `DateOffset(years=1) shifts by calendar year and day-of-month, clamping to the nearest valid date when the target doesn't exist -- so Feb 29 minus or plus one year silently becomes Feb 28, with no error or NaT. That clamp makes the operation asymmetric: going forward from Feb 28 doesn't reproduce Feb 29. Any lookback or roll-forward logic anchored on a Feb 29 date needs an explicit, documented choice for what "one year later" means in a non-leap year, rather than relying on the library's silent default.`,
    python: `import pandas as pd

leap_day = pd.Timestamp("2024-02-29")

one_year_back = leap_day - pd.DateOffset(years=1)
# 2023-02-28 -- silently clamped, no NaT, no warning

roll_forward_again = one_year_back + pd.DateOffset(years=1)
# 2024-02-28, NOT 2024-02-29 -- the round trip lost the leap day,
# because clamping only happens going INTO the non-existent date,
# not coming back out of it

# a lookback feature computed this way for a Feb-29 signal date
# silently uses Feb 28 of the prior year as "one year ago" --
# defensible, but only if it was a deliberate choice, not an accident
lookback_dates = pd.Series([leap_day]) - pd.DateOffset(years=1)

# if your convention instead wants a fixed 365-day lookback (ignoring
# the calendar-anchored clamp entirely), use Timedelta, not DateOffset
fixed_365 = leap_day - pd.Timedelta(days=365)
# 2023-03-01 -- a DIFFERENT date than the DateOffset version, because
# 2024 is a leap year and Timedelta counts raw days, not calendar years`,
    trap: `Assuming date - DateOffset(years=1) and then + DateOffset(years=1) is always a true round trip. It silently is not, across any Feb 29 boundary -- the asymmetry is easy to miss because it only shows up one day out of 1,461, and code review rarely tests that exact date.`,
    followUp: `Your lookback window is actually supposed to be "exactly 252 trading days ago," not "one calendar year ago." Does the DateOffset(years=1) vs Timedelta(days=365) distinction even matter once you switch to a trading-day-count lookback instead? (No -- once you index by trading-day offset against a real exchange calendar rather than calendar-date arithmetic, the leap-day clamping question disappears entirely, since you're counting sessions, not calendar years.)`,
  },
  {
    id: "qr-calendars-20261001-dst-fallback-duplicate-hour",
    module: "calendars",
    title: "DST fall-back creates a duplicate wall-clock hour in intraday timestamps",
    difficulty: "core",
    question: `You're joining two intraday feeds on their local wall-clock timestamp (tz "America/New_York") around the first Sunday in November. One ticker's trades near 1:30am local time join to TWO different rows instead of one on the other feed. Markets are closed at 1:30am anyway, but the same bug shows up in a different form during exchange hours in other timezones. What's happening, and how do you avoid it?`,
    thinking: `Daylight saving time fall-back makes clocks repeat an hour -- in US Eastern time, 1:30am happens twice on that one Sunday, once before the clocks move back and once after, and those two instants are an hour apart in real (UTC) time but identical in naive wall-clock time. If you store or join on naive local timestamps (or a tz-aware timestamp without disambiguation), "1:30am" is genuinely ambiguous and pandas either raises or, if you've suppressed that, silently picks one occurrence -- any join keyed on that string collides two distinct real-world instants into one key. The fix is structural, not a special case for November: do all storage, joins, and arithmetic in UTC (or another fixed-offset zone with no DST), and only convert to local wall-clock time at the final display/reporting layer, after all the real computation is done. A market that observes DST transitions during its own trading hours (several non-US exchanges do, at different calendar dates than the US) has the exact same ambiguity, just on a different date -- it's a property of any tz with DST, not a US-November special case.`,
    answer: `DST fall-back makes one wall-clock hour occur twice, so a naive local timestamp like "1:30am" doesn't uniquely identify a real instant on that one day -- joining or storing data keyed on local time collides two different UTC instants into one ambiguous key. Store and join everything in UTC (a fixed-offset zone with no DST transitions), and only localize to wall-clock time for final display. This isn't a November-only edge case: any exchange timezone that observes DST has the identical ambiguity on its own transition date.`,
    python: `import pandas as pd

# naive local timestamps around the US fall-back transition are
# genuinely ambiguous -- 1:30am occurs twice on this date
ambiguous = pd.Timestamp("2026-11-01 01:30:00")

try:
    ambiguous.tz_localize("America/New_York")
except Exception as e:
    print("ambiguous time error:", type(e).__name__)

# resolving ambiguity requires saying which occurrence you mean
before_fallback = ambiguous.tz_localize("America/New_York", ambiguous=True)
after_fallback = ambiguous.tz_localize("America/New_York", ambiguous=False)
print(before_fallback.tz_convert("UTC"))  # 2026-11-01 05:30:00+00:00
print(after_fallback.tz_convert("UTC"))   # 2026-11-01 06:30:00+00:00
# one hour apart in UTC, identical in naive local time -- this is
# exactly why local-time joins are unsafe across a DST boundary

# the structural fix: never store or join on naive/local time at all
utc_series = pd.Series(
    pd.date_range("2026-11-01 05:00", periods=4, freq="30min", tz="UTC")
)
local_display_only = utc_series.dt.tz_convert("America/New_York")
# join feeds on utc_series; use local_display_only only for a report`,
    trap: `Suppressing a tz_localize ambiguity error with a blanket ambiguous="infer" or ambiguous=True without checking whether that default actually matches the join partner's convention. Silencing the error doesn't resolve the underlying collision -- it just picks one of the two true instants without you noticing which.`,
    followUp: `Your feed vendor sends timestamps as naive strings with no timezone marker at all, and you don't know if they're already in UTC or in exchange local time. How would you even detect a fall-back collision in that data? (Look for a day where the naive timestamp sequence is non-monotonic or repeats an hour-of-day block twice in sorted order -- that pattern is a strong signal the source is naive local time spanning a fall-back date, and you need vendor confirmation before trusting any join on it.)`,
  },
  {
    id: "qr-calendars-20261002-grouper-monthly-per-ticker",
    module: "calendars",
    title: "pd.Grouper for a combined ticker-and-month group-by without an index",
    difficulty: "core",
    question: `You have a long panel on a plain integer RangeIndex with columns date, ticker, and daily pnl, and you want each ticker's TOTAL pnl per calendar month, without first setting date as the index. Your first attempt, df.groupby(["ticker", df["date"].dt.month])..., gets month confused across different years. What's the right tool, and what does it buy you over the index-based resample you've used before?`,
    thinking: `The month-number bug is real: .dt.month returns 1 through 12 and throws away the year, so January 2025 and January 2026 silently collapse into the same group. pd.Grouper is the groupby-native answer to the problem resample solves for an index -- it lets you group by a time frequency ("ME" for month-end, "W" for week, etc.) using a COLUMN directly, as one key alongside an ordinary categorical key like ticker, with no DatetimeIndex required. Under the hood it still buckets by actual calendar month-and-year, so there's no year-collision bug. The real payoff over plain resample is composability: you can hand pd.Grouper(key="date", freq="ME") into the same groupby call as "ticker", giving a genuine two-key group-by-ticker-and-month in one pass -- something index-only resample can't do alongside a second categorical key.`,
    answer: `Use groupby(["ticker", pd.Grouper(key="date", freq="ME")]). Grouper is resample's bucketing logic exposed as a regular groupby key: it buckets a datetime COLUMN by calendar frequency correctly across years, unlike .dt.month, without requiring a DatetimeIndex -- and because it's just another groupby key, it composes with ticker for a true two-key group-by-ticker-and-month in a single pass, which index-only resample can't do alongside a second categorical key.`,
    python: `import pandas as pd

pnl = pd.DataFrame({
    "date":   pd.to_datetime(["2025-01-15", "2025-01-20", "2026-01-10", "2026-02-05"]),
    "ticker": ["AAPL", "MSFT", "AAPL", "AAPL"],
    "pnl":    [100.0, 50.0, 200.0, -30.0],
})

# WRONG: .dt.month collapses different years into the same bucket
bad = pnl.groupby(["ticker", pnl["date"].dt.month])["pnl"].sum()
# AAPL's Jan 2025 (100) and Jan 2026 (200) get summed together as "month 1" -- 300

# RIGHT: Grouper buckets by real calendar month, year included, no index needed
monthly = pnl.groupby(["ticker", pd.Grouper(key="date", freq="ME")])["pnl"].sum()
# (AAPL, 2025-01-31)  100.0
# (AAPL, 2026-01-31)  200.0   <- correctly separate from 2025
# (AAPL, 2026-02-28)  -30.0`,
    trap: `Reaching for .dt.month or .dt.quarter as a quick groupby key on multi-year data. It silently fuses the same calendar period across every year into one bucket -- the code runs, returns plausible-looking numbers, and the bug only surfaces once someone notices two years are missing from the output entirely.`,
    followUp: `How would you adapt this to group by calendar WEEK instead, and what subtlety do you need to watch for at year boundaries? (ISO week 1 of one year can start in late December of the prior year, so a naive .dt.isocalendar().week grouping has the same year-collision problem Grouper("W") avoids by anchoring on the actual date, not a bare week number.)`,
  },
  {
    id: "qr-calendars-20261003-busday-offset-vs-custombusinessday",
    module: "calendars",
    title: "numpy busday_offset vs pandas CustomBusinessDay: two holiday calendars that can quietly disagree",
    difficulty: "hard",
    question: `You need to shift every trade date forward by one business day, skipping weekends and a list of exchange holidays. One teammate uses numpy.busday_offset with a holidays array; another uses a pandas Timestamp plus pd.offsets.CustomBusinessDay(holidays=...). Both seem to "work." Where could they silently diverge?`,
    thinking: `Both tools implement the same idea -- skip weekends and a holiday set -- but they're two independent implementations with different defaults, so "same idea" doesn't guarantee "same answer" once edge cases show up. numpy.busday_offset raises by default if the STARTING date itself is a holiday or weekend, unless you pass an explicit roll= argument, whereas pandas' CustomBusinessDay rolls forward through a holiday with no error, ever -- so a date-on-a-holiday test case crashes in one tool and passes silently in the other. The second divergence is calendar maintenance: a hardcoded holidays array goes stale the moment the exchange announces a one-off closure, while a calendar object pulled from a maintained package gets updated upstream. Treat the two as needing the SAME holiday source and the SAME roll convention explicitly, never "close enough."`,
    answer: `They diverge in two ways. First, behavior on a holiday itself: numpy.busday_offset raises unless you pass roll=, while pandas' CustomBusinessDay silently rolls forward through any holiday -- a test case landing exactly on a holiday crashes one tool and passes the other with no error. Second, calendar drift over time: a one-off market closure added to one tool's holiday list but not the other's produces a one-day-off shift only on that specific date. Fix: one shared holiday source feeding both, and an explicit roll convention chosen everywhere.`,
    python: `import numpy as np
import pandas as pd

holidays = ["2026-01-01", "2026-12-25"]   # one shared source of truth

# numpy: landing ON a holiday raises unless you choose a roll policy
try:
    np.busday_offset("2026-01-01", 1, holidays=np.array(holidays, dtype="datetime64[D]"))
except ValueError as e:
    print("numpy raised:", e)

# explicit roll makes numpy match what pandas does silently below
fixed = np.busday_offset("2026-01-01", 1, roll="forward",
                          holidays=np.array(holidays, dtype="datetime64[D]"))
print(fixed)   # rolls onto the next business day first, THEN adds one

# pandas: CustomBusinessDay rolls through a holiday with no error, ever
cbd = pd.offsets.CustomBusinessDay(holidays=pd.to_datetime(holidays))
shifted = pd.Timestamp("2026-01-01") + cbd
print(shifted)   # same answer as numpy with roll="forward" -- by luck, not guarantee

# the real risk: two DIFFERENT holiday lists feeding the two tools
stale_holidays = ["2026-01-01"]   # a later-announced closure never got added here
cbd_stale = pd.offsets.CustomBusinessDay(holidays=pd.to_datetime(stale_holidays))
# any date shifted across the missing holiday is now off by one day, silently,
# and only on that specific date -- the kind of bug that survives most unit tests`,
    trap: `Writing a unit test that only shifts dates comfortably inside a month, never ON a holiday or adjacent to one. Both tools pass easily on "normal" dates; the disagreement concentrates entirely on holiday-adjacent edge cases that a lazy test suite never reaches.`,
    followUp: `The exchange announces a one-off emergency closure (say, a weather shutdown) with a week's notice. What breaks if your holiday list is a hardcoded array checked into the repo versus pulled from a maintained calendar package at runtime?`,
  },
  {
    id: "qr-calendars-20261004-fx-t2-good-business-day-both-currencies",
    module: "calendars",
    title: "FX spot settlement date: T+2 that's a good business day in BOTH currencies",
    difficulty: "core",
    question: `You're computing the settlement (value) date for a EUR/USD spot trade executed on a Thursday, using a naive T+2 = trade_date + 2 business days rule off a single calendar. The following Monday is a US holiday but not a Eurozone holiday. What's wrong with settling off one calendar, and how should the spot date actually be computed?`,
    thinking: `FX settlement has to actually clear in both currencies' payment systems, so the spot date must be a good business day in BOTH centers involved, not just one -- a date that's fine in TARGET (the Eurozone settlement calendar) but closed in the US Fedwire system cannot settle the USD leg, and vice versa. The correct rule rolls the T+2 date forward (never backward) until it lands on a day open in both calendars simultaneously, which can push settlement later than either calendar alone would suggest. Computing T+2 off whichever single calendar is more convenient to load silently produces a settlement date that's actually a holiday on the other leg -- in a backtest that just looks like a date-alignment detail, but operationally it would mean a trade that can't actually clear on the day you assumed.`,
    answer: `The settlement date must be a business day on both currencies' calendars simultaneously -- intersect both centers' holiday schedules, then roll the naive T+2 date forward until it lands on a day open in both. A single-calendar T+2 can quietly return a date that's a holiday in the other currency, which would fail to actually settle in practice even though nothing in the calculation itself ever raises a flag.`,
    python: `import pandas as pd

trade_date = pd.Timestamp("2026-10-01")       # a Thursday
us_holidays = {pd.Timestamp("2026-10-05")}    # Monday: US holiday, NOT a Eurozone holiday
eur_holidays: set[pd.Timestamp] = set()       # Eurozone is open that Monday

def add_business_days(start: pd.Timestamp, n: int, holidays: set[pd.Timestamp]) -> pd.Timestamp:
    d = start
    while n > 0:
        d += pd.Timedelta(days=1)
        if d.weekday() < 5 and d not in holidays:
            n -= 1
    return d

# naive single-calendar T+2: a trader only checks the EUR calendar, where Monday is fine
naive = add_business_days(trade_date, 2, eur_holidays)
print(naive)  # Mon Oct 5 -- EUR calendar says this is fine, but it IS a US holiday

def fx_spot_date(start: pd.Timestamp, us_hol: set, eur_hol: set) -> pd.Timestamp:
    # T+2 business days against the UNION of both calendars, then roll forward
    # until the candidate is good in both centers at once
    candidate = add_business_days(start, 2, us_hol | eur_hol)
    while candidate.weekday() >= 5 or candidate in us_hol or candidate in eur_hol:
        candidate += pd.Timedelta(days=1)
    return candidate

print(fx_spot_date(trade_date, us_holidays, eur_holidays))  # Tue Oct 6 -- first day good in both`,
    trap: `Computing T+2 off whichever calendar is more convenient to load (often just the trader's own exchange calendar) and assuming it generalizes to a cross-currency instrument. It only works for a single-currency instrument; any FX pair needs the intersection of both centers' calendars.`,
    followUp: `How does this change for a currency pair involving a non-T+2 convention, like USD/CAD, which conventionally settles T+1?`,
  },
  {
    id: "qr-calendars-20261005-futures-roll-calendar-vs-volume",
    module: "calendars",
    title: "Futures contract roll: calendar-based fixed offset vs volume/open-interest crossover roll dates",
    difficulty: "core",
    question: `You're building a continuous front-month futures price series and need to decide when to roll from the expiring contract to the next one. One teammate wants to roll a fixed N business days before expiration, another wants to roll on the day open interest (the second contract's outstanding contract count) first exceeds the front contract's. What's the tradeoff, and why can a fixed calendar rule and a volume-based rule roll on genuinely different dates for the same contract?`,
    thinking: `A calendar-based roll (fixed N business days before expiry) is simple, fully deterministic from a calendar alone, and trivially point-in-time safe -- you know the roll date years in advance with no data dependency at all. But it assumes every contract's liquidity migrates from front to next month on the same schedule every cycle, which isn't true: liquidity migration speed varies with the underlying's seasonality, event calendar, and even that specific cycle's positioning. A volume/open-interest crossover roll tracks actual trading activity, so it rolls you into the contract the market has actually moved to, reducing the risk of marking your "front month" series off a contract that's gone thin and hard to trade at size. The cost is that the crossover date is itself noisy day to day and isn't known until you see each day's open interest print, so the rule needs smoothing (e.g., requiring the crossover to hold for several consecutive days) to avoid flip-flopping back and forth near the crossover point.`,
    answer: `A calendar roll is simple and fully known in advance -- it rolls every cycle on the same fixed offset before expiry, with zero data dependency, but assumes liquidity migrates on an identical schedule every time, which it doesn't. A volume/open-interest crossover roll tracks where trading activity actually moved, keeping your continuous series on the genuinely liquid contract, at the cost of a noisier, data-dependent roll date that needs a persistence filter (several consecutive days past crossover) to avoid flip-flopping right at the crossover point.`,
    python: `import pandas as pd

dates = pd.date_range("2026-10-01", periods=10, freq="B")
oi_front = pd.Series([50000, 48000, 44000, 39000, 33000, 27000, 21000, 16000, 12000, 9000], index=dates)
oi_next = pd.Series([8000, 10000, 14000, 19000, 25000, 30000, 36000, 41000, 46000, 51000], index=dates)

# calendar rule: roll a fixed 5 business days before "expiry" (end of this window)
expiry = dates[-1]
calendar_roll_date = expiry - pd.tseries.offsets.BDay(5)
print("calendar roll:", calendar_roll_date.date())

# volume/OI crossover rule, with a 2-day persistence filter to avoid flip-flopping
crossed = oi_next > oi_front
persisted = crossed & crossed.shift(1).fillna(False)
crossover_roll_date = persisted[persisted].index.min()
print("OI-crossover roll:", crossover_roll_date.date())
# the two rules can land on different days -- the crossover can lead or lag the fixed offset`,
    trap: `Treating the fixed-offset calendar roll as "the safe default" because it needs no live data, while ignoring that it can roll you out of a still-liquid front contract early, or leave you marked on a thinning contract late, in exactly the cycles where that matters most (e.g. a weather-driven commodity cycle with unusual positioning).`,
    followUp: `How would you build a continuous price series that stays comparable across rolls, given that the front and next contracts trade at different absolute price levels on the roll date (contango or backwardation)?`,
  },
  {
    id: "qr-calendars-20261006-dst-ambiguous-fallback",
    module: "calendars",
    title: "tz_localize on a DST fall-back day: the ambiguous hour that exists twice",
    difficulty: "warmup",
    question: `You're localizing a column of naive timestamps (no timezone attached) to America/New_York so you can align intraday fills with an exchange calendar. One night a year, clocks fall back an hour and the local time between 1:00 and 2:00 AM happens twice. What does tz_localize do by default when it hits one of those naive timestamps, and why does it matter even for a desk that only trades during the regular 9:30-4:00 session?`,
    thinking: `When US clocks fall back (first Sunday in November), the wall-clock hour from 1:00 to 2:00 AM happens twice -- once before the offset change, once after -- so a naive timestamp like "1:30 AM" is genuinely ambiguous about which of the two real instants it refers to. pandas's tz_localize raises by default (ambiguous="raise") rather than silently guessing, which is the right instinct, but exactly the kind of thing that only shows up once a year and can crash an overnight pipeline nobody is watching if it's not handled explicitly. Even if a desk never trades at 1:30 AM, any PIPELINE that touches a full day of naive timestamps -- end-of-day settlement processing, an overnight batch job reindexing a full calendar day -- will hit the ambiguous hour on fall-back day regardless of whether trading itself occurs then, because the ambiguity is a property of the timestamp, not of whether anyone was trading at that moment.`,
    answer: `tz_localize raises by default (ambiguous="raise") on a naive timestamp inside the hour that occurs twice on fall-back day, rather than guessing. It matters beyond intraday trading hours because any overnight batch job that reindexes or processes a full calendar day of naive timestamps -- not just live trading activity -- will pass through that ambiguous hour once a year regardless of when the desk actually trades, and an unhandled raise there can silently crash a scheduled job.`,
    python: `import pandas as pd

# fall-back day: Nov 1, 2026 -- clocks go back at 2:00 AM, so 1:00-2:00 AM
# local time happens twice (once at UTC-4, once at UTC-5)
ambiguous_ts = pd.Timestamp("2026-11-01 01:30:00")  # naive, no tz attached

try:
    ambiguous_ts.tz_localize("America/New_York")
except Exception as e:
    print("raised:", type(e).__name__)

# resolve explicitly: is this the FIRST occurrence (pre-transition, daylight
# time) or the SECOND (post-transition, standard time)?
first_occurrence = ambiguous_ts.tz_localize("America/New_York", ambiguous=True)
second_occurrence = ambiguous_ts.tz_localize("America/New_York", ambiguous=False)
print(first_occurrence.utcoffset(), second_occurrence.utcoffset())

# for a batch job reindexing a whole day, infer from surrounding context
# instead of guessing a single fixed answer for every ambiguous row
idx = pd.date_range("2026-11-01 00:00", "2026-11-01 03:00", freq="30min")
localized = idx.tz_localize("America/New_York", ambiguous="infer")
print(localized)`,
    trap: `Assuming ambiguous=True always means "the right answer," or reaching for a try/except that silently defaults to one side without checking which instant your source system actually meant. Guessing wrong shifts every downstream timestamp in that hour by exactly one hour, which is easy to miss since nothing else about the data looks broken.`,
    followUp: `Spring-forward day has the opposite problem -- a nonexistent local time (2:00-3:00 AM never happens as clocks jump forward). What does tz_localize do by default when it hits a naive timestamp inside that gap, and is the right handling the same as for the ambiguous fall-back hour?`,
  },
  {
    id: "qr-calendars-20261007-resample-label-closed",
    module: "calendars",
    title: "resample's label and closed: which end of the bar gets the timestamp",
    difficulty: "warmup",
    question: `You resample tick-level trade data into 5-minute bars with df.resample("5min").agg(...). Your colleague says the bar timestamped 09:35:00 should contain trades from 09:30:00 up to but not including 09:35:00. Does resample do that by default, and what controls it?`,
    thinking: `Two independent knobs decide this, and resample's defaults are easy to assume wrong. closed decides which boundary belongs to the interval -- "left" (the default for most offsets) means the bucket is [start, end), so the 09:35 bucket actually holds [09:30:00, 09:35:00) exactly as your colleague wants. label decides which boundary becomes the printed timestamp -- also "left" by default for most offsets, meaning that same bucket is STAMPED 09:30:00, not 09:35:00. So the default pairing already matches the colleague's description of which trades land in the bucket, but the stamp marks the bar's start, not its end -- a detail that silently breaks any later merge_asof or point-in-time join expecting the timestamp to mean "as of this moment, here is what just happened." If you want the stamp to read as "as of 09:35," you need label="right" explicitly.`,
    answer: `By default resample uses closed="left" and label="left" for most offsets, so the bucket holding trades from 09:30:00 up to (not including) 09:35:00 is stamped 09:30:00, not 09:35:00 -- the label marks where the window starts, not where it ends. If you want a bar timestamped by its end (common for point-in-time joins, since "as of 09:35" should mean data through 09:35), pass label="right" explicitly; closed controls which edge belongs to the bucket, label controls which edge is printed, and they're independent.`,
    python: `import pandas as pd

trades = pd.DataFrame(
    {"price": [100.0, 100.2, 100.1, 100.4]},
    index=pd.to_datetime([
        "2026-10-07 09:30:10", "2026-10-07 09:32:00",
        "2026-10-07 09:34:59", "2026-10-07 09:35:00",
    ]),
)

# default for most offsets: closed="left", label="left"
default = trades.resample("5min").count()
# the bucket [09:30:00, 09:35:00) holds the first THREE trades (09:35:00 itself
# starts the NEXT bucket since closed="left" excludes the right edge) --
# but it's STAMPED 09:30:00, the bucket's start, not its end

# label="right": same buckets, timestamp moved to the end instead
end_labeled = trades.resample("5min", label="right").count()
# now the bucket covering [09:30, 09:35) is stamped 09:35:00 --
# matches "as of 09:35, here's what happened in the preceding window"

print(default)
print(end_labeled)`,
    trap: `Assuming label="left" means the bucket is "centered" or that the stamp tells you when the bar closed. Feeding a left-labeled bar straight into a merge_asof against a point-in-time event feed silently matches the event to data that is actually five minutes STALE relative to what the timestamp implies -- the bar looks fresher than it is.`,
    followUp: `Your exchange's auction-only final bar is shorter than 5 minutes (market closes at 16:00, but the regular bucket boundaries happen to land there anyway) -- but what happens to a resample bucket near the END of your data that extends past the last real timestamp, and how would you detect a partial final bar before using it?`,
  },
  {
    id: "qr-calendars-20261008-rebalance-signal-on-holiday-friday",
    module: "calendars",
    title: "A weekly Friday rebalance signal lands on an exchange holiday",
    difficulty: "core",
    question: `Research computes a signal every Friday close; the desk rebalances at Monday's open. Your pipeline picks signal dates with df[df.index.dayofweek == 4]. One Friday is a market holiday (Good Friday). What happens to that week's rebalance, and what's the right fix?`,
    thinking: `dayofweek == 4 selects calendar Fridays by weekday LABEL, not actual trading sessions -- it has no idea whether the exchange was even open that day. On a holiday Friday there's no close price row at all for that date, so the filter simply returns nothing for that week: the rebalance doesn't fail loudly, it just silently vanishes, shrinking your sample by one observation without raising anything. It gets worse if an upstream step already forward-filled prices over the holiday gap, because then there IS a row stamped with that Friday's date, but its price is actually Thursday's, stale and mislabeled as fresh. The fix is to anchor the rebalance to "the last valid TRADING session of the week" using the real exchange calendar -- group by ISO week and take the last available row -- so a holiday Friday correctly resolves to Thursday's close instead of silently disappearing or masquerading as a fresh Friday price.`,
    answer: `dayofweek == 4 selects calendar Fridays by weekday label, with no awareness of whether the exchange was actually open -- on a holiday Friday there's no row, so that week's rebalance signal silently vanishes (or, if an upstream step forward-filled the gap, a stale Thursday price gets mislabeled as a fresh Friday one). Anchor to the exchange's real trading calendar instead: group dates by ISO week and take the last valid trading session in each week, so a holiday Friday correctly falls back to Thursday's close rather than disappearing or drifting.`,
    python: `import pandas as pd

# Good Friday (2026-04-03) is a US market holiday -- no NYSE session that day,
# so there is no row in the price series for it at all
closes = pd.Series(
    [101.0, 101.5, 102.0, 102.2],   # Mon-Thu of that week only
    index=pd.to_datetime(["2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02"]),
)

# WRONG: selecting by weekday label assumes every week HAS a Friday row
calendar_fridays = closes[closes.index.dayofweek == 4]
print(len(calendar_fridays))   # 0 -- that week's rebalance signal silently vanishes

# RIGHT: take the LAST trading session within each ISO week, whatever day it falls on
iso_week = closes.index.to_series().dt.isocalendar()[["year", "week"]]
last_session_per_week = closes.groupby([iso_week["year"], iso_week["week"]]).apply(
    lambda s: s.iloc[-1]
)
print(last_session_per_week)   # that week correctly resolves to Thursday's close`,
    trap: `Assuming a missing Friday row is harmless because the strategy "just skips a week." It doesn't skip cleanly -- it silently shifts that week's rebalance basis to whatever row a later join happens to pick up, which can mean Monday's post-holiday open getting paired against a signal that was never actually computed for that week.`,
    followUp: `Your rebalance calendar is generated once, at the start of the backtest, from a trading-calendar library's historical holiday list. What breaks if the exchange adds an unscheduled one-off closure partway through a live system that already cached that calendar?`,
  },
  {
    id: "qr-calendars-20261009-naive-now-in-utc-pipeline",
    module: "calendars",
    title: "pd.Timestamp.now() returns naive local machine time, silently breaking a UTC-based pipeline",
    difficulty: "warmup",
    question: `Your feature pipeline runs on a cloud server and stamps each batch with pd.Timestamp.now() to record "as of when this feature was computed," which later gets compared against UTC-timestamped market data for a staleness check. The staleness check sometimes fires incorrectly even right after a fresh run. What's wrong?`,
    thinking: `pd.Timestamp.now() (and datetime.now()) returns the local wall-clock time of whatever machine runs the code, with no timezone attached -- it is naive, not UTC, even though it "feels" like a safe default because the rest of your market data pipeline is already UTC-aware. If the server's local timezone isn't UTC -- common on a laptop, or a container defaulting to a region's local time -- the stamp is off by the UTC offset, and comparing a naive local timestamp against a UTC-aware market timestamp either raises on a strict comparison or, worse, silently compares the raw numbers if one side gets coerced, producing a staleness check that's wrong by exactly the offset. The fix is to always stamp with an explicit, timezone-aware call -- pd.Timestamp.now(tz="UTC") -- so every timestamp in the system carries the same, unambiguous reference frame, and to treat a tz-naive timestamp anywhere in the pipeline as a bug, not a convenience.`,
    answer: `pd.Timestamp.now() returns the local wall-clock time of whichever machine runs it, with no timezone attached -- it is not UTC by default. If the server's local zone isn't UTC, that stamp is off by the UTC offset from everything else in the pipeline, which is already UTC-aware, and comparing a naive timestamp against a tz-aware one produces a wrong or erroring staleness check. Always stamp with pd.Timestamp.now(tz="UTC") so every timestamp in the system shares one unambiguous reference frame.`,
    python: `import pandas as pd

# WRONG: naive local time -- "feels" fine, silently wrong on a
# server whose local timezone isn't UTC
stamp_naive = pd.Timestamp.now()
print(stamp_naive.tzinfo)   # None -- no timezone information at all

# market data arrives UTC-aware
market_ts = pd.Timestamp("2026-10-09 14:30:00", tz="UTC")

# comparing naive vs aware raises, rather than silently misbehaving --
# which sounds safe, but a try/except around it just hides the real bug
try:
    print(stamp_naive > market_ts)
except TypeError as e:
    print("comparison failed:", e)

# RIGHT: always stamp with an explicit, UTC-aware timestamp
stamp_utc = pd.Timestamp.now(tz="UTC")
print(stamp_utc.tzinfo)         # UTC
print(stamp_utc > market_ts)    # a real, meaningful comparison

# if a naive timestamp must be localized after the fact, be explicit
# about WHICH zone it was actually in -- never assume UTC by default
localized = stamp_naive.tz_localize("UTC")`,
    trap: `Wrapping the comparison in a try/except TypeError and treating a successful comparison as proof the timestamps are correct. tz-naive vs tz-aware comparisons raise, which is a loud failure that's easy to "fix" by coercing one side -- but tz_localize("UTC") on a naive timestamp that was actually local machine time doesn't convert it, it just mislabels the existing wrong number as if it were already UTC, which is worse than the original bug because it no longer raises anywhere.`,
    followUp: `Your staleness check runs fine in every local test but intermittently misfires only in the cloud deployment. What two pieces of information would you check first about the deployment environment specifically?`,
  },
  {
    id: "qr-calendars-20261010-freq-alias-deprecation",
    module: "calendars",
    title: "Frequency alias deprecation: 'M' becomes 'ME', 'Q' becomes 'QE'",
    difficulty: "warmup",
    question: `You pull up an old backtest notebook and resample(df, "M").last() throws a FutureWarning, or on a newer pandas an outright error, about a deprecated frequency alias. What changed, why, and what should replace "M" and "Q" going forward?`,
    thinking: `Think about what "M" ambiguously meant before: it described month-END frequency for resampling and date_range, but the bare letter never said so explicitly -- a reader had to already know the convention. Pandas disambiguated the whole family of frequency strings so every alias states whether it anchors to the start or end of the period: "ME" is month end, "MS" is month start, "QE" and "QS" the quarter equivalents, "YE" and "YS" replacing the old "A"/"AS" for years. This isn't cosmetic -- it forces you to say what you mean instead of relying on an implicit convention you or a future reader has to remember. The practical fix is a find-and-replace of bare "M"/"Q"/"A" frequency strings to their explicit *E or *S counterparts, matched to whatever the original code actually intended.`,
    answer: `Recent pandas renamed the ambiguous period-end aliases: "M" to "ME" (month end), "Q" to "QE" (quarter end), "A"/"Y" to "YE" (year end), with "MS"/"QS"/"YS" as the unchanged start-of-period counterparts. The old bare letters are deprecated because they didn't make start-vs-end explicit. Fix: replace resample("M") with resample("ME"), or with "MS" if the original intent was actually month-start, and audit every hardcoded frequency string in legacy notebooks the same way rather than assuming they all meant "end."`,
    python: `import pandas as pd

idx = pd.date_range("2024-01-01", periods=90, freq="D")
s = pd.Series(range(90), index=idx)

# old alias "M" meant month-END but didn't SAY so -- deprecated for exactly that reason
# s.resample("M").last()   # FutureWarning / error on current pandas

# explicit end-of-month alias -- this is what "M" used to silently mean
month_end = s.resample("ME").last()

# explicit start-of-month alias -- NOT what "M" meant, a different rebalance date
month_start = s.resample("MS").first()

print(month_end.index[:3])    # Jan 31, Feb 29, Mar 31 -- anchored to period END
print(month_start.index[:3])  # Jan 1, Feb 1, Mar 1    -- anchored to period START

# same disambiguation applies to quarters and years:
# "Q" -> "QE" (quarter end) / "QS" (quarter start)
# "A" or "Y" -> "YE" (year end) / "YS" (year start)`,
    trap: `Blindly replacing every old "M" with "ME" without checking whether the original code actually wanted month-start behavior -- common in signal-generation logic that rebalances on the first trading day of the month -- which silently shifts every rebalance date by roughly a month.`,
    followUp: `Your rebalance signal was built with resample("M") intending "last trading day of month," but a shift() elsewhere in the pipeline assumed month-start. How do you audit a legacy codebase for this kind of hidden assumption mismatch before just swapping the alias?`,
  },
  {
    id: "qr-calendars-20261011-combine-date-time-session-tz",
    module: "calendars",
    title: "Combining separate date and time-of-day columns into a tz-aware session timestamp",
    difficulty: "core",
    question: `A tick vendor ships two separate columns: trade_date (a date string, exchange-local calendar day) and trade_time (a time-of-day string like "14:32:07.500", also exchange-local). You need one tz-aware UTC timestamp per row for merging against a UTC-timestamped feed. Walk through building it correctly, especially around a DST transition day.`,
    thinking: `Resist the shortcut of parsing each column separately and adding them with a Timedelta, because combining a date and a time-of-day string is a case where the ORDER of operations around timezone localization matters. The two fields together describe one exchange-local wall-clock moment, so first combine them into a single naive local datetime, and only THEN apply tz_localize with the exchange's actual timezone -- never UTC directly, since the vendor's clock is local, not UTC. The sharp edge is a DST transition day: tz_localize resolves the correct offset for that zone's own DST rules, but only if you localize the already-combined naive value to the REAL exchange timezone. Localizing the date portion and the time portion separately and then adding them can resolve the offset differently for each piece, silently shifting the combined timestamp by exactly one hour on the transition day itself.`,
    answer: `Concatenate the date and time strings into one naive local datetime first, then tz_localize to the exchange's actual timezone (e.g. "America/New_York"), never straight to UTC since the vendor's clock is local. Only after that tz-aware step, tz_convert to UTC for the merge. Build the naive timestamp before localizing, not after -- localizing the date alone and the time alone separately and then adding them can silently shift the result by an hour on a DST transition day, since each localize call resolves its own offset independently.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "trade_date": ["2026-10-09", "2026-10-09"],
    "trade_time": ["09:31:00.100", "14:32:07.500"],
})

# combine date + time into ONE naive local string BEFORE any tz work
naive_local = pd.to_datetime(ticks["trade_date"] + " " + ticks["trade_time"])

# localize to the REAL exchange timezone -- not UTC -- then convert
exchange_local = naive_local.dt.tz_localize("America/New_York")
utc_ts = exchange_local.dt.tz_convert("UTC")
print(utc_ts)

# WRONG pattern to avoid: tz_localize the date column alone (midnight) and
# the time column alone, then add them as a Timedelta -- two independent
# localize calls straddling a DST boundary can each resolve the offset
# differently, silently shifting the combined timestamp by exactly one hour`,
    trap: `Localizing trade_date (as midnight) and trade_time (as a bare duration) to the exchange timezone independently and then summing them, rather than combining the strings first. Each localize call resolves DST offset independently, so on a transition day the two offsets can disagree, silently shifting the result by exactly one hour with no error raised.`,
    followUp: `The same vendor later adds a third column, trade_date_utc, redundantly. If trade_date_utc and your computed UTC timestamp disagree on exactly the days around a DST transition, which one do you trust, and how do you investigate?`,
  },
  {
    id: "qr-calendars-20261012-custombusinesshour-session",
    module: "calendars",
    title: "CustomBusinessHour: modeling a trading session that isn't midnight-to-midnight",
    difficulty: "core",
    question: `Your intraday backtest for a single-session futures product needs to know elapsed trading minutes since session open, but the product trades 09:30 to 16:15 ET, not midnight to midnight, and pandas' business-day offsets only know about whole days. How do you encode the actual trading HOURS, not just trading days?`,
    thinking: `CustomBusinessDay only tells you which calendar days count as trading days; it has no concept of a time-of-day boundary at all. CustomBusinessHour layers a start/end clock time on top of that same holiday calendar, so adding or subtracting it walks forward in real trading minutes, rolling over to the next valid session's open the moment it crosses the close -- correctly skipping weekends and holidays in the process. That's exactly what you want for "minutes since open" or "N trading hours from now" arithmetic. The trap: it assumes a SINGLE continuous session; a product with a lunch break or an overnight session needs two CustomBusinessHour instances or a purpose-built calendar, since one offset object can't represent a session with a gap in the middle.`,
    answer: `CustomBusinessDay only knows trading days, not trading hours. CustomBusinessHour adds a start/end clock time (e.g. 09:30 to 16:15) on top of the same holiday calendar, so date arithmetic correctly rolls across session boundaries, weekends, and holidays in real trading minutes. It assumes one continuous session, though -- a product with a lunch break needs two offsets stitched together, since a single CustomBusinessHour can't represent a gapped session.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessHour
from pandas.tseries.holiday import USFederalHolidayCalendar

session = CustomBusinessHour(
    start="09:30", end="16:15",
    calendar=USFederalHolidayCalendar(),   # skips weekends + US holidays too
)

open_time = pd.Timestamp("2026-10-12 09:30")
# "3 trading hours after open" rolls correctly even across a holiday/weekend
plus_3h = open_time + 3 * session
print(plus_3h)

# elapsed trading minutes since open for an arbitrary intraday timestamp:
now = pd.Timestamp("2026-10-12 11:05")
elapsed_minutes = (now - open_time).total_seconds() / 60
print(elapsed_minutes)   # 95.0 -- fine WITHIN one session, since no boundary was crossed`,
    trap: `Using CustomBusinessHour across a session that has a scheduled intraday gap (a lunch break, or an exchange with a split morning/afternoon session) -- the offset has no concept of a gap mid-session, so arithmetic that should skip the break silently treats it as tradable time.`,
    followUp: `How would you model a market like the Tokyo Stock Exchange, which trades 09:00-11:30 and 12:30-15:00 with a genuine lunch closure in between?`,
  },
  {
    id: "qr-calendars-20261013-southern-hemisphere-dst",
    module: "calendars",
    title: "Southern Hemisphere DST: Sydney's clock change happens on the opposite months from New York's",
    difficulty: "core",
    question: `You're aligning ASX (Sydney) trading hours with NYSE hours for an overnight futures strategy, using fixed UTC offsets for each exchange. The alignment is correct in January but drifts by an hour in April and again in October. What's going on?`,
    thinking: `Daylight saving time isn't a single global switch -- each hemisphere flips its clocks at the opposite time of year, because "spring forward" tracks each hemisphere's own spring. New York springs forward in March and falls back in November; Sydney, in the opposite hemisphere, does the reverse, springing forward in October and falling back in April. So the UTC gap between New York and Sydney isn't a constant 14 or 15 hours -- it changes FOUR times a year, not two, because the two cities' DST windows only partially overlap. A fixed-offset assumption works by coincidence whenever both exchanges happen to be in the same DST state, and breaks exactly in the handful of weeks each year when only one of them has flipped. The fix is to represent each exchange's local time with its own IANA tz-aware timestamp and let tz-aware arithmetic compute the true UTC gap on each date, never a hardcoded offset.`,
    answer: `DST flips at opposite times of year in each hemisphere, so the NY-Sydney UTC gap isn't constant -- it changes four times a year, not two, because their DST windows only partially overlap. A fixed offset is right most of the year by coincidence and wrong for a few weeks around each exchange's own transition. Fix it by keeping each exchange's timestamps tz-aware in its own IANA zone and letting tz-aware arithmetic derive the gap per date.`,
    python: `import pandas as pd

ny_open = pd.Timestamp("2026-04-15 09:30", tz="America/New_York")
sydney_open = pd.Timestamp("2026-04-15 10:00", tz="Australia/Sydney")

# tz-aware subtraction converts both to UTC internally -- no hardcoded offset needed
gap_april = sydney_open.tz_convert("UTC") - ny_open.tz_convert("UTC")
print(gap_april)  # NY is on DST (EDT), Sydney just left its own DST -- gap shifted from the "usual" value

ny_open_oct = pd.Timestamp("2026-10-15 09:30", tz="America/New_York")
sydney_open_oct = pd.Timestamp("2026-10-15 10:00", tz="Australia/Sydney")
gap_oct = sydney_open_oct.tz_convert("UTC") - ny_open_oct.tz_convert("UTC")
print(gap_oct)  # different again -- Sydney just entered its own DST while NY is still on EDT`,
    trap: `Hardcoding "Sydney is 14 hours ahead of New York" (or any single number) anywhere in alignment logic. It is true for part of the year and silently one hour off for the rest, and the wrong weeks change from year to year as each country's DST rules get tweaked.`,
    followUp: `Japan has no DST at all. How does that make aligning JPX to NYSE simpler in one respect but still trickier than it looks for a strategy spanning both?`,
  },
  {
    id: "qr-calendars-20261014-easter-relative-holidays",
    module: "calendars",
    title: "Easter-relative holidays (Good Friday) breaking a hardcoded fixed-date calendar",
    difficulty: "warmup",
    question: `Your US equities holiday list is a hand-maintained set of fixed month/day pairs -- "12-25", "01-01", and so on. NYSE is also closed every year on Good Friday. Why does that one holiday break your hardcoded approach specifically, and what's the fix?`,
    thinking: `Every other US market holiday you'd hardcode (New Year's Day, Independence Day, Christmas) sits on a FIXED calendar date, so a dict of month/day pairs works fine for those. Good Friday is different: it's defined relative to Easter Sunday, which itself is defined by a lunar-calendar rule (the first Sunday after the first full moon on or after the spring equinox) -- so its calendar date moves by roughly a month across years and there's no fixed month/day pair that's ever right two years running. A hardcoded list either silently omits it (treating a market holiday as a normal trading day in your calendar) or needs its date updated by hand every single year, which is exactly the kind of manual-maintenance trap that eventually gets missed. The fix is to compute Easter programmatically (pandas ships an Easter offset) and derive Good Friday as two days before it, rather than ever writing its date as a literal.`,
    answer: `Good Friday's calendar date isn't fixed -- it's defined relative to Easter, which follows a lunar rule, so it shifts by about a month year to year and can't be captured by a single hardcoded month/day pair. A hand-maintained holiday dict will either miss it or need manual updates every year. The fix is to compute it programmatically: pandas' Easter offset gives Easter Sunday for any year, and Good Friday is just two days earlier.`,
    python: `import pandas as pd
from pandas.tseries.offsets import Easter, Day

# Easter's date moves across years -- there is no fixed month/day for it
for year in (2025, 2026, 2027):
    easter_sunday = pd.Timestamp(f"{year}-01-01") + Easter()
    good_friday = easter_sunday - 2 * Day()
    print(year, "Easter:", easter_sunday.date(), "Good Friday:", good_friday.date())
# 2025 Easter: 2025-04-20   2026 Easter: 2026-04-05   2027 Easter: 2027-03-28
# Good Friday drifts by the same amount -- no fixed month/day pair covers all three

# AbstractHolidayCalendar lets you declare it as a RULE, not a literal date
from pandas.tseries.holiday import AbstractHolidayCalendar, GoodFriday

class NYSEHolidays(AbstractHolidayCalendar):
    rules = [GoodFriday]  # pandas already ships the Easter-relative rule

cal = NYSEHolidays()
print(cal.holidays(start="2025-01-01", end="2027-12-31"))`,
    trap: `Maintaining Good Friday as a hardcoded literal date that someone updates "once a year." The update gets missed one year, the calendar silently treats that Friday as a trading day, a forward-fill or merge_asof against the real exchange calendar goes one day out of alignment for every date after it, and nothing raises an error -- it just quietly misdates a stretch of history.`,
    followUp: `Thanksgiving and the day after it are fixed by a "Nth weekday of the month" rule rather than a fixed date or an Easter offset. How would you encode "fourth Thursday of November" as a rule instead of a literal date?`,
  },
  {
    id: "qr-calendars-20261015-semi-month-end-offset",
    module: "calendars",
    title: "SemiMonthEnd / freq='SM' for twice-a-month rebalance schedules",
    difficulty: "warmup",
    question: `Your desk rebalances twice a month: the 15th (or nearest valid day) and the last trading day of the month. You want to generate that exact date series for the next two years without hand-coding month lengths. What's the idiomatic pandas tool, and what's the gotcha around "nearest valid trading day"?`,
    thinking: `pandas ships a semi-monthly offset family for exactly this shape: freq="SM" anchors to the 15th and the calendar month-end by default (configurable via day_of_month on SemiMonthEnd directly), so date_range(freq="SM") hands you both dates per month without any manual day-counting. The gotcha is that SM only knows about the CALENDAR, not your exchange -- it happily returns a Saturday or a holiday as a "semi-month" date, because it has no concept of trading sessions at all. Every date that offset produces still needs an explicit roll onto a real exchange calendar (nearest business day, or nearest day in your actual holiday-aware trading-day index) before it's usable as a rebalance date, exactly the same discipline you'd apply to any other calendar-only pandas offset.`,
    answer: `Use pd.date_range(freq="SM") (or the SemiMonthEnd/SemiMonthBegin offset directly) to generate the 15th-and-month-end schedule in one call. The gotcha: SM is calendar-only and doesn't know about weekends or exchange holidays, so every date it returns still needs to be rolled onto the nearest real trading day using your actual holiday-aware calendar before you rebalance on it.`,
    python: `import pandas as pd

# freq="SM" anchors to the 15th and the calendar month-end by default
semi_monthly = pd.date_range("2024-01-01", "2024-03-31", freq="SM")
print(semi_monthly)
# DatetimeIndex(['2024-01-15', '2024-01-31', '2024-02-15', '2024-02-29', ...])

# SM only knows the CALENDAR, not your exchange -- some of these fall on a
# weekend or holiday. Roll each one onto the nearest real trading day instead.
trading_days = pd.bdate_range("2024-01-01", "2024-03-31")  # swap for a real exchange calendar in prod

def roll_to_trading_day(d, calendar):
    if d in calendar:
        return d
    pos = calendar.searchsorted(d)              # O(log n) nearest valid day on/after d
    return calendar[min(pos, len(calendar) - 1)]

rebalance_dates = [roll_to_trading_day(d, trading_days) for d in semi_monthly]
print(rebalance_dates)`,
    trap: `Assuming freq="SM" is already business-day aware because it "sounds" trading-oriented. It is purely calendar-based: a semi-month date landing on a weekend or holiday stays exactly where it fell, and every one of those raw dates needs an explicit roll onto a real trading-day calendar before use.`,
    followUp: `A semi-monthly date rolls onto a day that's also hit by an unscheduled trading halt, not a listed holiday. Does roll_to_trading_day catch that, and what would your calendar source need to add for it to?`,
  },
  {
    id: "qr-calendars-20261016-tz-localize-vs-tz-convert",
    module: "calendars",
    title: "tz_localize vs tz_convert: attaching a timezone to naive timestamps vs converting an already-aware one",
    difficulty: "warmup",
    question: `A CSV of exchange trade timestamps loads as naive datetimes, but the underlying numbers are actually already US/Eastern wall-clock time. You need everything in UTC to join against a UTC-timestamped feed. Calling .tz_convert("UTC") on the naive column raises an error. What should you call instead, and why does the distinction matter?`,
    thinking: `A naive timestamp has no timezone attached at all -- pandas has no idea what "09:30" means without being told. tz_localize assigns a timezone label to a naive timestamp WITHOUT changing the underlying clock numbers: it says "these digits already mean this zone." tz_convert instead takes a timestamp that is ALREADY timezone-aware and shifts its clock value to show the equivalent instant in a different zone. Since the loaded data is naive Eastern wall-clock, the correct order is tz_localize("US/Eastern") first -- attaching the correct label without altering any numbers -- then tz_convert("UTC") to actually shift the clock. pandas raises on tz_convert of naive data specifically because it refuses to guess which zone naive numbers mean; the real danger is working around that error by calling tz_localize("UTC") directly on the Eastern data, which also runs without raising but silently mislabels the same numbers as a different zone, shifting every timestamp by four or five hours depending on daylight saving.`,
    answer: `tz_localize attaches a timezone label to naive timestamps without changing their clock value -- it says "these numbers already mean this zone." tz_convert shifts an already timezone-aware timestamp to a different zone's equivalent instant. Since the loaded data is naive Eastern wall-clock, call tz_localize("US/Eastern") first, then tz_convert("UTC"). Swapping in tz_localize("UTC") directly on the Eastern data instead would also run without error, but it silently mislabels the same clock numbers as UTC, shifting every timestamp by four or five hours depending on daylight saving.`,
    python: `import pandas as pd

raw = pd.to_datetime(pd.Series(["2026-01-02 09:30:00", "2026-01-02 16:00:00"]))
print(raw.dt.tz)   # None -- naive, no timezone attached yet

# raw.dt.tz_convert("UTC")  # raises: pandas refuses to convert data with no timezone

# step 1: LABEL the naive numbers as what they already represent -- Eastern wall clock
eastern = raw.dt.tz_localize("US/Eastern")
print(eastern.tolist())   # same clock time, now tagged US/Eastern

# step 2: CONVERT the now-aware timestamps to the equivalent UTC instant
utc = eastern.dt.tz_convert("UTC")
print(utc.tolist())   # 09:30 Eastern becomes 14:30 UTC (EST) or 13:30 UTC (EDT)

# the bug: mislabeling instead of converting shifts the instant, not just its label
wrong = raw.dt.tz_localize("UTC")
print(wrong.tolist())   # still says 09:30 -- now claiming that was UTC all along`,
    trap: `Hitting the tz_convert error on naive data and "fixing" it by switching to tz_localize("UTC") since that line also runs without raising -- it silences the error without fixing the underlying mislabeling, and every downstream join is now off by four or five hours.`,
    followUp: `The feed's naive timestamps span a Daylight Saving fall-back day, where one local hour occurs twice. Does tz_localize raise on that ambiguous hour, and what parameter controls how it's resolved?`,
  },
  {
    id: "qr-calendars-20261017-us-uk-dst-transition-mismatch",
    module: "calendars",
    title: "US and UK shift clocks on different calendar dates, breaking a hardcoded 5-hour NYSE/LSE offset",
    difficulty: "core",
    question: `You align NYSE close (16:00 America/New_York) with LSE close (16:30 Europe/London) by hardcoding a 5-hour offset between Eastern and GMT/BST. For one week each spring and each fall, your aligned timestamps are off by an hour. Why, and how do you fix it properly?`,
    thinking: `The US and the UK don't flip their clocks on the same day. The US moves to daylight time on the second Sunday of March and back on the first Sunday of November; the UK (and the EU) moves on the last Sunday of March and the last Sunday of October. That mismatch creates a one-to-two week window each spring where the US has already sprung forward but the UK hasn't yet, and a similar window each fall -- during exactly those windows, the real offset between America/New_York and Europe/London is 4 hours instead of the usual 5, not because either clock skipped a beat but because they're not both in standard or both in daylight time simultaneously. A hardcoded timedelta of 5 hours bakes in an assumption that silently breaks for those transition weeks. The fix is to never hardcode the offset at all: localize each side to its own named tz-aware timestamp using pandas' tz_localize (which knows every country's own DST rules) and let tz_convert do the arithmetic, so the correct offset for that exact calendar date is always picked up automatically.`,
    answer: `The US and UK change clocks on different Sundays (US: second Sunday of March / first Sunday of November; UK: last Sunday of March / last Sunday of October), so for one-to-two-week windows each spring and fall the real ET-to-GMT offset is 4 hours, not the usual 5. Never hardcode the offset -- tz_localize each side to its own named timezone and use tz_convert, which applies each country's actual DST rule for that specific date.`,
    python: `import pandas as pd

# late March 2026: US has sprung forward (EDT, UTC-4), UK hasn't yet (still GMT, UTC+0)
nyse_close = pd.Timestamp("2026-03-20 16:00").tz_localize("America/New_York")
lse_close = pd.Timestamp("2026-03-20 16:30").tz_localize("Europe/London")

# convert both to a common zone (UTC) instead of trusting a hardcoded offset --
# tz_convert looks up the real rule for THIS specific date, not an average offset
gap = nyse_close.tz_convert("UTC") - lse_close.tz_convert("UTC")
print(gap)
# 0 days 03:30:00 -- NOT the 4:30 you'd get by assuming a flat 5-hour ET/GMT gap,
# because on this date the US is already in EDT (UTC-4) while the UK is still GMT (UTC+0)`,
    trap: `Hardcoding a 5-hour "Eastern to GMT" offset works for roughly 48 weeks a year and then quietly misaligns every joined row for the one-to-two week transition windows -- a bug that's invisible in a quick sanity check because it only shows up a few specific weeks per year.`,
    followUp: `Your universe adds a Tokyo-listed name. Japan doesn't observe daylight saving at all. What does that do to the number of distinct offset regimes you need to handle across a NYSE/LSE/TSE alignment over a full year?`,
  },
  {
    id: "qr-calendars-20261018-pytz-vs-zoneinfo-historical-dst",
    module: "calendars",
    title: "pytz vs zoneinfo: diverging historical DST rules for the same timezone name",
    difficulty: "hard",
    question: `You localize a timestamp from 2015 to "America/Sao_Paulo" using pandas, and get a different UTC offset depending on whether your environment's tz data library is pytz or the newer zoneinfo-backed data. Why would the SAME historical date and the SAME named timezone give two different answers depending on which backend is active, and what should you actually trust?`,
    thinking: `Think of a named timezone like "America/Sao_Paulo" not as a fixed offset but as a pointer into the IANA tz database, which gets updated periodically as countries change their DST policy, sometimes retroactively for past years when a government announces a late policy change. Brazil repeatedly adjusted and then abolished its DST entirely (as of 2019), and different installed versions of the tz database compiled into pytz versus the OS-level zoneinfo data can simply be out of date relative to each other, especially in a Docker image frozen at build time. The SAME code, the SAME historical date, can genuinely give two different offsets if the two backends shipped with different tzdata release versions -- this isn't a pandas bug, it's a data-freshness problem one level below pandas. The fix isn't picking pytz or zoneinfo as inherently "more correct" -- it's making sure whichever backend you use has an up-to-date tzdata install, and treating a stale image's tz rules as a real source of silent historical misalignment, the same way you'd treat a stale holiday calendar.`,
    answer: `A named timezone isn't a fixed offset, it's a pointer into the IANA tz database, which gets updated (sometimes retroactively) as countries change DST policy -- Brazil abolished DST in 2019 after years of on-and-off changes. If pytz and zoneinfo were compiled against different tzdata release versions, they can legitimately disagree on a historical offset. Neither backend is "more correct" by default; the fix is keeping tzdata current wherever your code runs, and treating an old image's tz rules as a real source of silent historical misalignment.`,
    python: `import pandas as pd
from importlib import metadata

# the tzdata package version actually installed, not the pandas/python version --
# this is the thing that can legitimately differ across two environments
try:
    print(metadata.version("tzdata"))
except metadata.PackageNotFoundError:
    print("system tzdata in use, not the pip 'tzdata' package")

ts = pd.Timestamp("2015-10-20 12:00")
localized = ts.tz_localize("America/Sao_Paulo")
print(localized, localized.utcoffset())
# -02:00 (DST) or -03:00 (standard), depending on which tzdata rules this
# environment's zoneinfo/pytz backend was built against for that historical date`,
    trap: `Treating a UTC-offset mismatch between two environments as a pandas or code bug and debugging the join logic, when the actual cause is a stale tzdata package in one of the two environments -- upgrading the tzdata package (or an OS package update) fixes it, not a code change.`,
    followUp: `Your production container was built six months ago and a country just announced a DST policy change effective next month. What's your actual process for making sure a frozen image's tz rules don't silently drift out of date?`,
  },
  {
    id: "qr-calendars-20261019-freq-b-business-day-ignores-holidays",
    module: "calendars",
    title: "pd.date_range(freq='B') only skips weekends -- it has no idea what a holiday is",
    difficulty: "warmup",
    question: `You build a daily trading calendar with pd.date_range(start, end, freq="B") to reindex a US equities panel, and it runs without error. A teammate points out that Thanksgiving Day and Christmas Day both show up as valid trading days in the output. What's freq="B" actually doing, and what should you use instead?`,
    thinking: `freq="B" means exactly one thing in pandas: skip Saturday and Sunday. It is purely a day-of-week rule, with zero knowledge of any holiday calendar -- it will happily include July 4th, Thanksgiving, Christmas, or any other exchange holiday as long as that date falls Monday through Friday, because nothing in "B" ever checks a holiday list. This matters a lot for reindexing: if you reindex a real market-data panel (which has no rows on actual holidays) onto a "B"-frequency date range, every holiday becomes a new row that didn't exist in the source data, and depending on your fill method it either introduces a row of NaN you have to remember to drop, or -- worse -- gets forward-filled with the prior day's price, silently manufacturing a fake "trading day" with real-looking data that never happened.`,
    answer: `freq="B" only excludes Saturday and Sunday -- it has no concept of holidays at all. To get a real trading calendar, use pandas' CustomBusinessDay with an actual holiday calendar (a specific exchange calendar, or USFederalHolidayCalendar as a rough approximation) so exchange holidays are excluded the same way weekends are. Reindexing onto a plain "B" range silently invents rows on real holidays, which then either show up as NaN or get forward-filled into fake trading days with believable-looking data.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay
from pandas.tseries.holiday import USFederalHolidayCalendar

# WRONG: "B" only skips weekends -- Thanksgiving (a Thursday) survives untouched
weekday_only = pd.date_range("2026-11-23", "2026-11-27", freq="B")
print(weekday_only)
# includes 2026-11-26 (Thanksgiving), because Thursday isn't a weekend

# CORRECT: a business-day offset that also knows about holidays
us_holidays = CustomBusinessDay(calendar=USFederalHolidayCalendar())
real_trading_days = pd.date_range("2026-11-23", "2026-11-27", freq=us_holidays)
print(real_trading_days)
# excludes 2026-11-26 -- a real holiday, not just a weekend`,
    trap: `USFederalHolidayCalendar is a reasonable approximation but isn't the same list as a specific exchange's actual holiday calendar -- NYSE closes for Good Friday, which isn't a federal holiday at all -- so for real trading-day alignment use the exchange's own calendar rather than assuming the federal list lines up exactly.`,
    followUp: `NYSE sometimes has a scheduled early close (1pm) the day after Thanksgiving, which is still a full trading day, just a shorter session. Does a "trading days" calendar built from CustomBusinessDay alone tell you anything about early closes, and would that matter for a signal that fires near the close?`,
  },
  {
    id: "qr-calendars-20261020-tz-localize-nonexistent-spring-forward",
    module: "calendars",
    title: "tz_localize's nonexistent= parameter: the spring-forward hour that doesn't exist at all",
    difficulty: "hard",
    question: `You tz_localize a batch of naive timestamps to "America/New_York" and one row raises a NonExistentTimeError for 2026-03-08 02:30:00. The data isn't corrupted -- what's actually going on with that specific timestamp, and how do you decide what to do with it?`,
    thinking: `On the day clocks spring forward (US: second Sunday of March), the local clock jumps straight from 1:59:59 to 3:00:00 -- the entire 2:00-2:59 hour of wall-clock time simply never happens in that zone that day. A naive timestamp of 02:30:00 on that date isn't ambiguous (two possible instants, like the fall-back case) -- it's referring to a wall-clock moment that doesn't exist on any clock, so tz_localize can't map it to any real instant by default and raises. This usually means the upstream timestamp itself is wrong (manually entered, or computed by naive date arithmetic that doesn't know about DST) rather than a real event -- a real exchange feed timestamp would never actually be stamped in the missing hour. The nonexistent= parameter controls what pandas does instead of raising, but before picking one, it's worth treating the trigger itself as a flag to investigate the generating process, not just silently papering over it.`,
    answer: `The 2:00-2:59am hour simply doesn't exist in America/New_York on the day clocks spring forward -- the clock jumps from 1:59:59 straight to 3:00:00 -- so a naive timestamp inside that gap can't map to any real instant, and tz_localize raises by default instead of guessing. This usually signals a bad upstream timestamp (naive date arithmetic that ignores DST) rather than a real event. The nonexistent= parameter ("shift_forward", "shift_backward", or "NaT") controls the fallback, but the right first move is investigating why that timestamp was ever generated, not picking a fallback that silently hides it.`,
    python: `import pandas as pd

spring_forward = pd.Timestamp("2026-03-08 02:30:00")

# raises NonExistentTimeError by default -- 2:30am never ticks on this date
# spring_forward.tz_localize("America/New_York")

# shift_forward: treat it as if the clock jump happened slightly earlier,
# landing on the first valid instant after the gap
shifted = spring_forward.tz_localize("America/New_York", nonexistent="shift_forward")
print(shifted)   # 2026-03-08 03:30:00-04:00

# mark it unresolvable instead of guessing a replacement instant
unresolved = spring_forward.tz_localize("America/New_York", nonexistent="NaT")
print(unresolved)   # NaT -- forces you to handle it explicitly downstream`,
    trap: `Reflexively setting nonexistent="shift_forward" on every batch to silence the error, without checking whether the timestamps landing in that gap are a data-quality signal (bad naive arithmetic upstream) rather than something that needs a sensible real-world fallback at all.`,
    followUp: `The same batch also has naive timestamps that fall in the ambiguous repeated hour on the FALL-back date, where 1:30am happens twice. Is that the same kind of problem as the spring-forward gap, and does it need the same fix (nonexistent=) or a different parameter entirely?`,
  },
  {
    id: "qr-calendars-20261021-expiry-holiday-roll-convention",
    module: "calendars",
    title: "Options and futures expiration dates landing on a holiday: roll conventions are product-specific, not a universal 'shift one day'",
    difficulty: "hard",
    question: `A monthly equity option's listed expiration is the third Friday of the month, but this cycle that Friday turns out to be an exchange holiday. Your code just subtracts one calendar day to get the real expiration. Is that safe in general, and would a futures contract on the same underlying necessarily roll the same way?`,
    thinking: `Subtracting one calendar day happens to match the "preceding" roll convention, but it is not the universal rule -- different instruments and exchanges adopt different explicit conventions by contract specification: preceding (always roll backward), modified following (roll forward unless that would cross into the next month, in which case roll backward instead), or a bespoke rule written into that specific contract's terms. These are legal and contractual facts set by the exchange, not a date-arithmetic convention a quant gets to infer from the calendar alone. A futures contract on the "same" underlying very often has an entirely separate last-trading-day rule from the option's expiration rule -- the two dates can legitimately differ even when everyone colloquially calls them "the same expiry." The discipline here is to look up the published roll rule per instrument rather than hardcoding a shift direction or magnitude that happened to work for the last holiday collision you tested against.`,
    answer: `No single hardcoded shift is safe -- holiday roll conventions are product- and exchange-specific contractual facts, not something inferred from date arithmetic. Some products use modified following (roll forward unless that crosses a month boundary, then roll backward instead), others use preceding (always roll back), and a futures contract on the "same" underlying commonly has its own, separately specified last-trading-day rule that need not match the option's expiration rule at all. Pull the published convention for that specific contract rather than subtracting a fixed number of days.`,
    python: `import pandas as pd

def roll_preceding(date, holidays):
    while date in holidays:
        date -= pd.Timedelta(days=1)
    return date

def roll_modified_following(date, holidays):
    month = date.month
    candidate = date
    while candidate in holidays:
        candidate += pd.Timedelta(days=1)
    if candidate.month != month:
        return roll_preceding(date, holidays)   # forward crossed the month -> fall back instead
    return candidate

third_friday = pd.Timestamp("2026-11-20")       # suppose this is a listed holiday
holidays = {third_friday}

print("preceding:          ", roll_preceding(third_friday, holidays))
print("modified following:  ", roll_modified_following(third_friday, holidays))
# the two conventions can disagree, and only the contract spec says which applies`,
    trap: `Hardcoding "subtract one calendar day" as if that were THE holiday-roll rule. It happens to match "preceding," but is wrong for "modified following" products, and even "preceding" alone can need more than one day if two holidays land back-to-back.`,
    followUp: `The futures contract on this same underlying expires two trading days before the equity option by contract spec. Does your point-in-time pipeline anywhere treat "same underlying" as "same expiration date," and what would silently break if it does?`,
  },
  {
    id: "qr-calendars-20261022-bquarterend-vs-quarterend",
    module: "calendars",
    title: "BQuarterEnd vs QuarterEnd: picking the last TRADING day of the quarter, not the last calendar day",
    difficulty: "warmup",
    question: `You need a list of quarter-end rebalance dates for a US equity book. You generate them with pd.date_range(..., freq="Q"). What's wrong with that for an actual trading calendar, and what should you use instead?`,
    thinking: `freq="Q" (QuarterEnd) anchors to the last calendar day of the quarter -- March 31, June 30, September 30, December 31 -- regardless of whether that date is a weekend or holiday. For a trading book you don't care about the calendar quarter-end, you care about the last day the exchange was actually open in that quarter, since that's the day you can actually place a trade and the day your NAV is actually marked. freq="BQ" (BusinessQuarterEnd) fixes the weekend case by rolling back to the nearest weekday, but it still only knows about Saturdays and Sundays -- it has no holiday calendar, so if December 31 happens to fall on, say, a Friday that's also a market holiday, BQ still hands you a date the exchange was closed. The robust fix is to intersect your candidate quarter-end dates against a real exchange trading calendar (pandas_market_calendars, or your own maintained holiday list) and take the last valid trading day on or before each calendar quarter-end, not just the last weekday.`,
    answer: `freq="Q" gives the last calendar day of the quarter, weekend or not. freq="BQ" rolls weekends back to the nearest weekday but still knows nothing about holidays. Neither is safe for an actual rebalance calendar -- the correct approach is to intersect the calendar quarter-ends against a real exchange trading calendar and take the last valid trading day on or before each one.`,
    python: `import pandas as pd

# calendar quarter-ends: exact last day of the month, weekend or not
q_ends = pd.date_range("2026-01-01", "2026-12-31", freq="Q")
print(q_ends)   # Mar 31, Jun 30, Sep 30, Dec 31 -- whatever weekday those land on

# business-quarter-ends: rolled back to the nearest weekday, still holiday-blind
bq_ends = pd.date_range("2026-01-01", "2026-12-31", freq="BQ")
print(bq_ends)

# a toy "exchange calendar" standing in for pandas_market_calendars output --
# a real one would also exclude Thanksgiving, Christmas, etc.
trading_days = pd.bdate_range("2026-01-01", "2026-12-31")
holidays = pd.to_datetime(["2026-12-25"])
trading_days = trading_days.difference(holidays)

# last valid trading day ON OR BEFORE each calendar quarter-end
rebalance_dates = [trading_days[trading_days <= q].max() for q in q_ends]
print(rebalance_dates)`,
    trap: `Reaching for BQ and assuming that solves it because it "handles weekends" -- it has no concept of a holiday at all, so a quarter-end that lands on a market holiday (which happens routinely around Dec 31 and New Year's observances) still produces an untradeable date.`,
    followUp: `If your rebalance logic instead needs the FIRST trading day of the NEXT quarter rather than the last trading day of the current one, does that change which direction you should round when you hit a holiday?`,
  },
  {
    id: "qr-calendars-20261023-combining-equity-futures-holiday-calendars",
    module: "calendars",
    title: "Combining NYSE's equity holiday calendar with CME's index-futures calendar for a strategy trading both legs",
    difficulty: "core",
    question: `You're backtesting a strategy that trades SPY on NYSE alongside ES futures on CME. NYSE closes fully for Good Friday; CME's ES contract trades a shortened electronic session that same day instead of closing outright. If you build your master trading-day calendar from NYSE holidays alone and use it to decide which days to include for BOTH instruments, what breaks, and should the combined calendar be the union or the intersection of each venue's open days?`,
    thinking: `The two venues don't share one holiday calendar, and a day that's fully closed on one can still be open -- fully or partially -- on the other. If your master calendar is just NYSE's, you'd exclude Good Friday entirely and throw away real, tradeable ES price action and any P&L the futures leg could have earned that day, understating both its realized volatility and its opportunity set. The right default is a UNION of each venue's own open days for a strategy that trades each leg on its own merits -- a day counts as valid for an instrument if that instrument's own venue was open, full stop. Reach for an INTERSECTION only for something that structurally needs both legs tradeable at once, like a cash-futures basis trade that can't execute one side without the other; there, a day either venue is closed makes the whole trade impossible regardless of what the other venue is doing.`,
    answer: `Build each instrument's trading-day calendar from its OWN venue, not a single shared one -- NYSE closures shouldn't gate CME bars and vice versa. For a strategy that trades each leg independently, the combined calendar should be the union of both venues' open days, so you never discard real price action on one instrument just because the other venue happened to be closed. Use the intersection only when the strategy structurally requires both legs simultaneously tradeable, such as a basis trade between the cash and futures markets.`,
    python: `import pandas as pd

# toy stand-ins for each venue's own calendar (a real pipeline would use
# pandas_market_calendars or exchange_calendars per venue instead of hand-rolling this)
nyse_closed = pd.to_datetime(["2026-04-03"])   # Good Friday -- NYSE fully closed
cme_closed = pd.to_datetime(["2026-12-25"])    # CME ES -- closed Christmas, but open Good Friday

all_days = pd.bdate_range("2026-01-01", "2026-12-31")
nyse_days = all_days.difference(nyse_closed)
cme_days = all_days.difference(cme_closed)

wrong_master = nyse_days   # using NYSE's calendar to gate everything
print(pd.Timestamp("2026-04-03") in wrong_master)   # False -- drops a real CME trading day

union_calendar = nyse_days.union(cme_days)      # right default: trade each leg on its own merits
intersection_calendar = nyse_days.intersection(cme_days)   # only for a trade needing BOTH legs at once

print(pd.Timestamp("2026-04-03") in union_calendar)         # True
print(pd.Timestamp("2026-04-03") in intersection_calendar)  # False -- NYSE was shut, so a basis trade can't run`,
    trap: `Picking one venue's calendar as "the" master calendar for convenience because most of your data pipeline is equity-centric -- the futures leg then silently loses real trading days it was actually open for, and nothing errors because a missing day just looks like an ordinary non-trading day rather than a data gap.`,
    followUp: `If the strategy adds a third leg -- an FX hedge trading on its own 24-hour market with almost no shared holidays at all -- does the union-vs-intersection choice even stay well-defined, or does the right answer start depending on which specific pair of legs needs to execute together?`,
  },
  {
    id: "qr-calendars-20261024-is-quarter-end-fiscal-mismatch",
    module: "calendars",
    title: "Timestamp.is_quarter_end and is_month_end flag calendar boundaries only -- useless for a company whose fiscal year doesn't start in January",
    difficulty: "warmup",
    question: `You want to flag each date in a price panel that lines up with a retailer's fiscal quarter-end. The retailer's fiscal year ends January 31, not December 31. You write mask = df.index.is_quarter_end. Does this give you what you want?`,
    thinking: `is_quarter_end (and is_month_end, is_year_end) are purely calendar accessors -- they answer "is this date March 31 / June 30 / September 30 / December 31", full stop, with zero awareness that any particular company has its own fiscal calendar. A January-fiscal-year retailer's quarters actually end in April, July, October, and January, none of which is_quarter_end will ever flag -- it will quietly return False on every single one of this company's real reporting dates. The fix isn't a different boolean accessor, it's carrying each name's own fiscal-year-end month from a reference table and building a QuarterEnd(startingMonth=...) offset anchored to it, rather than reaching for the generic calendar-quarter flag out of habit.`,
    answer: `is_quarter_end only recognizes the four CALENDAR quarter-ends (Mar/Jun/Sep/Dec 31); it has no concept of a company's own fiscal calendar, so it returns False on every one of a January-fiscal-year retailer's real quarter-ends. You need each name's fiscal-year-end month from a reference table and a QuarterEnd(startingMonth=...) offset (or your own date arithmetic) built around it, not the generic calendar accessor.`,
    python: `import pandas as pd

dates = pd.date_range("2026-01-01", "2026-12-31", freq="D")

# WRONG: generic calendar accessor, blind to fiscal year
calendar_quarter_end = dates[dates.is_quarter_end]
print(calendar_quarter_end)   # Mar 31, Jun 30, Sep 30, Dec 31 -- not this retailer's quarters at all

# RIGHT: build a fiscal-quarter-end offset anchored to the company's own fiscal year end (January)
fiscal_qtr_end = pd.offsets.QuarterEnd(startingMonth=1)
fiscal_dates = pd.date_range("2026-01-01", "2027-01-31", freq=fiscal_qtr_end)
print(fiscal_dates)   # Jan 31, Apr 30, Jul 31, Oct 31 -- the retailer's actual fiscal quarter-ends`,
    trap: `Assuming is_quarter_end is a general-purpose fiscal-period flag because its name doesn't say "calendar" -- it silently returns all False for a fiscal-year company instead of raising, so a filter built on it just quietly drops every real reporting date with no error to catch it.`,
  },
  {
    id: "qr-calendars-20261025-tz-convert-vs-localize",
    module: "calendars",
    title: "tz_convert vs tz_localize: converting an already-aware timestamp vs assigning a timezone to a naive one",
    difficulty: "warmup",
    question: `You have two DatetimeIndexes: one loaded from a vendor file with no timezone info (tz-naive, but you know the values are already in US/Eastern wall-clock time), and one that's already tz-aware in UTC from your own database. You need both in UTC before you can compare them. Which pandas method do you use for each, and what happens if you use the wrong one?`,
    thinking: `The naive series needs tz_localize("US/Eastern") first -- it just LABELS the existing wall-clock values with a timezone, with no change to the numbers, because pandas has no way of knowing what offset to apply to numbers that don't carry one; you then tz_convert("UTC") to actually shift it. The already-aware UTC series just needs tz_convert to whatever target zone, since tz_convert ASSUMES the source already knows its own offset and moves it to a new one. Calling tz_localize on an already-aware series raises (pandas refuses to relabel something that's already labeled), and calling tz_convert on a naive series raises too (there's no offset to convert FROM) -- so the two errors catch most careless swaps. The case that doesn't raise: localizing the naive series to the WRONG zone. Nothing complains, and every timestamp silently shifts by the wrong number of hours.`,
    answer: `tz_localize assigns a timezone label to naive timestamps without changing the underlying clock values -- use it once, to say what zone the wall-clock numbers already represent. tz_convert shifts an already-aware timestamp's clock value to a different zone, keeping the same instant in time. Calling either on the wrong kind of index raises an error, which catches most mistakes -- but localizing a naive series to the WRONG zone raises nothing and just silently shifts every timestamp by the wrong offset.`,
    python: `import pandas as pd

# vendor feed: naive timestamps that are secretly US/Eastern wall-clock time
naive_idx = pd.to_datetime(["2026-10-25 09:30:00", "2026-10-25 16:00:00"])
print(naive_idx.tz)   # None

# step 1: LABEL the naive values with the zone they actually represent -- no shift in the numbers
localized = naive_idx.tz_localize("US/Eastern")
print(localized)   # same 09:30 / 16:00, now tagged as US/Eastern

# step 2: CONVERT the now-aware index to UTC -- this does shift the clock values
in_utc = localized.tz_convert("UTC")
print(in_utc)   # 13:30 / 20:00 UTC (EDT is UTC-4 in October)

# your own DB feed is already UTC-aware -- tz_convert again is a same-zone no-op
db_idx = pd.to_datetime(["2026-10-25 13:30:00"]).tz_localize("UTC")
also_utc = db_idx.tz_convert("UTC")

# calling tz_localize on an already-aware index raises -- it won't silently relabel
try:
    db_idx.tz_localize("US/Eastern")
except TypeError as e:
    print("raised:", type(e).__name__)   # TypeError -- already tz-aware`,
    trap: `Calling tz_localize on the naive series with the wrong source zone (e.g. defaulting to UTC because that's what the other series uses) instead of the zone the raw numbers actually represent -- this raises nothing at all, and every downstream join silently compares timestamps that are off by a fixed multi-hour offset.`,
    followUp: `If the vendor's "naive" timestamps actually straddle a DST transition -- some rows genuinely in EDT, some in EST, all stored as plain naive wall-clock -- does a single tz_localize("US/Eastern") call handle that correctly, or do you need something else?`,
  },
  {
    id: "qr-calendars-20261026-searchsorted-lookback",
    module: "calendars",
    title: "np.searchsorted on a trading-day index for a fast vectorized 'N trading days ago' lookup",
    difficulty: "core",
    question: `You need "the price from exactly 20 trading days ago" for every row in a long daily panel, millions of rows. Using df.index.get_loc(date) - 20 in a loop over every date is too slow. What's a faster vectorized approach?`,
    thinking: `The moment you need "N positions back along a known, sorted DatetimeIndex" for every row at once, this is an integer-position problem wearing a calendar costume -- forget dates entirely and think in terms of searchsorted, a vectorized binary search that pandas and numpy both expose. Build the trading-day index once, use searchsorted to convert every row's actual date into its integer position in that index in one vectorized call, subtract 20 from every position at once, then use that integer array to index back into the price array. get_loc in a per-row loop pays Python-level overhead N separate times; searchsorted does the equivalent binary search work across the whole array in one C-level call, orders of magnitude faster at scale. Watch the boundary: subtracting 20 from a position near the start of history gives a negative index, which numpy will happily wrap around to the END of the array instead of raising -- mask those out explicitly.`,
    answer: `Treat it as integer-position arithmetic, not date arithmetic: np.searchsorted(calendar_index, your_dates) vectorizes the date-to-position lookup for every row in one call, then subtract 20 from the resulting position array and index back into the price array. This replaces millions of per-row get_loc calls with a handful of vectorized numpy operations, and you must explicitly mask out any resulting position that went negative instead of letting numpy silently wrap it to the end of the array.`,
    python: `import numpy as np
import pandas as pd

trading_days = pd.bdate_range("2024-01-01", "2024-12-31")
prices = pd.Series(np.random.default_rng(0).normal(100, 1, len(trading_days)).cumsum(),
                    index=trading_days)

query_dates = trading_days[25:35]   # the rows we need a 20-day-ago price for

# vectorized: convert every query date to its integer position in trading_days at once
positions = trading_days.searchsorted(query_dates)
lookback_positions = positions - 20

# guard the boundary -- a position that went negative means "not enough history yet",
# NOT "wrap around to the end of the array", which is what plain fancy indexing would do
valid = lookback_positions >= 0
result = pd.Series(np.nan, index=query_dates)
result[valid] = prices.values[lookback_positions[valid]]

print(result.head())`,
    trap: `Using prices.values[positions - 20] directly without the valid mask -- for the first 20 rows of history this silently wraps to prices near the END of the array (numpy's negative-index behavior) instead of raising or returning NaN, producing a feature that looks plausible but is quietly wrong only in the warm-up period.`,
    followUp: `If the panel has multiple tickers stacked long-form instead of one wide Series, does searchsorted still work directly, or do you need groupby first?`,
  },
  {
    id: "qr-calendars-20261027-rollforward-rollback-vs-plus-offset",
    module: "calendars",
    title: "CustomBusinessDay's rollforward vs rollback: snapping an arbitrary date to the nearest valid trading day",
    difficulty: "hard",
    question: `You need to snap an arbitrary settlement date -- which might fall on a weekend or an exchange holiday -- forward to the next valid trading day for a rebalance schedule. What's the right tool, and what's the subtle trap that causes an off-by-one here?`,
    thinking: `The tool is pandas' CustomBusinessDay anchored to the actual exchange holiday calendar, not the generic Mon-Fri business-day offset, which only knows about weekends. Two methods matter: rollforward moves a non-business day to the next valid one and leaves an already-valid business day untouched; rollback does the mirror image backward. The trap isn't holiday vs weekend -- once you've attached the right calendar, the offset treats both as the same "not open" mask with no special-casing needed. The real trap is CustomBusinessDay(0).rollforward(d), which is idempotent, versus d + CustomBusinessDay(1), which always advances by at least one valid day even when d is already a trading day. Mixing those up silently shifts an already-valid settlement date forward by one extra session.`,
    answer: `Use pandas' CustomBusinessDay built with the exchange's actual holiday calendar, then call .rollforward(date) to snap forward to the next open session or .rollback(date) to snap backward -- both are no-ops if the date is already valid. The subtlety isn't holiday-vs-weekend; once the calendar is attached both are just "non-business days" to the offset. It's rollforward/rollback (idempotent snapping) versus adding CustomBusinessDay(1) (which always advances at least one session, even from an already-valid date) that gets confused.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay
from pandas.tseries.holiday import USFederalHolidayCalendar

nyse_day = CustomBusinessDay(calendar=USFederalHolidayCalendar())

# a settlement date that lands on a non-trading day
d = pd.Timestamp("2026-07-04")

print(nyse_day.rollforward(d))  # snaps forward to the next valid trading day

# an already-valid trading day stays put under rollforward...
valid_day = pd.Timestamp("2026-07-06")
print(nyse_day.rollforward(valid_day) == valid_day)  # True -- idempotent

# ...but adding CustomBusinessDay(1) ALWAYS advances by one valid session,
# even though valid_day was already open -- a common off-by-one bug
print(valid_day + nyse_day)  # moves to the NEXT trading day, not valid_day itself`,
    trap: `Reaching for the default pandas "B" business-day frequency or offset, which only skips Saturday/Sunday and knows nothing about a specific holiday calendar -- it will happily call Christmas Day a valid trading day unless you explicitly attach calendar=.`,
    followUp: `If the exchange adds a brand-new one-off holiday (e.g., a national day of mourning) that isn't in any pre-built pandas calendar, how would you patch your CustomBusinessDay on short notice without forking the library itself?`,
  },
  {
    id: "qr-calendars-20261028-bdate-range-default-ignores-holidays",
    module: "calendars",
    title:
      "pd.bdate_range's default weekmask is Monday-Friday with ZERO holiday awareness -- it will happily hand you Christmas and Thanksgiving as valid trading days",
    difficulty: "warmup",
    question: `You generate a daily index for a backtest with pd.bdate_range(start, end) and reindex your price panel onto it. On December 25th, every price column is NaN. Is that a bug in your data, or a bug in your calendar?`,
    thinking: `pd.bdate_range's definition of a "business day" is purely calendar-mechanical: Monday through Friday, nothing more. It knows nothing about any exchange's holiday schedule unless you explicitly hand it one, either via the holidays= argument or by swapping in a CustomBusinessDay frequency built from an actual exchange calendar (e.g., via pandas_market_calendars or a hardcoded NYSE holiday list). So Dec 25th sails right through bdate_range's default filter as a perfectly valid business day -- it's your reindex target that's wrong, not your price data, which correctly has no row for a day the market was closed. The giveaway is that the NaNs cluster exactly on known market holidays rather than scattering randomly, which is a strong signal the problem is upstream in the calendar construction, not downstream in the data cleaning. This matters beyond cosmetics: a forward-fill or rolling window built on this wrong index will silently treat a holiday as a real zero-volume trading day that needs filling, distorting any feature that counts trading days.`,
    answer: `It's a calendar bug, not a data bug -- pd.bdate_range only filters out weekends by default and has no concept of exchange holidays unless you pass holidays= explicitly or build the range from a real market calendar. The NaNs on Dec 25th are correct: the market was closed and there's genuinely no row for that day. The fix is to generate the index from an actual exchange calendar (pandas_market_calendars, or a holiday list passed into CustomBusinessDay) rather than trusting bdate_range's bare Mon-Fri default.`,
    python: `import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from pandas.tseries.offsets import CustomBusinessDay

# WRONG: bdate_range's default only knows about weekends, not holidays
naive_index = pd.bdate_range("2026-12-22", "2026-12-28")
print(naive_index.tolist())
# includes Dec 25 -- a real market holiday, treated as an ordinary trading day

# RIGHT: tell it about the holidays explicitly
exchange_calendar = CustomBusinessDay(calendar=USFederalHolidayCalendar())
correct_index = pd.bdate_range("2026-12-22", "2026-12-28", freq=exchange_calendar)
print(correct_index.tolist())
# Dec 25 correctly excluded

# the diagnostic: NaNs clustering exactly on known holidays, not scattered randomly,
# is the signature of a calendar problem rather than a data-quality problem`,
    trap: `Patching the symptom by forward-filling every NaN in the reindexed panel instead of fixing the index -- that masks the holiday as a flat, zero-change trading day, which corrupts any feature counting actual trading days or computing a return over "one day."`,
    followUp: `If the strategy trades both US equities and a market with a completely different holiday schedule (e.g., Tokyo), how would you build a single calendar index that's valid for a pair trade spanning both?`,
  },
  {
    id: "qr-calendars-20261029-dateoffset-months-vs-timedelta-days",
    module: "calendars",
    title:
      "DateOffset(months=1) walks the calendar by month; Timedelta(days=30) just adds 30 days -- they agree in some months and silently diverge in others",
    difficulty: "warmup",
    question: `You need "the price one month ago" for a momentum feature. One engineer writes date - pd.Timedelta(days=30), another writes date - pd.DateOffset(months=1). Do they return the same date, and does it matter which one you pick?`,
    thinking: `Timedelta(days=30) is a fixed-duration shift -- always exactly 30*24 hours, completely blind to which month it's crossing. DateOffset(months=1) is calendar-aware: it walks back exactly one calendar month and clamps at month-end (March 31st minus one month lands on Feb 28th or 29th, not some overflowed date). The two only coincide in a 30-day month (April, June, September, November); in a 31-day month, Timedelta(days=30) lands one day short of "really" one month ago, and in February it overshoots by two or three days. For a feature that conceptually means "the same point one calendar month ago" -- especially one joined against monthly-anchored data like fundamentals -- DateOffset is the semantically correct tool; Timedelta is right only when you deliberately want a fixed day-count window (e.g., a genuine "30-day realized vol"), not a calendar-month comparison.`,
    answer: `They disagree except when the month being traversed happens to be exactly 30 days long. Timedelta(days=30) is a pure duration shift that ignores the calendar; DateOffset(months=1) walks back exactly one calendar month, clamping at month-end. For a feature meant to mean "the same point one month ago" -- especially one joined against monthly-anchored data -- DateOffset is the semantically correct choice; Timedelta is right only when you deliberately want a fixed day-count window instead.`,
    python: `import pandas as pd

jan31 = pd.Timestamp("2026-01-31")
mar31 = pd.Timestamp("2026-03-31")

# fixed-duration shift: always exactly 30*24 hours, no calendar awareness
print(mar31 - pd.Timedelta(days=30))
# 2026-01-30 -- not actually "one month before March 31"

# calendar-aware shift: walks back one calendar month, clamping at month-end
print(mar31 - pd.DateOffset(months=1))
# 2026-02-28 -- the real "one month ago" by calendar convention

# the two only agree in a 30-day month
apr30 = pd.Timestamp("2026-04-30")
print(apr30 - pd.Timedelta(days=30) == apr30 - pd.DateOffset(months=1))
# True -- April has exactly 30 days, so this is the one case they coincide

jan31_plus_one_month = jan31 + pd.DateOffset(months=1)
print(jan31_plus_one_month)
# 2026-02-28 -- clamped, not overflowed into early March`,
    trap: `Treating "days=30" as an interchangeable shorthand for "1 month" because it's close enough most of the time -- the two produce IDENTICAL results in exactly four 30-day months and silently different dates in the other eight, which is easy to miss without checking every month explicitly.`,
    followUp: `What does DateOffset(months=1) do if today's date is Jan 31 and you ask for +1 month -- does it give Feb 28 or overflow into March, and why does pandas pick that behavior?`,
  },
  {
    id: "qr-calendars-20261030-early-close-half-day-session",
    module: "calendars",
    title:
      "A half-day session's 1:00pm close gets treated as a normal 4:00pm close, biasing any feature built from 'the close'",
    difficulty: "hard",
    question: `The day before Thanksgiving, NYSE closes at 1:00pm instead of 4:00pm. Your pipeline pulls "the daily close" for every ticker off a vendor feed keyed only by date, with no session-length flag. What specifically goes wrong on that day, and in which features does it show up?`,
    thinking: `Your calendar logic (CustomBusinessDay, holiday masks) correctly marks that day as a trading day -- it's not a holiday, so a naive is_business_day check gives no warning at all. The actual problem is that "the close" on a half day is a price sampled after only about 3.5 hours of trading instead of 6.5, on a session that also tends to have unusually thin volume because many desks are already gone. That price is NOT wrong or stale -- it's a real, valid print -- but it's a different KIND of observation than every other day's close: lower information content, higher noise, and (because volume craters) a close print that's more sensitive to a handful of late orders. Any feature that implicitly assumes "today's close is a volume-weighted consensus over a full session" quietly degrades: a return computed INTO that close looks noisier than it should, a close-to-close volatility estimate gets an outlier observation baked in every Thanksgiving-eve and Christmas-eve, and VWAP-style execution benchmarks computed against "the day's volume" are comparing against a session that was never going to have normal volume. None of this throws an error -- it just adds a small, very regular, calendar-correlated bump of noise that's easy to miss until you specifically audit half days.`,
    answer: `Nothing errors, because half-day sessions are still valid trading days in the calendar -- the bug is purely informational: the 1:00pm close is priced on roughly half a normal session with thin, front-loaded volume, so it's noisier and less representative than an ordinary close even though it's a completely legitimate print. That shows up as outlier bumps in close-to-close volatility and return features computed on or into half days, and as misleading VWAP/volume-based execution benchmarks on those sessions. The fix is to carry an explicit half-day flag (from the exchange calendar, e.g. pandas_market_calendars' schedule) and either exclude those sessions from vol estimation windows or treat their closes as lower-confidence observations.`,
    python: `import pandas_market_calendars as mcal

nyse = mcal.get_calendar("NYSE")
schedule = nyse.schedule(start_date="2026-11-20", end_date="2026-11-28")

# session length in hours -- the half day stands out immediately once you
# compute it, but is invisible if you only check "is this a holiday?"
session_hours = (schedule["market_close"] - schedule["market_open"]).dt.total_seconds() / 3600
half_days = schedule.index[session_hours < 5]
print(half_days)
# DatetimeIndex(['2026-11-27'], ...) -- day before Thanksgiving

# downstream: flag these dates before they feed a vol or VWAP calculation
is_half_day = schedule.index.isin(half_days)
print(dict(zip(schedule.index.strftime("%Y-%m-%d"), is_half_day))["2026-11-27"])
# True -- now this date can be excluded from a realized-vol window, or
# have its close treated as a lower-confidence sample`,
    trap: `Checking the calendar only for full holidays (is this day open or closed) and assuming any open day gives a "normal" close -- half days pass every holiday check cleanly while still being a structurally different, noisier observation.`,
    followUp: `If you're computing a 20-day realized volatility estimate and three half days fall inside the window, would you drop those days entirely, down-weight them, or leave them in -- and what does each choice do to the window's effective degrees of freedom?`,
  },
  {
    id: "qr-calendars-20261031-32bit-epoch-2038-overflow",
    module: "calendars",
    title: "A vendor's 32-bit epoch field silently wraps around in 2038",
    difficulty: "warmup",
    question: `A legacy vendor feed stores trade timestamps as a 32-bit signed integer count of seconds since 1970-01-01 (the classic Unix epoch). Your desk wants to backtest strategies on contracts expiring in 2040. What breaks, and why does it fail silently instead of throwing an error?`,
    thinking: `A signed 32-bit integer tops out at 2^31 - 1, which as a seconds-since-1970 count lands on 2038-01-19 -- the famous "Year 2038 problem." Past that instant, incrementing the counter overflows and wraps around to a large negative number, which as a timestamp decodes to 1901, not an error -- it's silent integer overflow, not a parse failure, so nothing in your pipeline necessarily raises. If you parse that field with pd.to_datetime(df['ts'], unit='s') without first checking the source's integer width, you'll get a column that looks perfectly well-formed -- valid, parseable datetimes -- except a chunk of them are off by 136 years for any row recorded on or after the wraparound instant. This is a distinct failure mode from pandas' own internal datetime64[ns] overflow (which caps around 2262 and at least raises an error), because here the corruption happens upstream, in the vendor's own storage format, before pandas ever sees the data.`,
    answer: `A 32-bit signed epoch-seconds field overflows at 2038-01-19 (2^31 - 1 seconds after 1970), wrapping around to a large negative number that decodes as a date in 1901, not an error. It fails silently because integer overflow doesn't raise -- pd.to_datetime will happily parse the wrapped value into a valid-looking but wrong Timestamp. The fix is checking the vendor's underlying integer width (or validating decoded dates against a sane range) rather than trusting that "it parsed without an error" means "it parsed correctly."`,
    python: `import numpy as np
import pandas as pd

# simulate the 32-bit signed overflow instant and one second past it
max_int32 = np.int32(2**31 - 1)
overflowed = np.int32(max_int32 + np.int32(1))   # wraps to a large NEGATIVE int32

print(pd.to_datetime(int(max_int32), unit="s"))     # 2038-01-19 03:14:07 -- correct, last valid instant
print(pd.to_datetime(int(overflowed), unit="s"))    # 1901-12-13 ... -- silently wrong, not an error

# a sanity check that would have caught it: reject decoded dates outside a sane window
decoded = pd.to_datetime(int(overflowed), unit="s")
is_sane = pd.Timestamp("2000-01-01") <= decoded <= pd.Timestamp("2100-01-01")
print(is_sane)   # False -- flags the overflow instead of trusting the parse`,
    trap: `Treating "pandas parsed it without raising" as proof the timestamps are correct -- overflow produces a syntactically valid Timestamp that's just numerically wrong, so only a range sanity-check catches it, not the parse itself.`,
    followUp: `If the vendor switched to an unsigned 32-bit field instead of signed, when would the equivalent wraparound happen, and would it be easier or harder to detect?`,
  },
  {
    id: "qr-calendars-20261101-date-vs-timestamp-join",
    module: "calendars",
    title: "Merging a date-keyed fundamentals table against a tz-aware intraday index: a silent zero-match join",
    difficulty: "core",
    question: `Your fundamentals table has a column reported_date built from plain python datetime.date objects, one row per company per quarter. Your intraday price panel has a tz-aware pd.Timestamp index in US/Eastern. You merge the two on a normalized date key from each side and get zero matches, even though you can see overlapping dates with your own eyes in both frames. What's actually going wrong, and how do you fix it?`,
    thinking: `This isn't a calendar problem at all -- it's a dtype problem wearing a calendar costume. pandas stores datetime.date objects in an object-dtype column unless you explicitly convert them, while a tz-aware Timestamp index is datetime64[ns, tz]-typed. merge() compares keys by equality, and a python date(2024,3,15) does not equal a pandas Timestamp("2024-03-15", tz="US/Eastern") even though they describe "the same day" -- they're different types with different equality behavior, and a tz-naive Timestamp also doesn't equal a tz-aware one. Eyeballing the printed values hides this because both render as "2024-03-15"-looking strings. The fix is normalizing both sides to the exact same type before merging: convert the date column with pd.to_datetime, and reduce the intraday side's key to a tz-naive calendar date (you want the day, not the moment) before joining. Check dtypes explicitly, never trust the printed repr.`,
    answer: `The merge keys are different types -- plain python date objects (object dtype) vs tz-aware Timestamps -- so equality silently fails even though the printed dates look identical; pandas has no obligation to treat a date and a Timestamp as equal. Fix it by converting both sides to the same type explicitly: pd.to_datetime() the date column, and reduce the intraday side's key to a tz-naive calendar date with .dt.tz_localize(None).dt.normalize() before merging, since you want the calendar day, not a specific moment.`,
    python: `import pandas as pd
from datetime import date

fundamentals = pd.DataFrame({
    "ticker": ["AAPL"],
    "reported_date": [date(2024, 3, 15)],   # plain python date -- object dtype
    "eps": [1.52],
})

prices = pd.DataFrame({
    "ticker": ["AAPL"],
    "ts": pd.to_datetime(["2024-03-15 09:31:00"]).tz_localize("US/Eastern"),
    "close": [172.4],
})

# WRONG: object-dtype date vs tz-aware Timestamp -- equality never holds, 0 rows
bad = fundamentals.merge(prices, left_on="reported_date", right_on="ts")
print(len(bad))   # 0

# RIGHT: normalize both sides to the same tz-naive calendar-date type
fundamentals["key"] = pd.to_datetime(fundamentals["reported_date"])
prices["key"] = prices["ts"].dt.tz_localize(None).dt.normalize()
fixed = fundamentals.merge(prices, on=["ticker", "key"])
print(len(fixed))   # 1 -- the real match`,
    trap: `Trusting that two columns "look the same" when printed is proof they'll compare equal -- a python date and a tz-aware Timestamp both render as "2024-03-15" but are different types with different equality semantics, and the repr gives no warning.`,
    followUp: `If instead the intraday side were tz-naive but actually recorded in UTC (not US/Eastern), would normalizing it to a calendar date with .dt.normalize() give you the right trading day for every row, or could it be off by one for some timestamps?`,
  },
  {
    id: "qr-calendars-20261102-hardcoded-utc-offset-dst",
    module: "calendars",
    title:
      "Hardcoding NYSE's open as a fixed UTC offset instead of converting from tz-aware US/Eastern breaks for roughly half the year",
    difficulty: "core",
    question: `A teammate filters intraday data to "the trading session" by keeping rows where the UTC timestamp falls between 13:30 and 20:00 (NYSE's 9:30am-4:00pm ET translated to UTC assuming EST, UTC-5). The filter is correct in January but silently wrong in July. What's going on, and what should the filter do instead?`,
    thinking: `UTC-5 is only the offset for US/Eastern during standard time (EST, roughly November to March); during daylight time (EDT, roughly March to November) the real offset to UTC is -4, not -5, so "9:30am ET" is 13:30 UTC in winter but 13:30 UTC is actually 8:30am ET in summer -- the hardcoded 13:30-20:00 UTC window checks the wrong hour range for more than half the calendar year. This is exactly why you should never bake a fixed numeric UTC offset into logic meant to represent "NYSE's local trading hours": the correct offset itself changes twice a year, on dates the US and Europe don't even always flip on the same day. The fix is doing the conversion the other way around: convert your UTC timestamps into the tz-aware US/Eastern zone using a real timezone library (pandas' tz_convert, which knows the actual DST transition dates), then compare against the wall-clock 9:30/16:00 boundary in that zone -- letting the library handle the offset instead of hardcoding a number that's only right for part of the year.`,
    answer: `-5 is US/Eastern's offset only during standard time (winter); during daylight time the real offset is -4, so a hardcoded 13:30-20:00 UTC window quietly checks an hour-shifted range for roughly seven months of the year. Convert timestamps to tz-aware US/Eastern with tz_convert and compare against the wall-clock 9:30/16:00 boundary there instead -- let the timezone library track the actual DST transition dates rather than hardcoding a fixed offset.`,
    python: `import pandas as pd

# NYSE opens at 9:30am US/Eastern every day, but the UTC instant that
# represents differs by an hour depending on whether EST or EDT is in effect
winter_open = pd.Timestamp("2026-01-15 09:30:00", tz="US/Eastern").tz_convert("UTC")
summer_open = pd.Timestamp("2026-07-15 09:30:00", tz="US/Eastern").tz_convert("UTC")
print(winter_open, summer_open)
# 14:30 UTC in January, 13:30 UTC in July -- same local open, different UTC instant

# a filter hardcoded to "13:30-20:00 UTC == the trading session" is only
# correct for the summer (EDT) half of the year
jan_ts = pd.Timestamp("2026-01-15 13:45:00", tz="UTC")   # meant to land near the open
print(jan_ts.tz_convert("US/Eastern"))   # 08:45am ET -- before the open, not just after it

# RIGHT: always convert to the local tz first, then compare wall-clock hours there
eastern = jan_ts.tz_convert("US/Eastern")
is_open = (9, 30) <= (eastern.hour, eastern.minute) < (16, 0)
print(is_open)   # False -- correctly rejected, where the hardcoded UTC window would wrongly accept it`,
    trap: `Testing the filter once, on whichever date you happened to be debugging on, and shipping it -- the bug is invisible unless you specifically test dates on both sides of a DST transition, since the code runs without error every day, just against the wrong hour range for part of the year.`,
    followUp: `The US and EU don't shift their clocks on the same calendar dates every year (there's a one-to-two week window where they're out of sync). If you're aligning a US equity session against a European session using UTC as the common clock, does that mismatch window change which approach is safe?`,
  },
  {
    id: "qr-calendars-20261103-timestamp-today-vs-now",
    module: "calendars",
    title:
      "pd.Timestamp.today() still carries a nonzero time-of-day, so using it as a 'today's date' dict key silently never matches midnight-normalized dates",
    difficulty: "warmup",
    question: `You write price_by_date[pd.Timestamp.today()] to look up today's row in a dict keyed by midnight-normalized dates (every key has 00:00:00 as its time component). The lookup raises a KeyError every single day, even though "today" is obviously a valid key. Why, and what's the one-line fix?`,
    thinking: `Timestamp.today() returns the current date AND the current wall-clock time, same as datetime.now() -- it is not automatically normalized to midnight, even though "today" sounds like it should mean just the calendar date with no time attached. Your dictionary's keys were built by explicitly normalizing each Timestamp to midnight, so every key has a 00:00:00 time component, but the key you're looking up has whatever hour, minute, and second it happens to be right now -- Timestamp equality (and hashing, which is what dict lookup relies on) treats the date-plus-time as the whole value, so a date with a nonzero time never equals the same date at midnight. The fix is the same normalize() method used to build the dictionary's keys in the first place: call it on the lookup key too, so both sides represent the same point in time, not just the same calendar date in your head.`,
    answer: `pd.Timestamp.today() returns the current date plus the current time, not midnight -- it isn't automatically normalized just because "today" sounds date-only. Your dict's keys are midnight-normalized Timestamps, so a lookup key with a nonzero time of day never hashes equal to any of them, raising KeyError every time regardless of the actual date. Fix by calling .normalize() on the lookup key (or using pd.Timestamp.today().normalize()) to match the midnight convention your keys already use.`,
    python: `import pandas as pd

# keys built with an explicit midnight normalization
price_by_date = {
    pd.Timestamp("2026-11-01").normalize(): 101.5,
    pd.Timestamp("2026-11-02").normalize(): 102.0,
}

today_raw = pd.Timestamp.today()          # carries the current time, e.g. 14:37:02
print(today_raw)                           # NOT midnight

# WRONG: looking up a time-of-day-bearing key against midnight-only keys
try:
    price_by_date[today_raw]
except KeyError:
    print("KeyError -- today_raw doesn't match any midnight key")

# RIGHT: normalize the lookup key the same way the dict's keys were built
today_key = pd.Timestamp.today().normalize()
print(today_key)   # midnight, matches the dict's convention`,
    trap: `Assuming a method literally named today() must mean "just the date, no time" -- the name describes WHICH day, not the time resolution, and pandas gives you full datetime precision unless you explicitly strip it with normalize().`,
    followUp: `If your dict's keys were instead built from pd.Timestamp.now() calls from a DIFFERENT timezone-aware source than Timestamp.today(), would normalizing both sides to midnight be enough to make them comparable, or could a timezone mismatch still break the lookup?`,
  },
  {
    id: "qr-calendars-20261104-infer-freq-gaps-none",
    module: "calendars",
    title: "pd.infer_freq() returning None on a real trading calendar",
    difficulty: "warmup",
    question: `You load a year of daily close prices for one ticker into a DatetimeIndex and call pd.infer_freq(idx) to confirm it's a clean daily series before resampling. It returns None instead of "D" or "B", even though the data looks like an ordinary daily series with no obvious problems. What's actually going on, and what do you check first?`,
    thinking: `infer_freq() works by looking at the deltas between consecutive timestamps and only returns a frequency string if EVERY gap is consistent with one single regular offset -- it has no concept of "business days with occasional holidays missing," so a real exchange calendar (which skips weekends AND a scattered set of holidays) produces a sequence of mostly-1-day gaps with occasional 2-day (weekend) and 3-4 day (long weekend, holiday) gaps, none of which is a single uniform rule infer_freq can name. This is the normal, expected state of real trading-day data -- it is NOT evidence of corruption, duplicate rows, or a parsing bug, and the instinct to go hunting for a data quality issue is usually wasted effort. The right check is to look at the actual distribution of day-over-day gaps (mostly 1, some 2, a few 3+) and confirm they land on weekends/known holidays, rather than expecting infer_freq to validate a calendar it was never designed to understand.`,
    answer: `infer_freq() requires every consecutive gap to match ONE uniform offset, so a real exchange calendar's mix of 1-day gaps plus weekend and holiday gaps of 2+ days returns None -- that's expected behavior for genuine trading-day data, not corruption. Validate the series instead by checking the distribution of gaps directly (value_counts on the day differences) and confirming the irregular gaps line up with known non-trading days, rather than relying on infer_freq to bless it.`,
    python: `import pandas as pd

dates = pd.bdate_range("2026-01-01", "2026-03-31")
# simulate a real exchange calendar: drop a holiday in the middle (a 3-day gap, not just weekends)
dates = dates[dates != pd.Timestamp("2026-02-16")]   # Presidents' Day

print(pd.infer_freq(dates))   # None -- the holiday gap breaks the uniform-offset assumption

# RIGHT: inspect the actual gap distribution instead of trusting infer_freq
gaps = dates.to_series().diff().dropna()
print(gaps.value_counts().sort_index())
# Timedelta("1 day"): most rows, Timedelta("3 days"): the holiday-adjacent Monday gaps,
# Timedelta("4 days") for any three-day weekend -- exactly what a real calendar looks like`,
    trap: `Treating infer_freq() returning None as proof the data is broken and reaching for a reindex/ffill "fix" before checking whether the gaps are just ordinary holidays -- that fix can paper over a genuinely corrupt feed just as easily as it "resolves" perfectly healthy data.`,
    followUp: `If you reindexed this series onto date_range(freq="B") to force a clean business-day index, would that correctly add back Presidents' Day as a gap to fill, or would it introduce a NEW problem?`,
  },
  {
    id: "qr-calendars-20261105-tz-localize-already-aware-timestamp",
    module: "calendars",
    title: "Calling tz_localize on an already timezone-aware timestamp raises, and catching the error to fall back is a worse fix than it looks",
    difficulty: "core",
    question: `A vendor's fill timestamps arrive as strings like "2026-11-05T14:30:00-05:00" -- already timezone-aware, with the offset embedded. Your ingestion code runs pd.to_datetime(raw) then .dt.tz_localize("America/New_York") to tag every timestamp with the exchange's timezone, and it raises TypeError: Already tz-aware. A teammate suggests wrapping the call in try/except and falling back to .dt.tz_convert() whenever it raises. Is that a safe fix, or does it paper over something worse?`,
    thinking: `tz_localize and tz_convert do fundamentally different things, and pandas is correctly refusing to guess which one you meant. tz_localize ATTACHES a timezone label to a naive timestamp with no timezone information, treating the clock-face numbers as already being in that zone; tz_convert RE-EXPRESSES an already-aware timestamp in a different zone by actually shifting the clock-face numbers to match the new offset. Because pd.to_datetime correctly parsed the embedded "-05:00", the result is already aware (a fixed UTC offset, not yet America/New_York's named zone with DST rules), so calling tz_localize on it is ambiguous nonsense pandas raises specifically to block. The blind try/except doesn't fix the mismatch -- it silently uses tz_convert whenever the input happens to be aware and tz_localize whenever it's naive, with zero visibility into which branch ran for any given row, which is exactly how an upstream schema change (a vendor suddenly stripping offsets) could flip every row to the other code path without anyone noticing until the resulting timestamps are subtly wrong.`,
    answer: `tz_localize attaches a timezone to a naive timestamp with no timezone info; tz_convert re-expresses an already-aware timestamp in a different zone by shifting the clock time -- they aren't interchangeable, and pandas raises specifically because tz_localize on an already-aware timestamp is ambiguous. Branch explicitly on whether tz is None rather than catching the exception and silently falling back to tz_convert, since that hides exactly the kind of upstream schema change (offsets appearing or disappearing) this error exists to surface.`,
    python: `import pandas as pd

aware_raw = pd.Series(["2026-11-05T14:30:00-05:00"])
naive_raw = pd.Series(["2026-11-05 14:30:00"])

aware_ts = pd.to_datetime(aware_raw)   # already carries a fixed UTC offset
naive_ts = pd.to_datetime(naive_raw)   # genuinely has no timezone info

print(aware_ts.dt.tz, naive_ts.dt.tz)   # UTC-05:00 vs None

# WRONG: swallowing the error hides WHICH branch ran, for every row, silently
def fragile_localize(series: pd.Series) -> pd.Series:
    try:
        return series.dt.tz_localize("America/New_York")
    except TypeError:
        return series.dt.tz_convert("America/New_York")

# RIGHT: branch explicitly on awareness, so an upstream schema change is visible
def robust_localize(series: pd.Series) -> pd.Series:
    if series.dt.tz is None:
        return series.dt.tz_localize("America/New_York")
    return series.dt.tz_convert("America/New_York")

print(robust_localize(aware_ts).tolist())
print(robust_localize(naive_ts).tolist())`,
    trap: `Treating the TypeError as a nuisance to catch rather than a signal that the input's awareness assumption just changed -- a vendor silently switching from naive local timestamps to offset-aware ISO strings (or back) is exactly what this error is built to surface loudly, and a try/except around it converts that loud signal into permanent silence.`,
    followUp: `If the vendor's offset-aware timestamps use a fixed "-05:00" year-round, never switching to "-04:00" for daylight time, what does tz_convert("America/New_York") actually compute on a summer date, and is that fixed offset itself a data quality problem you'd need to flag separately?`,
  },
  {
    id: "qr-calendars-20261106-asymmetric-dst-transition-dates",
    module: "calendars",
    title: "US and UK clocks change on different Sundays -- a hardcoded offset pair breaks for exactly one week a year",
    difficulty: "hard",
    question: `You align US equity intraday data (quoted in America/New_York) with UK equity intraday data (quoted in Europe/London) by converting both to UTC using fixed constants: NY is UTC-5, London is UTC+0. Most of the year the alignment looks right. But every March and November, for about one week, trades that should line up minute-for-minute are off by an hour. What's happening, and what's the fix?`,
    thinking: `Work out why the mismatch is exactly one week, not the whole DST season. The US and UK both observe daylight saving time but switch on different Sundays, so for about a week each spring and fall one country has already sprung forward or fallen back while the other has not. A fixed NY equals UTC minus five, London equals UTC assumes both markets are permanently on one offset, which is wrong half the year, but the easy-to-miss part is that the two markets' clocks do not even move on the same calendar day, so a naive seasonal correction still breaks during the transition week itself, when the two offsets briefly diverge from their usual pairing. The only robust fix is to never hardcode an offset at all: store timestamps with their real IANA zone and let timezone-aware arithmetic resolve the correct instant for every timestamp, transition weeks included.`,
    answer: `The US and UK change clocks on different Sundays in both March and November, so for about a week each transition one market has already shifted its offset and the other has not, a fixed NY and London offset pair, even a seasonal version of it, is wrong exactly during that mismatched week because it assumes the two markets' offsets always move together. The fix is to never hardcode offsets: store each series with its real IANA timezone and use timezone-aware conversion, which resolves the correct instant for every timestamp automatically, transition weeks included.`,
    python: `import pandas as pd

# naive: markets hardcoded to "standard" UTC offsets year-round
ny_fixed_offset = pd.Timedelta(hours=-5)      # WRONG for roughly half the year
london_fixed_offset = pd.Timedelta(hours=0)   # WRONG for roughly half the year

# US springs forward Mar 8, 2026; UK doesn't switch until Mar 29 -- this
# date sits right inside the mismatched week
ts_ny_local = pd.Timestamp("2026-03-10 09:30")

naive_utc = ts_ny_local - ny_fixed_offset
print(naive_utc)   # 2026-03-10 14:30:00 -- wrong, NY is on UTC-4 this week, not UTC-5

# RIGHT: localize to the real IANA zone and let pandas resolve the true offset
tz_aware_utc = ts_ny_local.tz_localize("America/New_York").tz_convert("UTC")
print(tz_aware_utc)   # 2026-03-10 13:30:00+00:00 -- correct, daylight time already in effect

# London needs the same treatment, with its own, different transition date
ts_london_local = pd.Timestamp("2026-03-10 14:30")
london_utc = ts_london_local.tz_localize("Europe/London").tz_convert("UTC")
print(london_utc)   # 2026-03-10 14:30:00+00:00 -- UK still on standard time, unaffected yet`,
    trap: `Patching the bug with a seasonal "summer/winter" offset table instead of removing hardcoded offsets entirely -- that only moves the bug's boundary, but since the US and UK don't switch on the same date, there will always be a window where a seasonal hardcoded table is wrong for one side, unless you hand-maintain and re-check a separate boundary date per market pair every single year.`,
    followUp: `If you store every timestamp with a true IANA timezone instead of a UTC offset, what happens to a timestamp that falls during the one hour US clocks "repeat" every November when DST ends, and why is that a separate problem tz-aware timestamps alone don't fully solve?`,
  },
  {
    id: "qr-calendars-20261107-dst-bar-length-distortion",
    module: "calendars",
    title: "A daylight-saving transition inside a daily resample window silently makes one bar 23 or 25 hours long, distorting a volume-per-hour feature",
    difficulty: "core",
    question: `You resample a tz-aware intraday feed to daily bars with df.tz_convert("America/New_York").resample("1D").agg(...) and compute a volume-per-hour feature by dividing each day's total volume by 24. On the Sunday nights DST changes in March and November, that feature jumps noticeably even though nothing unusual happened in the market. Why, and how do you fix it?`,
    thinking: `"1D" as a resample frequency means exactly 24 wall-clock hours have elapsed between bin edges only when you're working in a fixed-offset or UTC timezone; once the data is tz-aware in a zone that actually observes daylight saving, pandas' calendar-day resampling bins by LOCAL calendar date, and the local day containing a DST transition is genuinely 23 hours long in spring and 25 hours long in fall -- that's correct arithmetic, not a bug, but your downstream feature assumed a constant 24-hour denominator. Dividing by a flat 24 on those two days each year either overstates or understates volume-per-hour by about 4%, a small but real distortion that recurs predictably twice a year and will quietly show up as a feature outlier if you ever flag unusual days. The fix is to compute the actual elapsed hours per bin instead of assuming a constant, which pandas can hand you directly from the bin edges.`,
    answer: `Resampling tz-aware data to "1D" bins by local calendar date, and the day a DST transition falls on genuinely has 23 or 25 wall-clock hours, not 24 -- so dividing by a hardcoded 24 misstates volume-per-hour specifically on those two days each year. Fix it by computing each bin's actual duration from its start/end timestamps (or by working in a fixed-offset timezone like UTC for the resample step) instead of assuming every daily bin is the same length.`,
    python: `import pandas as pd

idx = pd.date_range("2026-11-07 00:00", "2026-11-09 23:00", freq="h", tz="America/New_York")
volume = pd.Series(1000, index=idx)  # flat volume per hour for clarity

daily_volume = volume.resample("1D").sum()

# WRONG: assumes every daily bin spans exactly 24 hours
wrong_vol_per_hour = daily_volume / 24
print(wrong_vol_per_hour)

# RIGHT: measure each bin's actual elapsed hours from its own boundaries --
# the next bin's start timestamp minus this bin's start gives the true span
bin_starts = daily_volume.index
bin_ends = bin_starts.shift(1, freq="1D")
actual_hours = (bin_ends - bin_starts).total_seconds() / 3600.0
right_vol_per_hour = daily_volume / actual_hours
print(right_vol_per_hour)
# on Nov 1 2026 (fall-back Sunday), actual_hours is 25, not 24 --
# wrong_vol_per_hour overstates that day's rate by about 4%`,
    trap: `"Fixing" this by switching the whole pipeline to resample in naive UTC to dodge DST entirely, which removes the bug but also silently breaks any OTHER feature that depends on the local trading-session boundary (like a session-open flag), since UTC midnight no longer lines up with any meaningful market event.`,
    followUp: `If instead of resample("1D") you anchored daily bins at the NYSE open instead of local midnight, would the DST-transition day's bin length distortion still occur, and if so, on which exact bin?`,
  },
  {
    id: "qr-calendars-20261108-bdate-range-vs-exchange-calendar",
    module: "calendars",
    title: "pd.bdate_range() generates generic Monday-Friday business days, not actual NYSE trading days -- holidays and half days silently diverge from it",
    difficulty: "warmup",
    question: `You use pd.bdate_range(start, end) to build the set of "expected" trading dates for a US equities backtest, then flag any date in your price data NOT in that range as a bad extra row. Over a multi-year span, this flags a bunch of real trading days as bad and never flags some genuine market holidays. What's wrong with using bdate_range as your trading calendar, and what should you use instead?`,
    thinking: `bdate_range only encodes the plain Gregorian rule "Monday through Friday," nothing about the specific dates the US market is actually closed -- New Year's Day, MLK Day, Presidents Day, Good Friday (not even a federal holiday, so it's easy to forget), Memorial Day, Juneteenth, July 4th, Labor Day, Thanksgiving, and Christmas -- so it will treat a real market holiday as an "expected" trading day and flag any price row missing on it as if something were wrong, while having no concept at all of early-close half days (the day after Thanksgiving, Christmas Eve). The fix isn't a smarter filter layered on top of bdate_range, it's replacing the whole source of truth for what counts as a trading day with an actual exchange calendar, such as pandas_market_calendars's NYSE calendar, which encodes the real holiday list and session open/close times directly.`,
    answer: `bdate_range only knows Monday-through-Friday, not actual market closures, so it both treats real NYSE holidays as "expected" trading days and has no way to represent early-close half days at all. Use a real exchange calendar (pandas_market_calendars's NYSE calendar, or at minimum a CustomBusinessDay built from USFederalHolidayCalendar as a partial fix) as the source of truth for valid trading dates instead of a generic weekday range.`,
    python: `import pandas as pd
import pandas_market_calendars as mcal

# WRONG: bdate_range knows nothing about market holidays
generic = pd.bdate_range("2026-01-01", "2026-01-20")
print("MLK Day (NYSE closed) in generic range:", pd.Timestamp("2026-01-19") in generic)
# True -- bdate_range has no idea NYSE is closed that Monday

# RIGHT: use the actual exchange calendar as the source of truth
nyse = mcal.get_calendar("NYSE")
schedule = nyse.schedule(start_date="2026-01-01", end_date="2026-01-20")
real_trading_days = schedule.index
print("MLK Day in real NYSE trading days:", pd.Timestamp("2026-01-19") in real_trading_days)
# False -- correctly excluded`,
    trap: `Patching bdate_range by manually subtracting a hardcoded holiday list -- that list needs re-checking every single year because holidays shift (and Good Friday isn't even covered by pandas' own USFederalHolidayCalendar), so the patch silently goes stale instead of failing loudly when a new year's dates roll around.`,
    followUp: `If you only ever work with daily close-to-close bars and never touch intraday data, does the early-close half-day distinction matter at all, or does it still bite you somewhere in a daily-only pipeline?`,
  },
  {
    id: "qr-calendars-20261109-date-range-periods-freq-offbyone",
    module: "calendars",
    title: "date_range(periods=..., freq=...) anchors to the frequency's own grid, not the day-of-month your start happens to be",
    difficulty: "warmup",
    question: `You call pd.date_range(start="2026-01-01", periods=12, freq="M") expecting it to land exactly on "2026-12-01", but the last date isn't what you expected, and a teammate's pd.date_range(start="2026-01-01", end="2026-12-01", freq="M") produces a DIFFERENT number of dates than yours. What's going on, and which call should you trust for an exact calendar grid?`,
    thinking: `freq="M" anchors to MONTH-END, not month-start, so date_range walks forward from start by month-end boundaries regardless of what day of the month start itself falls on -- with start="2026-01-01" the first generated date is "2026-01-31," not "2026-01-01," and periods=12 then counts 12 month-ends forward, landing on "2026-12-31," nowhere near "2026-12-01." Passing BOTH start and end doesn't fix the mismatch either: date_range intersects the requested frequency's grid with the [start, end] window, so if end itself doesn't sit exactly on that grid, it's silently excluded rather than included as a shorter final period. The fix is picking a frequency alias that matches your intent (MS for month-start), and treating end as "included only if it's on-grid," never as a guaranteed last element.`,
    answer: `freq="M" generates month-END dates regardless of what day start falls on, so periods=12 from a January 1st start lands on December 31st, not December 1st. Combining start and end doesn't guarantee end appears either -- date_range only includes grid points inside the window, silently dropping the boundary if end isn't exactly on-grid. Use freq="MS" for month-start anchoring, and always verify the actual endpoints with date_range(...)[-1] rather than assuming periods or end landed where expected.`,
    python: `import pandas as pd

# "M" anchors to month-END, not the day start happens to be on
month_end = pd.date_range(start="2026-01-01", periods=12, freq="M")
print("first/last with freq=M: ", month_end[0].date(), month_end[-1].date())
# first is 2026-01-31, not 2026-01-01 -- periods counts forward from there

# "MS" anchors to month-START, matching the intent of a Jan-1 start date
month_start = pd.date_range(start="2026-01-01", periods=12, freq="MS")
print("first/last with freq=MS:", month_start[0].date(), month_start[-1].date())

# passing end doesn't guarantee end appears -- only on-grid points do
grid = pd.date_range(start="2026-01-01", end="2026-12-15", freq="MS")
print("count with end=Dec 15, freq=MS:", len(grid), "last date:", grid[-1].date())
# Dec 15 isn't a month-start, so it's silently excluded -- last date is Dec 1`,
    trap: `Assuming the N-th generated date always equals "N periods of calendar time after start" in the everyday sense -- periods counts GRID POINTS of the chosen frequency, and the grid's own anchoring (month-end vs month-start, week-ending-Sunday vs week-ending-Friday) decides where those points fall, independent of what start happens to literally be.`,
    followUp: `Would date_range(start="2026-01-01", periods=12, freq="MS") and date_range(start="2026-01-01", periods=12, freq="30D") produce the same set of dates, or does a fixed 30-day offset drift away from calendar month boundaries over a year?`,
  },
  {
    id: "qr-calendars-20261110-crypto-equity-session-mismatch",
    module: "calendars",
    title: "Aligning a 24/7 crypto asset against a 6.5-hour equity session calendar before computing a daily cross-asset correlation",
    difficulty: "hard",
    question: `You want the daily correlation between BTC and SPX. BTC trades continuously, so its "close" is whatever price happens to exist at midnight UTC. SPX only trades 9:30am-4pm Eastern. If you naively take each series' midnight-UTC snapshot and SPX's own 4pm close and line them up by calendar date, what's wrong with the resulting correlation, and how do you fix the alignment?`,
    thinking: `A "daily return" is only a well-defined, comparable number once both sides agree on WHICH window of real time it summarizes -- BTC's midnight-to-midnight UTC return covers a 24-hour window that includes the entire SPX overnight gap plus SPX's own trading session, while SPX's 4pm-to-4pm close-to-close return covers a completely different, mostly-non-overlapping window that excludes BTC's overnight moves entirely. Lining them up "by calendar date" hides that they're not measuring the same stretch of time at all, so a chunk of real information (BTC's reaction during SPX's closed hours, SPX's reaction catching up the next session) ends up misattributed to the WRONG day on one side or the other, which biases the correlation (usually toward understating same-day co-movement and creating spurious lead-lag). The fix is to pick one consistent window both series can honor -- most commonly, sample BTC's price at the SAME two clock times that bound the SPX session (e.g., BTC's price at 9:30am ET and 4pm ET) so both "daily returns" cover the identical real-time interval, even though BTC was tradable the whole time and SPX wasn't.`,
    answer: `Midnight-UTC BTC and 4pm-ET SPX closes summarize two different, barely-overlapping stretches of real time, so lining them up by calendar date compares returns over mismatched windows -- it understates true same-day co-movement and can manufacture spurious lead-lag between the series. Fix it by sampling BTC's price at the SAME two clock timestamps that bound the SPX session (its 9:30am and 4pm ET prints), so both series' "daily return" covers the identical real-time interval, then compute correlation on those matched windows.`,
    python: `import pandas as pd

# intraday BTC prices, available around the clock
btc = pd.Series(
    [60000, 60500, 61200, 60800, 61500],
    index=pd.to_datetime([
        "2026-03-02 09:30", "2026-03-02 16:00",
        "2026-03-03 09:30", "2026-03-03 16:00",
        "2026-03-04 09:30",
    ]).tz_localize("America/New_York"),
)

# WRONG: snap BTC to midnight UTC and SPX to 4pm ET, "align by date" -- mismatched windows
# (illustrative -- the point is the mismatch, not this specific resample call)

# RIGHT: sample BTC at the SAME two clock times that bound SPX's session
session_open = btc.between_time("09:30", "09:30")
session_close = btc.between_time("16:00", "16:00")
btc_session_return = (session_close.values - session_open.values) / session_open.values
print("BTC return over the SAME window SPX was open:", btc_session_return.round(4))
# this is now directly comparable to SPX's own 9:30-to-4pm close-to-close return`,
    trap: `Thinking the fix is just "use a finer timestamp" or "resample both to daily" -- resampling to daily is exactly the operation that hides the mismatch; the fix is choosing matching CLOCK TIMES for the window boundaries, not a finer or coarser frequency.`,
    followUp: `If you instead wanted to measure how much BTC moves in reaction to SPX's close specifically, would you compare BTC's return from 4pm ET today to 4pm ET tomorrow, or 4pm ET today to 9:30am ET tomorrow -- and why might the choice matter for a lead-lag claim?`,
  },
  {
    id: "qr-calendars-20261111-half-day-vwap-fixed-session-length",
    module: "calendars",
    title: "A fixed 6.5-hour session assumption for intraday VWAP silently breaks on early-close half days",
    difficulty: "core",
    question: `You compute each day's volume-weighted average price (VWAP, a benchmark price weighted by how much traded at each level, not a simple average) by resampling intraday bars from 9:30am to a fixed 4:00pm close. On the day before Thanksgiving and on Christmas Eve, the NYSE closes early at 1:00pm. What goes wrong if your resample window doesn't know that, and does it silently produce a wrong number or an obviously broken one?`,
    thinking: `A fixed 9:30-to-4:00 resample window on a half day doesn't error -- it just has no bars between 1:00pm and 4:00pm, so pandas resamples over mostly-empty buckets and the VWAP calculation (sum of price*volume over sum of volume) still returns a number, just one computed from fewer, earlier-session-only bars than every other day. That's the dangerous case: a silently-still-valid-looking output, not a crash. The volume *composition* of a half day is also structurally different -- there's no afternoon lull and no closing-auction volume spike, which on a normal day can be 5-10% of the day's total volume -- so even a VWAP computed correctly over the truncated window isn't comparable to a full-day VWAP. The fix is sourcing actual exchange session boundaries per date, not hardcoding 9:30/4:00, exactly like the bdate_range-vs-exchange-calendar problem but for intraday close TIME instead of trading DATE.`,
    answer: `Nothing raises -- the resample just has no bars after 1:00pm on a half day, so it silently computes VWAP over a truncated session instead of a full one, and that truncated VWAP is missing the closing-auction volume spike that a normal day's VWAP includes. The fix is to look up each date's actual session close (e.g. via an exchange calendar library) instead of hardcoding 4:00pm, so the resample window matches the real session on both full and half days.`,
    python: `import pandas as pd

# six 1-hour bars starting 9:30 -- enough to span a full day OR a half day
idx = pd.date_range("2026-11-25 09:30", periods=7, freq="1h")
bars = pd.DataFrame({"price": [100, 101, 102, 103, 104, 105, 106],
                      "volume": [1000, 900, 800, 700, 600, 2500, 3000]}, index=idx)

full_close = pd.Timestamp("2026-11-25 16:00")
half_close = pd.Timestamp("2026-11-25 13:00")   # day before Thanksgiving -- actual NYSE close

def vwap(df: pd.DataFrame, session_close: pd.Timestamp) -> float:
    window = df.loc[df.index <= session_close]
    return (window["price"] * window["volume"]).sum() / window["volume"].sum()

print("VWAP using hardcoded 4pm close:", round(vwap(bars, full_close), 3))
print("VWAP using correct half-day close:", round(vwap(bars, half_close), 3))
# the hardcoded version pulls in bars that never actually traded that day -- a silently wrong number, not an error`,
    trap: `Noticing the half-day problem only on Thanksgiving-eve and Christmas Eve and hand-patching those two dates -- there are other scheduled early closes (e.g. the day before Independence Day in some years) and unscheduled ones, so a hardcoded exception list drifts stale exactly like a hardcoded holiday list does.`,
    followUp: `If a stock halts and reopens on an otherwise-normal full day, should your session-close lookup treat that the same way as a scheduled half day for VWAP purposes, or is a halt a fundamentally different kind of "missing afternoon volume"?`,
  },
  {
    id: "qr-calendars-20261112-funding-rate-snap-times",
    module: "calendars",
    title: "Crypto perpetual funding timestamps: snapping to a fixed UTC schedule, not an exchange calendar",
    difficulty: "hard",
    question: `You are building a feature from a crypto perpetual swap's funding rate, which most exchanges settle at fixed instants -- 00:00, 08:00, and 16:00 UTC, every single day including weekends and holidays. How do you align a continuous trade and quote tick stream to those funding timestamps in pandas, and why would reaching for an exchange trading calendar here be the wrong tool entirely?`,
    thinking: `The first thing to notice is that there is no exchange calendar here at all -- perpetual futures trade continuously, so there is no trading day, holiday, or session to align to. The funding schedule is just three fixed wall-clock instants per day, defined once in UTC and never adjusted for weekends or DST, which makes this simpler than an equities calendar, not harder, so resist importing a holiday calendar library out of habit. The actual tool is snapping a timestamp index onto a known fixed grid: build the funding timestamps directly with date_range on an eight-hour frequency, then use merge_asof with a backward direction to tag every tick with its most recent funding event. The detail worth stating out loud in an interview: funding is paid on open positions at the instant of settlement, so get the boundary convention right or you misattribute a payment to the wrong period.`,
    answer: `Crypto perpetuals trade 24/7 with no sessions or holidays, so you do not need an exchange calendar -- you need a plain fixed UTC grid. Build the three daily funding timestamps with date_range on an eight-hour frequency anchored at UTC midnight, then use merge_asof with direction backward to tag every tick with its most recent funding event. Get the boundary convention right -- inclusive at the funding instant -- or you shift a payment to the wrong period.`,
    python: `import pandas as pd

# ticks: a continuous 24/7 stream -- no gaps for weekends or holidays
ticks = pd.DataFrame({
    "ts": pd.to_datetime(
        ["2026-11-10 07:59:59", "2026-11-10 08:00:01", "2026-11-10 15:59:00"],
        utc=True,
    ),
    "price": [63100.0, 63120.0, 63200.0],
})

# funding settles on a FIXED UTC grid every 8 hours, forever -- no
# holiday calendar, no weekend skip, no DST shift. freq="8h" anchored
# at UTC midnight is the entire calendar needed here.
funding_times = pd.date_range("2026-11-01", "2026-11-13", freq="8h", tz="UTC")
funding = pd.DataFrame({"funding_ts": funding_times})

# merge_asof with direction="backward" tags each tick with the most
# recent funding event at or before it -- the vectorized "snap to
# grid" step, done once, instead of a per-row search.
ticks_sorted = ticks.sort_values("ts")
tagged = pd.merge_asof(
    ticks_sorted, funding.sort_values("funding_ts"),
    left_on="ts", right_on="funding_ts", direction="backward",
)
print(tagged)`,
    trap: `The common wrong move is treating this like equities and pulling in an exchange holiday calendar, or even plain business-day logic -- there are no holidays or weekends to skip here, so that machinery only gets in the way. The subtler failure is the boundary: merge_asof's backward direction is inclusive of an exact match, so a tick stamped at precisely 08:00:00.000000 attaches to THAT funding event, not the previous one -- if the exchange actually settles a few hundred milliseconds off from the printed instant, you can misattribute the payment unless you check the venue's own documentation for which side of the boundary is correct.`,
    followUp: `How would this change if you were building a feature on the funding RATE itself, predicted versus realized, where the rate is fixed and announced some interval before it is actually paid out?`,
  },
  {
    id: "qr-calendars-20261113-today-vs-now-midnight",
    module: "calendars",
    title: "pd.Timestamp.today() silently drops the time-of-day, unlike pd.Timestamp.now()",
    difficulty: "warmup",
    question: `You're computing "minutes since this alert fired" as pd.Timestamp.today() minus the alert's timestamp, and the number comes out far too large whenever you run it in the afternoon. What's wrong?`,
    thinking: `Timestamp.today() and Timestamp.now() look interchangeable but aren't: now() returns the actual current moment, including hours, minutes, seconds, and microseconds, while today() normalizes to midnight of the current date -- same date, but with the clock zeroed out. Subtracting an intraday alert timestamp from today() therefore always measures "time since midnight," which grows all day and has nothing to do with when the alert actually fired. This is the kind of one-word swap that passes a quick read and a unit test run at the wrong hour, and only shows up as "the number is wrong, but only sometimes" once someone runs it at 2pm instead of 9:01am. The fix is using now() (or a timezone-aware utcnow()) whenever the time-of-day component actually matters, reserving today() for genuinely date-only comparisons like "which calendar day is this."`,
    answer: `pd.Timestamp.today() normalizes to midnight -- it keeps the current date but zeroes out the time, while pd.Timestamp.now() keeps the actual current time. Subtracting an intraday timestamp from today() measures time-since-midnight, not time-since-the-event, so the gap grows all day regardless of when the alert actually fired. Swap in now() (or a timezone-aware equivalent) whenever the time-of-day matters, and reserve today() for date-only comparisons.`,
    python: `import pandas as pd

alert_fired = pd.Timestamp("2026-11-13 09:31:00")

# today() keeps the date but zeroes the clock -- NOT "right now"
wrong_elapsed = pd.Timestamp.today() - alert_fired

# now() keeps the actual current time
correct_elapsed = pd.Timestamp.now() - alert_fired

print("today() gives midnight of today:", pd.Timestamp.today())
print("now() gives the actual current moment:", pd.Timestamp.now())
print("wrong elapsed (grows with time-of-day):", wrong_elapsed)
print("correct elapsed (actual time since the alert):", correct_elapsed)`,
    trap: `Assuming today() and now() are just two spellings of "right now" because both return a Timestamp dated today -- today() is a DATE function with the time truncated to midnight, not a clock function.`,
    followUp: `If this pipeline runs across multiple timezones, what else would you change beyond swapping today() for now()?`,
  },
  {
    id: "qr-calendars-20261114-to-period-month-key",
    module: "calendars",
    title: "to_period('M') for a monthly join key, and why it beats truncating a timestamp by hand",
    difficulty: "core",
    question: `You have a daily price panel and a monthly-rebalanced signal keyed by month. You need to join the signal onto every daily row in its month. What's the clean way to build the join key, and what goes wrong if you build it with string slicing instead?`,
    thinking: `The join key here is "which calendar month does this timestamp belong to," and you want that represented as its own comparable, sortable type, not a side effect of string formatting. to_period('M') converts a Timestamp into a Period object anchored to the month -- two timestamps in the same month produce the EQUAL Period regardless of day, and Periods sort and compare correctly across year boundaries, unlike a string you built by slicing. The string-slicing approach (taking the first several characters of a formatted date) looks like it works until you hit an edge case: a timestamp whose string representation isn't the plain format you assumed, or simply the fact that you now have a string column that can't be compared with <= to answer "is this month before that one" without re-parsing it first. A Period is a first-class date-like type the rest of pandas already understands.`,
    answer: `Use ts.dt.to_period("M") to collapse each daily timestamp to its calendar month as a proper Period, then merge the daily frame to the monthly signal frame on that period column. Periods compare and sort correctly and survive oddly-formatted or timezone-aware timestamps, unlike slicing the first few characters of a string representation, which breaks the moment the string format isn't what you assumed.`,
    python: `import pandas as pd

daily = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-05", "2026-01-28", "2026-02-02"]),
    "ticker": ["AAPL", "AAPL", "AAPL"],
})
monthly_signal = pd.DataFrame({
    "month": pd.to_datetime(["2026-01-01", "2026-02-01"]).to_period("M"),
    "ticker": ["AAPL", "AAPL"],
    "signal": [0.8, -0.3],
})

# to_period("M") maps every day in a calendar month to the SAME Period
# value -- this is the join key, not a timestamp you re-derive by hand
daily["month"] = daily["date"].dt.to_period("M")

merged = daily.merge(monthly_signal, on=["month", "ticker"], how="left")
print(merged[["date", "month", "signal"]])
#         date   month  signal
# 0 2026-01-05 2026-01     0.8
# 1 2026-01-28 2026-01     0.8
# 2 2026-02-02 2026-02    -0.3`,
    trap: `Building the join key with date.astype(str).str[:7] instead -- it happens to work on a clean naive-timestamp column, then silently breaks the moment the underlying string format isn't plain ISO (a locale-specific format, a timezone offset tacked on, a different string length), while the Period-based key never cared about string formatting in the first place.`,
    followUp: `How would you handle a signal that rebalances on a fixed day of the month (like the 15th) instead of calendar-month boundaries?`,
  },
  {
    id: "qr-calendars-20261115-dst-fallback-duplicate-hour",
    module: "calendars",
    title: "Resampling intraday timestamps across a DST fall-back transition: the hour that occurs twice, and why naive tz_localize throws",
    difficulty: "hard",
    question: `You're resampling intraday tick data for a US-listed instrument into 1-minute bars across the daylight-saving fall-back transition in November, where the local clock goes from 2:00 AM back to 1:00 AM. What breaks, and how do you handle it?`,
    thinking: `Your first instinct might be "this only affects 1-2 AM, markets are closed then, who cares" -- true for US cash equities, but the bug isn't about whether anyone trades at 1 AM, it's about whether your timestamp arithmetic is even well-defined there. In local wall-clock time, 1:00 AM through 1:59 AM happens TWICE on fall-back day: once before the clock rolls back, once after. If your timestamps are naive (no UTC offset attached) and you try to localize them to a timezone, pandas can't tell which occurrence you mean and raises an ambiguous-time error, or silently guesses wrong if you don't pass the right argument explicitly. The fix is to never let timestamps go naive in the first place -- store everything as UTC internally, convert to local only for display.`,
    answer: `Store and resample in UTC, converting to local time only for display -- UTC has no repeated or skipped hours, so resampling is always well-defined there. If you must localize naive local timestamps that fall in the repeated hour, pandas' tz_localize needs an ambiguous argument (an explicit bool array, or "infer" if the data is monotonically ordered) to resolve which occurrence of 1 AM you mean; otherwise it raises an AmbiguousTimeError.`,
    python: `import pandas as pd

# naive local timestamps spanning the Nov DST fall-back hour (repeats 01:00-01:59)
naive_times = pd.to_datetime(["2026-11-01 00:30", "2026-11-01 01:30", "2026-11-01 01:30", "2026-11-01 03:30"])

# WRONG: localizing naive timestamps straight into the ambiguous hour
# raises an error on the duplicate 01:30 without extra information
try:
    naive_times.tz_localize("America/New_York")
except Exception as e:
    print("ambiguous time error:", type(e).__name__)

# RIGHT: tell pandas which occurrence each row is -- True means "before
# the clock falls back" (still daylight time), False means "after"
is_dst_occurrence = [True, True, False, False]
localized = naive_times.tz_localize("America/New_York", ambiguous=is_dst_occurrence)
print(localized)

# best practice: this problem doesn't exist in UTC -- resample there instead
utc_times = localized.tz_convert("UTC")`,
    trap: `Treating this as a once-a-year, low-priority edge case because US cash equities are closed at 1 AM -- any system computing funding timestamps, overnight futures sessions, or crypto (which never closes) hits the ambiguous hour in a window that actually trades, and a silently wrong assumption there misprices or misorders real data.`,
    followUp: `What's the equivalent failure mode on the spring-forward transition, where the clock skips 2:00-2:59 AM entirely?`,
  },
  {
    id: "qr-calendars-20261116-weekday-isoweekday-offbyone",
    module: "calendars",
    title: "weekday() vs isoweekday(): an off-by-one when encoding day-of-week as a feature",
    difficulty: "warmup",
    question: `You add a day-of-week feature by calling .dt.weekday on a DatetimeIndex to test for a "Monday effect" in returns. A coworker's version uses .dt.isoweekday() instead. Do the two features actually agree, and why does it matter which one you pick?`,
    thinking: `Before trusting any day-of-week feature, pin down what "0" actually means, because pandas gives you two different conventions that look interchangeable but aren't. weekday() follows Python's datetime convention: Monday is 0, Sunday is 6. isoweekday() follows the ISO 8601 standard: Monday is 1, Sunday is 7 -- notice there's no 0 at all. The two encodings never disagree on WHICH day is Monday, only on the integer you'd use to filter for it, so a bug here doesn't look like garbage data, it looks like a plausible number that's simply shifted by one. If you filter for "Monday" using weekday() == 1 you're silently selecting Tuesdays, and the kind of one-off visual spot-check most people do first often won't catch it, because a handful of rows checked by hand can accidentally land on days where the mistake doesn't change anything you'd notice.`,
    answer: `They encode the same ordering of days with different integers: weekday() is 0-indexed from Monday (Monday=0, Sunday=6), isoweekday() is 1-indexed from Monday (Monday=1, Sunday=7). Mixing the two conventions, or hardcoding "0 means Monday" after switching from one to the other, silently shifts every day-of-week filter by one day. Pick one convention, name the column so the convention is obvious, and never hardcode the magic number without a comment.`,
    python: `import pandas as pd

dates = pd.date_range("2026-11-16", periods=7, freq="D")  # Mon 11/16 .. Sun 11/22

df = pd.DataFrame({
    "date": dates,
    "weekday_0idx": dates.weekday,          # Monday = 0 ... Sunday = 6
    "isoweekday_1idx": dates.isoweekday(),  # Monday = 1 ... Sunday = 7
})
print(df)

# bug: filtering for Monday using the ISO convention's number against
# the 0-indexed column silently grabs Tuesday instead
wrong_monday_mask = df["weekday_0idx"] == 1
print(df.loc[wrong_monday_mask, "date"])  # Tuesday, not Monday

right_monday_mask = df["weekday_0idx"] == 0
print(df.loc[right_monday_mask, "date"])  # actually Monday`,
    trap: `Hardcoding the integer for "Monday" after copy-pasting code that used the other convention -- both columns are valid integers in a sensible range, so there's no error or NaN to flag the mistake, just a feature that's quietly testing for the wrong day every single week.`,
    followUp: `If you wanted an "is it the first trading day of the week" feature instead of a calendar Monday, how would a Monday holiday make raw weekday()/isoweekday() mislead you?`,
  },
  {
    id: "qr-calendars-20261117-bday-vs-timedelta",
    module: "calendars",
    title: "pd.offsets.BDay() vs Timedelta(days=1): two different things both called 'add one day'",
    difficulty: "warmup",
    question: `You write ts + pd.Timedelta(days=1) to get "tomorrow", and elsewhere in the same codebase someone writes ts + pd.offsets.BDay(1). On a Friday timestamp, these give different answers. Why, and which one do you actually want for "the next trading day"?`,
    thinking: `A Timedelta is a fixed span of wall-clock time -- adding one always moves forward by exactly that many hours, with zero awareness of what day of the week you land on. A DateOffset like BDay is calendar-aware: it knows what a weekend is and snaps forward over it, so it answers a "where on this calendar" question instead of a "how much time passed" question. Adding Timedelta(days=1) to a Friday close lands on Saturday; adding BDay(1) lands on Monday. The catch is BDay only understands weekends, not exchange holidays, so it's still not a true "next trading day" offset on its own -- that needs CustomBusinessDay with an actual holiday calendar plugged in.`,
    answer: `Timedelta is a fixed 24-hour span, so it lands on Saturday when added to a Friday timestamp. BDay is a calendar-aware DateOffset that skips weekends, so it lands on Monday instead. For "next trading day" you want an offset, not a duration -- but plain BDay only knows about weekends, not holidays, so for a real exchange calendar you still need CustomBusinessDay with the actual holiday list.`,
    python: `import pandas as pd

friday = pd.Timestamp("2026-11-13")  # a Friday

# Timedelta: a fixed 24-hour span, calendar-blind
print(friday + pd.Timedelta(days=1))  # 2026-11-14, a Saturday

# BDay: a DateOffset, skips Sat/Sun but knows nothing about holidays
print(friday + pd.offsets.BDay(1))    # 2026-11-16, a Monday

# BDay's blind spot: it would happily land on a market holiday
# like Thanksgiving if one fell on that Monday -- only a real
# exchange calendar (CustomBusinessDay + a holiday list) avoids that`,
    trap: `Using BDay() (or date_range(freq="B")) as if it were a real trading calendar -- it only filters out Saturday and Sunday, so any fixed exchange holiday silently passes through as a valid "business day".`,
    followUp: `How would you build an offset that actually skips both weekends and a specific exchange's holiday list?`,
  },
  {
    id: "qr-calendars-20261118-trading-day-of-month-counter",
    module: "calendars",
    title: "Counting the Nth trading day of the month for a turn-of-month feature, without counting calendar days",
    difficulty: "warmup",
    question: `You want a feature flagging "this is the 1st, 2nd, or 3rd trading day of the month" to capture a turn-of-month effect (institutional flows tend to cluster right after month-end). Why can't you just use the date's calendar day-of-month number, and how do you build the real trading-day counter in pandas?`,
    thinking: `The calendar day-of-month counts calendar days, so the 1st of the month is day 1 whether or not it was a trading day -- if the 1st falls on a Saturday, your "day 1" flag never fires at all that month, while the real first trading day (the following Monday) gets the wrong number entirely. What you actually want is a counter that only increments on rows that exist in your trading-day index, restarting at the start of each month. Group by a monthly period key and number the rows within each group by their position in that group -- that position already IS "trading day within the month" as long as the panel is sorted chronologically and contains only real trading sessions, with no gap-filled placeholder rows for holidays sitting in there to throw the count off.`,
    answer: `Calendar day-of-month is wrong because it ignores whether that date was actually a trading session, so "day 1" can silently never occur, or land on the wrong actual session, in a month where the 1st falls on a weekend or holiday. Build the real counter with df.groupby(df.index.to_period("M")).cumcount() + 1 on a panel that is already sorted by date and restricted to real trading sessions -- that gives 1, 2, 3, ... counting only sessions that actually traded, restarting each month, with no day-of-month arithmetic involved at all.`,
    python: `import pandas as pd

sessions = pd.bdate_range("2026-01-29", "2026-02-05")  # spans a weekend gap
df = pd.DataFrame({"session": sessions}).set_index("session")

# WRONG: calendar day-of-month never equals 1, 2, or 3 reliably if the
# month starts on a weekend -- Feb 1, 2026 is a Sunday, so day-of-month
# jumps straight to 2 on the first real trading day of February
df["calendar_day"] = df.index.day

# RIGHT: cumcount within each monthly period numbers only real sessions,
# restarting at 1 for the first trading day of each month
month_key = df.index.to_period("M")
df["trading_day_of_month"] = df.groupby(month_key).cumcount() + 1
df["is_turn_of_month"] = df["trading_day_of_month"] <= 3

print(df)`,
    trap: `Running this on a panel that still has gap-filled or forward-filled rows for non-trading days. cumcount() has no idea what a holiday is -- it just numbers whatever rows are physically present, so a single secret placeholder row for a holiday throws off every count for the rest of that month.`,
    followUp: `The turn-of-month effect is usually described as "the last trading day of one month through the first few of the next," not just the first few days of the new month. How would you extend this counter to flag that straddling window instead?`,
  },
  {
    id: "qr-calendars-20261119-bdate-range-ignores-holidays",
    module: "calendars",
    title: "pd.bdate_range() only skips weekends -- it has no idea Thanksgiving or Christmas exist",
    difficulty: "warmup",
    question: `You build a trading calendar for 2026 with pd.bdate_range(start='2026-01-01', end='2026-12-31') and use it to check that your price panel has no missing dates. The check passes cleanly, but you later discover your price panel has rows for July 4th and December 25th that are just forward-filled copies of the prior close. What went wrong with the calendar check?`,
    thinking: `bdate_range's freq='B' default means exactly one thing: Monday through Friday. It has no concept of a specific exchange's actual holiday calendar -- Thanksgiving, Christmas, Good Friday, or venue-specific closures -- so a completeness check built only on bdate_range is really checking "is every weekday present," not "is every real trading day present and nothing else." That gap is dangerous specifically because it fails silently on the exact days a sloppy pipeline is most likely to inject a stale forward-filled row: well-known holidays that are still ordinary weekdays on the calendar. The fix is a real exchange trading calendar (pandas_market_calendars or exchange_calendars), which encodes each venue's actual holiday list and half-days, since different markets -- NYSE, LSE, HKEX -- don't share the same closures.`,
    answer: `bdate_range only encodes "Monday through Friday" -- it has no concept of market holidays, so a December 25th row (a weekday) passes its completeness check even though the market was closed and the row is a stale forward-filled copy, not a real trade. A correct check needs an actual exchange trading calendar, which encodes each venue's specific holiday list and half-days, not just the weekend pattern.`,
    python: `import pandas as pd

# bdate_range: Mon-Fri only, blind to actual market holidays
weekdays_2026 = pd.bdate_range(start="2026-01-01", end="2026-12-31")
print(pd.Timestamp("2026-12-25") in weekdays_2026)  # True -- Dec 25 2026 is a Friday

panel_dates = pd.to_datetime(["2026-12-24", "2026-12-25", "2026-12-28"])
missing = weekdays_2026.difference(panel_dates)
# this check reports "no gap", even though Dec 25 should never have a
# real trading row at all -- it's a holiday the calendar can't see

# correct approach: use a real exchange calendar instead
# import pandas_market_calendars as mcal
# nyse = mcal.get_calendar("NYSE")
# real_trading_days = nyse.valid_days(start_date="2026-01-01", end_date="2026-12-31")
# print(pd.Timestamp("2026-12-25", tz="UTC") in real_trading_days)  # False`,
    trap: `Assuming any weekday-only calendar is "close enough" for a complete-dates check. It silently passes exactly on the days a bad pipeline is most likely to inject a stale forward-filled row, since those are the well-known holidays, not random missing days.`,
    followUp: `NYSE and LSE don't share the same holiday calendar -- Independence Day closes NYSE but not LSE, and some UK bank holidays close LSE but not NYSE. How does that affect aligning a global multi-exchange panel onto one shared date index?`,
  },
  {
    id: "qr-calendars-20261120-trade-date-vs-settlement-date-snapshot",
    module: "calendars",
    title: "A same-day mismatch between your trade-date blotter and the custodian's settlement-date holdings file isn't a data bug",
    difficulty: "warmup",
    question: `You buy 10,000 shares of a name on Monday. Your internal blotter shows the position immediately. The custodian's end-of-day holdings file, pulled Monday night, doesn't show it. By Tuesday night it appears. Is the custodian's feed broken, a day late, or something else?`,
    thinking: `Two completely different calendars are being compared here, and neither is wrong. A trade date is when you agreed to the trade -- your blotter reflects that instantly. A settlement date is when ownership actually, legally changes hands and cash and shares move, which for most equities is T+1 (one business day after the trade), not T+0. A custodian's holdings file is a settlement-date snapshot by design, because it reports what it actually holds in the account right now, not what's been promised. So on Monday night the custodian correctly shows nothing, because settlement hasn't happened yet; by Tuesday night it correctly shows the position, because T+1 has now occurred. The "mismatch" is actually two consistent systems answering two different questions -- what have I committed to, versus what do I legally own right now -- and conflating them is the bug, not either feed itself.`,
    answer: `Neither feed is broken -- they're reporting different things. Your blotter is trade-date (what you've committed to, visible instantly); the custodian's holdings file is settlement-date (what's actually, legally in the account, which for a T+1 equity trade lags the trade date by one business day). The position correctly appears missing Monday night and correctly appears Tuesday night. Reconciliation needs to compare trade-date blotter to trade-date custodian data (or settlement-date to settlement-date), never one of each, or every single trade will look like a one-day discrepancy.`,
    python: `import pandas as pd

trade_date = pd.Timestamp("2026-11-16")   # a Monday
settle_lag = pd.offsets.BDay(1)           # T+1 for this equity market

settlement_date = trade_date + settle_lag
print(settlement_date.date())             # 2026-11-17 -- Tuesday

# the custodian's snapshot answers "what do you hold as of settlement,
# AS OF this snapshot date" -- so a snapshot taken ON the trade date
# correctly shows nothing yet for a trade that hasn't settled
snapshot_dates = pd.bdate_range("2026-11-16", "2026-11-18")
holds_position = snapshot_dates >= settlement_date
print(pd.Series(holds_position, index=snapshot_dates))
# 2026-11-16  False   <- trade date, not yet settled
# 2026-11-17  True    <- settlement date, now shows up
# 2026-11-18  True`,
    trap: `Treating any trade-date-vs-settlement-date gap as a reconciliation failure to escalate. A real break looks different: the position still missing well past T+1, or present before the trade even executed. The ordinary T+1 lag itself is expected behavior, not a symptom.`,
    followUp: `A corporate action (like a cash dividend) also has its own record date and payable date, distinct from both trade date and settlement date. Does holding a position only on the settlement date side of an ex-dividend date still entitle you to that dividend?`,
  },
  {
    id: "qr-calendars-20261121-dateoffset-vs-timedelta-dst",
    module: "calendars",
    title: "pd.Timedelta(days=1) vs pd.DateOffset(days=1) across a DST transition give different wall-clock results",
    difficulty: "core",
    question: `You have a tz-aware intraday timestamp at 2024-03-09 16:00 America/New_York -- the day before a spring-forward DST change -- and you need "the same wall-clock time, one day later" for a feature like yesterday's-same-time price. Adding pd.Timedelta(days=1) and pd.DateOffset(days=1) give different results. Which is which, and which one do you actually want here?`,
    thinking: `Timedelta is anchored to absolute elapsed time: Timedelta(days=1) always means exactly 24 real hours, full stop. Spring-forward skips an hour from the clock, so 24 real hours after 16:00 on the day before the change lands you on 17:00, not 16:00, in local wall-clock terms. DateOffset is calendar-aware: DateOffset(days=1) means "the same wall-clock reading, one calendar day later," so it keeps 16:00 and is only 23 real hours later that particular day -- it absorbs the skipped hour instead of inheriting it. For a feature defined in terms of a repeating wall-clock time (yesterday's close, yesterday's same-time snapshot), you almost always want the calendar-aware behavior, not raw elapsed time, or the feature silently shifts by an hour twice a year.`,
    answer: `Timedelta(days=1) adds exactly 24 real hours, so across a spring-forward it lands on 17:00 local instead of 16:00. DateOffset(days=1) is calendar-aware and preserves the wall-clock reading of 16:00 by absorbing the skipped hour, making it only 23 real hours later. For a "same time yesterday" style feature, use DateOffset (or add a day to the date and re-attach the time), not Timedelta, or the feature quietly shifts by an hour on the two DST-transition days each year.`,
    python: `import pandas as pd

ts = pd.Timestamp("2024-03-09 16:00", tz="America/New_York")  # day before spring-forward

# Timedelta: exactly 24 real hours later -- inherits the skipped hour, wall clock shifts
plus_timedelta = ts + pd.Timedelta(days=1)
print(plus_timedelta)   # 2024-03-10 17:00 -- NOT 16:00

# DateOffset: moves one calendar day, keeps the wall-clock reading at 16:00
plus_offset = ts + pd.DateOffset(days=1)
print(plus_offset)      # 2024-03-10 16:00 -- only 23 real hours later that day

print((plus_timedelta - ts).total_seconds() / 3600)  # 24.0
print((plus_offset - ts).total_seconds() / 3600)     # 23.0 -- the skipped hour absorbed`,
    trap: `Using Timedelta for "add a day" out of habit because it feels like the more literal operation -- harmless on tz-naive daily data, silently wrong twice a year on tz-aware intraday data.`,
    followUp: `What about fall-back, where a wall-clock hour repeats? Does DateOffset(days=1) landing on that ambiguous hour raise, and how would you tell pandas which of the two occurrences of that hour you mean?`,
  },
  {
    id: "qr-calendars-20261122-monthend-vs-monthbegin-anchor",
    module: "calendars",
    title: "MonthEnd() as a rolling offset: anchoring a rebalance date to the wrong end of the month",
    difficulty: "core",
    question: `You want to generate a series of month-end rebalance dates starting from an arbitrary date, say the 15th of the month. You add a pandas MonthEnd offset to that date expecting to land on the end of that same month. What actually happens, and what's the fix if you specifically want "the end of THIS month," not "the next month-end boundary"?`,
    thinking: `Date offsets in pandas like MonthEnd() are "rolling" offsets: adding one to a date that isn't already on a month boundary moves you to the NEXT such boundary, not to the boundary nearest the date you started from in either direction. So Timestamp("2026-03-15") + MonthEnd() lands on March 31 -- that one happens to feel intuitive -- but the subtlety bites when the starting date is already a month-end: adding MonthEnd() to March 31 jumps you to April 30, not March 31 again, because the offset always moves forward by at least one period unless you pass n=0. The fix for "snap to the end of the month containing this date, including if it's already there" is MonthEnd(0), not a bare MonthEnd(). This exact footgun shows up anytime a rebalance-date generator is run on a date that might already be a boundary.`,
    answer: `A bare MonthEnd() is a rolling offset: it always advances to the NEXT month-end, even skipping past one you're already standing on. From March 15 that lands on March 31, which looks right, but from March 31 itself it jumps to April 30. To snap onto the current month's end without skipping forward when already there, pass n=0: MonthEnd(0).`,
    python: `import pandas as pd

mid_month = pd.Timestamp("2026-03-15")
already_end = pd.Timestamp("2026-03-31")

# bare MonthEnd(): always rolls FORWARD to the next boundary
print(mid_month + pd.offsets.MonthEnd())      # 2026-03-31 -- looks fine here
print(already_end + pd.offsets.MonthEnd())    # 2026-04-30 -- skipped past March entirely

# MonthEnd(0): snap onto the current month's end, don't advance past a date
# that's already sitting on the boundary
print(mid_month + pd.offsets.MonthEnd(0))     # 2026-03-31
print(already_end + pd.offsets.MonthEnd(0))   # 2026-03-31 -- stays put, as intended`,
    trap: `Building a rebalance-date generator that works correctly in every manual test (because test dates happen to be mid-month) and then silently skips a rebalance whenever the loop's running date lands exactly on a month-end.`,
    followUp: `Does the same n=0 subtlety apply to BQuarterEnd and BYearEnd, and how would you write one generic helper that snaps any date onto the boundary of its own period without this off-by-one-period risk?`,
  },
  {
    id: "qr-calendars-20261123-busday-count-custom-holidays",
    module: "calendars",
    title: "numpy.busday_count for counting trading days between two dates, and why a plain weekday count still overstates it",
    difficulty: "warmup",
    question: `You need the number of trading days between a trade date and its settlement date (T+2 in trading days, not calendar days) for thousands of trade pairs at once. Counting weekdays with a plain modulo/day-of-week check gets most of it right but is quietly off for pairs that span a market holiday. What's the vectorized fix?`,
    thinking: `"Business day" and "trading day" aren't the same thing -- a plain weekday count (Monday through Friday) ignores exchange holidays like Thanksgiving or Christmas entirely, so any date range that spans one of those will overcount by exactly the number of holidays it spans. You need a holiday-aware calendar, not just a weekend-aware one. numpy.busday_count(start, end, holidays=...) takes an explicit list of holiday dates and vectorizes over arrays of start/end dates in one call -- no per-row Python loop needed. The one subtlety: busday_count's end date is exclusive by numpy's convention, so double check off-by-one against whatever settlement-date convention your desk actually uses before trusting the output.`,
    answer: `A plain weekday count only skips weekends -- it has no concept of exchange holidays, so any date pair spanning one overcounts. numpy.busday_count(start_dates, end_dates, holidays=holiday_array) vectorizes a holiday-aware business-day count across entire arrays in one call. Watch that its end date is exclusive, so confirm that matches your settlement convention before trusting the numbers.`,
    python: `import numpy as np

holidays = np.array(["2026-01-01", "2026-07-04", "2026-12-25"], dtype="datetime64[D]")

trade_dates = np.array(["2026-07-02", "2026-12-23"], dtype="datetime64[D]")
settle_dates = np.array(["2026-07-07", "2026-12-29"], dtype="datetime64[D]")

# vectorized, holiday-aware; end date is exclusive by numpy's convention
trading_days = np.busday_count(trade_dates, settle_dates, holidays=holidays)
print(trading_days)  # accounts for the Jul 4 and Dec 25 holidays, not just weekends`,
    trap: `Computing "trading days between" with (end - start).days minus a weekend adjustment, which silently ignores every exchange holiday and is wrong specifically on the date ranges that matter for settlement-fail monitoring.`,
    followUp: `How would you build the holidays array itself so it stays correct next year without a manual update -- what's the tradeoff between a hardcoded list and pulling from an exchange calendar library?`,
  },
  {
    id: "qr-calendars-20261124-tz-localize-vs-tz-convert",
    module: "calendars",
    title: "tz_localize attaches a timezone to naive timestamps without changing the clock time; tz_convert shifts the clock time to a different zone",
    difficulty: "warmup",
    question: `You load a CSV of exchange timestamps that are already in US/Eastern time but have no timezone info attached -- they're "naive," meaning pandas has no idea what zone they're in. You want them timezone-aware, and you also need a UTC column to join against a UTC-timestamped feed. Two pandas methods sound similar, tz_localize and tz_convert -- which do you use for which step, and what happens if you mix them up?`,
    thinking: `tz_localize and tz_convert solve two different problems, and swapping them gives wrong wall-clock times with no error raised. tz_localize takes naive timestamps (no timezone attached) and attaches a timezone label WITHOUT changing the underlying clock time -- 9:30 stays 9:30, it's just now labeled as 9:30 Eastern. tz_convert takes already-timezone-aware timestamps and recomputes the clock time for a different zone -- 9:30 Eastern becomes 14:30 UTC, the clock actually moves. Calling tz_convert on naive data raises an error since there's no source zone to convert from, so the real failure mode isn't a crash -- it's localizing to the WRONG zone, like assuming the file is already UTC when it's actually local time, which produces an aware-looking, plausible timestamp that's quietly off by hours.`,
    answer: `tz_localize attaches a timezone label to naive timestamps without moving the clock -- use it first, with US/Eastern, since that's what the naive timestamps actually represent. tz_convert then shifts an already-aware timestamp's clock to a different zone -- use it second, with UTC, to produce the join column. Localizing straight to UTC instead of US/Eastern first produces an aware-looking timestamp that is quietly off by the UTC offset.`,
    python: `import pandas as pd

raw = pd.Series(pd.to_datetime(["2026-01-02 09:30:00", "2026-01-02 16:00:00"]))

# step 1: tz_localize -- labels the naive timestamps as US/Eastern, clock unchanged
eastern = raw.dt.tz_localize("US/Eastern")
print(eastern.iloc[0])  # 2026-01-02 09:30:00-05:00 -- still 9:30

# step 2: tz_convert -- shifts the clock to UTC now that the source zone is known
utc = eastern.dt.tz_convert("UTC")
print(utc.iloc[0])  # 2026-01-02 14:30:00+00:00 -- clock moved by the UTC offset

# the common bug: localizing straight to UTC instead of US/Eastern first
wrong = raw.dt.tz_localize("UTC")
print(wrong.iloc[0])  # 2026-01-02 09:30:00+00:00 -- looks valid, is 5 hours off`,
    trap: `Localizing naive Eastern timestamps directly to "UTC" because the join target is in UTC -- it runs without error and produces a plausible aware timestamp that is actually off by the UTC offset, since tz_localize never touches the clock value at all.`,
    followUp: `Daylight saving time changes the US/Eastern-to-UTC offset by an hour twice a year -- does that make tz_localize's behavior here inconsistent across the year, or is it still safe?`,
  },
  {
    id: "qr-calendars-20261125-tz-aware-subtraction-across-zones",
    module: "calendars",
    title: "Subtracting two tz-aware timestamps from different timezones works correctly without manual conversion, because both are stored as the same absolute instant",
    difficulty: "warmup",
    question: `You have one timestamp logged in US/Eastern and another logged in Europe/London, both tz-aware, meaning each already has a timezone attached. A teammate wants to convert both to UTC first before subtracting them, worried that subtracting across timezones will give a wrong answer. Do they need to do that conversion first?`,
    thinking: `A tz-aware timestamp isn't just a clock reading plus a label -- pandas stores it internally as an absolute instant, equivalent to a single UTC moment, with the displayed zone kept only for how it's printed. Subtracting two tz-aware timestamps, even ones logged in different zones, already operates on their underlying absolute instants, so the elapsed time comes out correct with no conversion step needed. The real danger sits on the other side of this: mixing a tz-aware timestamp with a tz-naive one, where "naive" means no zone is attached at all. pandas refuses that outright, because a naive timestamp has no absolute instant to compare against -- there's no safe default zone to assume on your behalf.`,
    answer: `No conversion is needed. A tz-aware timestamp is stored as an absolute instant with the zone kept only for display, so subtracting two tz-aware timestamps, even from different zones, already operates on the correct underlying instants and gives the right elapsed time. The real risk is the opposite case: mixing a tz-aware timestamp with a tz-naive one, which pandas refuses outright, since a naive timestamp has no absolute instant to compare against.`,
    python: `import pandas as pd

eastern = pd.Timestamp("2026-06-15 09:00:00", tz="US/Eastern")
london = pd.Timestamp("2026-06-15 14:05:00", tz="Europe/London")

# both are tz-aware -- pandas stores the absolute instant, zone is just a label
# no manual UTC conversion needed before subtracting
elapsed = london - eastern
print(elapsed)  # 5 minutes -- 9:00 Eastern (13:00 UTC) to 14:05 London (13:05 UTC)

# the actual danger: mixing an aware timestamp with a naive one
naive = pd.Timestamp("2026-06-15 09:00:00")  # no tz attached at all
try:
    london - naive
except TypeError as e:
    print("caught:", e)  # pandas refuses -- there's no absolute instant to compare`,
    trap: `Pre-converting both timestamps to UTC before subtracting "just to be safe" -- harmless here since it's a no-op, but it signals a misunderstanding of what tz-aware already guarantees, and that same instinct leads people to wrongly believe naive timestamps can be safely compared across implied zones too.`,
    followUp: `If one of those two timestamps had instead been read from a CSV as a naive string and you assumed it was UTC when localizing it, where would the resulting bug actually show up -- in the subtraction itself, or earlier?`,
  },
  {
    id: "qr-calendars-20261126-fx-overnight-wednesday-triple-roll",
    module: "calendars",
    title: "FX overnight funding rolls charge triple interest on one weekday to cover the weekend -- a flat per-day financing model misses it entirely",
    difficulty: "hard",
    question: `You're computing the daily financing cost (carry) on an FX position from the overnight rate differential between two currencies, charging a flat one day's worth of interest for every calendar day held. A trader flags that your model understates financing cost on most days and is wildly off on one specific day of the week. What convention are you missing?`,
    thinking: `Spot FX settles T+2, so the daily overnight rollover is really rolling a T+2 value date forward by one business day at a time, not literally charging "one day's interest" in the way a bank account would. Whichever rollover's new value date would otherwise land on a weekend gets rolled through it instead, which means that single swap ends up pricing two extra days of interest all at once. Market convention bakes this into one specific weekday's rollover -- commonly Wednesday for most currency pairs -- so that day's carry runs at roughly 3x a normal day's rate while the other four weekdays run at the usual 1x. A flat per-day financing assumption spreads cost evenly across the week instead, which means it's not just "a bit off" everywhere -- it's modestly wrong on four days and badly wrong on the one day that's actually supposed to carry triple interest.`,
    answer: `FX spot settles T+2, so the overnight swap is really rolling a T+2 value date forward one business day at a time. Whichever rollover's value date would land on a weekend gets rolled through it instead, picking up two extra days of interest in a single swap -- by convention this lands on Wednesday for most pairs, so that day's carry runs at roughly 3x the normal daily rate while other weekdays run at 1x. A flat per-day financing assumption spreads the cost evenly instead, understating it on normal days and badly understating it specifically on the triple-interest day.`,
    python: `import pandas as pd

o_n_rate_diff = 0.015  # 1.5% annualized rate differential, long high-yield / short low-yield
notional = 1_000_000.0

dates = pd.date_range("2024-03-04", "2024-03-08", freq="D")  # Mon through Fri
dates = dates[dates.weekday < 5]

# by FX convention, the rollover that bridges the weekend (typically Wednesday)
# carries 3 days of interest in one swap, not 1 -- other weekdays carry 1 day
day_count = pd.Series(1, index=dates)
day_count.loc[dates.weekday == 2] = 3  # weekday 2 is Wednesday (Monday is 0)

daily_carry = notional * o_n_rate_diff / 360 * day_count
print(daily_carry)
# Wednesday's carry is 3x every other day's -- not because anything about
# the position changed, but because that one rollover prices the weekend too`,
    trap: `Annualizing or averaging the financing rate across the week smooths over the 3x Wednesday charge instead of modeling it explicitly -- the error looks like noise until someone checks a single week's accrual by hand and finds it doesn't foot.`,
    followUp: `How would you adjust a backtest that currently charges flat daily bps financing cost on FX positions to account for this, without hardcoding "Wednesday" as a special case that breaks around holidays?`,
  },
  {
    id: "qr-calendars-20261127-sifma-bond-vs-equity-calendar",
    module: "calendars",
    title: "The bond market's SIFMA calendar and the NYSE equity calendar are not the same calendar",
    difficulty: "warmup",
    question: `Your desk trades both equities and investment-grade corporate bonds. You reuse the same "market holidays" list -- built from NYSE closures -- to decide which days to skip for both. On Columbus Day and Veterans Day your bond P&L shows real trades and price changes; on Good Friday your equity feed is empty but your bond data has a full session. What's going on, and how should you fix the calendar logic?`,
    thinking: `Treat "market holiday" as asking an incomplete question -- holiday according to which market. US equities follow the NYSE calendar; US fixed income follows SIFMA's recommended holiday schedule, and the two lists genuinely differ: SIFMA observes Columbus Day and Veterans Day as full bond-market holidays while the exchanges trade stocks as normal those days, and NYSE observes Good Friday as a full equity holiday with no corresponding SIFMA bond closure. SIFMA also publishes its own early-close days, which don't line up with the exchanges' early closes either. A single "US holidays" list built from only one of these silently mislabels sessions for whichever asset class it wasn't built from -- marking a real bond trading day as a holiday and dropping legitimate data, or marking a real equity holiday as open and expecting prices that will never arrive. The fix is structural, the same as any multi-venue problem: keep one holiday calendar per asset class convention, and make every pipeline step name which calendar it means instead of assuming a single implicit "the market calendar."`,
    answer: `NYSE's equity holiday calendar and SIFMA's bond-market holiday calendar are different, overlapping-but-not-identical lists -- SIFMA closes for Columbus Day and Veterans Day when equities trade normally, and NYSE closes for Good Friday when bonds trade normally. Using one list for both asset classes silently mislabels sessions in both directions: a real bond-market holiday appears as open, and a real bond trading day gets dropped as if it were a holiday. Fix by keeping a separate, named holiday calendar per asset class and having every pipeline step be explicit about which one it's using, rather than one shared "market holidays" constant.`,
    python: `import pandas as pd

# Columbus Day and Veterans Day: SIFMA bond holiday, NYSE trades normally.
# Good Friday: NYSE equity holiday, SIFMA has no corresponding bond closure.
nyse_holidays_2024 = pd.to_datetime([
    "2024-01-01", "2024-03-29", "2024-05-27", "2024-07-04",
])
sifma_bond_holidays_2024 = pd.to_datetime([
    "2024-01-01", "2024-05-27", "2024-07-04",
    "2024-10-14",  # Columbus Day -- bond holiday, equities trade
    "2024-11-11",  # Veterans Day -- bond holiday, equities trade
])

# the bug: using ONE list to answer "is the market closed" for both asset classes
check_dates = pd.to_datetime(["2024-03-29", "2024-10-14"])
for d in check_dates:
    equity_closed = d in nyse_holidays_2024
    bond_closed = d in sifma_bond_holidays_2024
    print(d.date(), "equity_closed =", equity_closed, "bond_closed =", bond_closed)
# 2024-03-29 (Good Friday):   equity_closed True,  bond_closed False
# 2024-10-14 (Columbus Day):  equity_closed False, bond_closed True`,
    trap: `Assuming a single internal is_holiday(date) helper is safe to reuse across every asset class because "it's the same country's calendar" -- the calendar is a convention per market, not per country, and corporate actions, settlement, and trading-halt logic all need to ask the right one.`,
    followUp: `Your fixed-income desk also trades municipal bonds, which sometimes follow yet another regional variant. How would you design the calendar lookup so adding a third asset class doesn't mean touching every call site that currently hardcodes "NYSE" or "SIFMA"?`,
  },
  {
    id: "qr-calendars-20261128-month-to-date-grouper-reset",
    module: "calendars",
    title: "pd.Grouper(freq=...) for a month-to-date cumulative P&L that resets automatically",
    difficulty: "core",
    question: `You need a "month-to-date P&L" column that accumulates each day's P&L within the current calendar month and resets to zero at the start of every new month, computed on a long daily P&L Series indexed by date. Walk through building it without a manual loop, and name the one grouping key that makes the reset automatic.`,
    thinking: `A cumulative sum resets exactly where you give groupby a new group label, so the trick is building a key that changes value once per calendar month -- pd.Grouper(freq="ME") (month-end) does that for you directly off a DatetimeIndex, without you manually extracting year and month into a tuple. groupby(pd.Grouper(freq="ME"))["pnl"].cumsum() computes a running sum that automatically restarts at zero on the first row of each new month, because each month is its own group and cumsum operates within-group. The trap living right next to this is the freq alias itself: pandas deprecated the bare "M" alias in favor of "ME" (month-end) to disambiguate from "MS" (month-start) -- using the old "M" still works for now but raises a deprecation warning, and reaching for "MS" by mistake doesn't actually break the grouping here, since Grouper only cares about which calendar month a date falls into, not the anchor label itself -- it would only matter if you relied on the resulting group label's own date.`,
    answer: `Group by pd.Grouper(freq="ME") on the DatetimeIndex, then call cumsum() within that grouped object -- each calendar month becomes its own group, so the running sum automatically resets to the first row's value at the start of every new month with no manual loop or explicit year/month key. Use "ME" (month-end), not the deprecated bare "M" alias, to avoid a deprecation warning; the choice between "ME" and "MS" only matters if you're using the group label itself, not just the grouping behavior.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-28", "2024-03-05", freq="D")
pnl = pd.Series(range(1, len(dates) + 1), index=dates, name="pnl", dtype=float)

# groupby on a monthly Grouper makes each calendar month its own group --
# cumsum() then restarts at the first row of every new month automatically
mtd_pnl = pnl.groupby(pd.Grouper(freq="ME")).cumsum()

print(mtd_pnl.loc["2024-01-30":"2024-02-02"])
# Jan 30, 31 keep accumulating January's running total; Feb 1 drops back
# down to just that day's own pnl -- the reset happened with no manual key`,
    trap: `Building the reset key by hand with df.index.to_period("M") or a (year, month) tuple works too, but it's easy to get subtly wrong across a year boundary (December to January) if you only group on month number and forget to also group on year -- pd.Grouper(freq="ME") never has that bug because it operates on the actual timestamp, not an extracted component.`,
    followUp: `How would you adapt this to a "quarter-to-date" reset instead -- is it just a different freq string, or does fiscal-year-end matter here too? (Just a different freq string for a calendar-quarter reset, e.g. freq="QE" -- but if the business tracks a non-calendar fiscal year, you'd need an anchored quarterly offset tied to the fiscal year-end month, the same anchored-offset idea used elsewhere in this module for non-calendar fiscal years.)`,
  },
  {
    id: "qr-calendars-20261129-half-day-early-close-sessions",
    module: "calendars",
    title: "Early-close half-trading-days (day before Thanksgiving, July 3rd) break a naive full-session business-day calendar",
    difficulty: "hard",
    question: `Your intraday VWAP feature assumes a standard 9:30am-4:00pm session and normalizes volume by "minutes elapsed in the session so far." On the day after Thanksgiving, the feature looks badly miscalibrated in the afternoon. What's going on, and how do you fix it?`,
    thinking: `US equity markets close early (typically 1:00pm) on a handful of days a year -- the day after Thanksgiving, and often July 3rd and Christmas Eve when they fall on a weekday. A calendar library like pandas_market_calendars or exchange_calendars knows about these explicitly; a hand-rolled calendar that only tracks full holidays (market fully closed) will treat these as ordinary full-length sessions, so "minutes elapsed" keeps counting past the actual 1:00pm close as if 2:30pm were still mid-afternoon on a normal day, when in fact trading has already ended and volume for the rest of the window is simply zero or absent. The fix is to pull session open/close times from a calendar that models early closes as first-class events, not just binary open/closed days, and compute elapsed-fraction-of-session relative to that day's actual scheduled close, not a hardcoded 4:00pm. This matters most for anything normalized by time-within-session -- VWAP windows, intraday z-scores, participation-rate targets -- since all of them implicitly assume a full session length unless told otherwise.`,
    answer: `Markets close early (often 1:00pm) on a handful of known days, like the day after Thanksgiving. A calendar that only tracks full holidays treats these as full 6.5-hour sessions, so time-elapsed-based normalization keeps running past the actual close. Fix it by sourcing session open/close times from a calendar library that models early closes explicitly (pandas_market_calendars / exchange_calendars), and computing elapsed fraction relative to that day's real scheduled close, not a hardcoded end time.`,
    python: `import pandas as pd

# naive model: every session is 9:30-16:00, full 390 minutes
naive_session_minutes = 390

# the day after Thanksgiving actually closes at 13:00 -- only 210 minutes
actual_close_minutes = {
    "2024-11-29": 210,   # early close, 9:30-13:00
}

session_date = "2024-11-29"
elapsed_minutes = 240   # a timestamp at 13:30 that day

naive_fraction = elapsed_minutes / naive_session_minutes
# this treats 13:30 as still mid-session -- but the exchange has been closed since 13:00

true_session_len = actual_close_minutes.get(session_date, naive_session_minutes)
# cap elapsed time at the true session length; nothing trades after the real close
true_fraction = min(elapsed_minutes, true_session_len) / true_session_len

print("naive fraction-of-session:", round(naive_fraction, 3))   # understates how "late" it is
print("true fraction-of-session: ", round(true_fraction, 3))    # correctly reads as 100% done`,
    trap: `Hardcoding the known early-close dates (Thanksgiving Friday, etc.) as a one-off patch for the current year instead of sourcing them from a maintained exchange calendar -- the list isn't fixed (it depends on which weekday July 3rd and Christmas Eve fall on each year), so a hardcoded list quietly goes stale every January.`,
    followUp: `Would this same bug affect a feature normalized by trading volume instead of elapsed time, like "percent of average daily volume traded so far"? (Yes, in the opposite direction -- a half-day's average daily volume is itself lower than a full day's, so comparing an early-close day's partial volume against a full-day ADV baseline would understate participation; the fix is the same idea, use the early-close day's own expected volume profile, not a generic full-session one.)`,
  },
  {
    id: "qr-calendars-20261130-abstractholidaycalendar-observance-rules",
    module: "calendars",
    title: "Building a reusable exchange holiday calendar with AbstractHolidayCalendar, instead of a hardcoded date list",
    difficulty: "core",
    question: `You've been maintaining a Python list of NYSE holiday dates by hand, copy-pasted a few years at a time. Your interviewer asks: how would you build this so it doesn't need a human to keep extending it every December?`,
    thinking: `A hardcoded list of specific dates is really encoding a set of RULES (Thanksgiving is the fourth Thursday of November, Memorial Day is the last Monday of May, New Year's Day observed the next business day if it falls on a Sunday) as one-off literal values, which throws away the rule and forces someone to re-derive and re-type it every single year. pandas.tseries.holiday gives you the primitive to encode the rule once: a Holiday object takes a month/day or a day-of-week offset (like a Thursday-of-the-fourth-week rule via DateOffset(weekday=TH(4))) plus an optional observance function (like nearest_workday, which handles the "falls on a weekend, observe the nearest weekday" logic), and an AbstractHolidayCalendar subclass bundles a list of these Holiday rules into one reusable, self-renewing calendar object. The payoff is that this calendar correctly generates 2027's, 2030's, and 2050's holidays without anyone touching the code -- the rule, not a memorized date, is what's correct forever.`,
    answer: `Encode the RULES, not the dates, using pandas.tseries.holiday: subclass AbstractHolidayCalendar and give it a list of Holiday objects, each defined by a month/day or a weekday-offset rule (e.g. the fourth Thursday of November for Thanksgiving) plus an observance function like nearest_workday for weekend-adjusted holidays (New Year's Day). Once built, calling holidays() for any future year -- 2030, 2050 -- generates correct dates automatically, with zero yearly maintenance, because the calendar recomputes from the rule instead of a memorized list.`,
    python: `from pandas.tseries.holiday import (
    AbstractHolidayCalendar, Holiday, nearest_workday, USMemorialDay, USLaborDay, USThanksgivingDay,
)
from pandas.tseries.offsets import DateOffset
from dateutil.relativedelta import MO, TH


class SimplifiedNYSECalendar(AbstractHolidayCalendar):
    rules = [
        Holiday("New Year's Day", month=1, day=1, observance=nearest_workday),
        USMemorialDay,     # pandas ships this one: last Monday in May
        Holiday("Juneteenth", month=6, day=19, observance=nearest_workday),
        USLaborDay,         # first Monday in September
        USThanksgivingDay,  # fourth Thursday in November
        Holiday("Christmas Day", month=12, day=25, observance=nearest_workday),
    ]

cal = SimplifiedNYSECalendar()
holidays_2030 = cal.holidays(start="2030-01-01", end="2030-12-31")
print(holidays_2030)
# correctly resolves Thanksgiving, Memorial Day, etc. for 2030 -- a year
# nobody has typed a literal date for -- because the RULE is what's stored`,
    trap: `Assuming a hand-built AbstractHolidayCalendar is a substitute for a real exchange calendar library (like pandas_market_calendars) in production -- it's great for encoding a small set of well-known federal-style holidays, but a real exchange has one-off closures (a day of mourning, a weather closure, a special early close) that no rule-based calendar predicts; a maintained, actively-updated calendar source is still the right call for anything trading-critical.`,
    followUp: `How would you encode a holiday that's observed differently depending on which day of the week it falls on -- say, observed on Monday if it falls on Saturday, but on Friday if it falls on Sunday? (Write a custom observance function instead of using a built-in one like nearest_workday -- an observance function just takes a date and returns the adjusted date, so any asymmetric weekend-shift rule can be expressed as a plain Python function with an if/else on the date's weekday.)`,
  },
  {
    id: "qr-calendars-20261201-date-range-unit-mismatch",
    module: "calendars",
    title: "date_range's unit parameter: a second-resolution calendar silently fails to join a nanosecond-timestamped feed",
    difficulty: "warmup",
    question: `You build a reference calendar with pd.date_range at second resolution to save memory, then try to merge_asof it against a feed whose timestamps are nanosecond Timestamps. The join comes back with far fewer matches than you expect, even though the dates "look the same" when you print them. What's going on?`,
    thinking: `A Timestamp's resolution (its "unit" -- seconds, milliseconds, microseconds, or nanoseconds) is part of how it's actually stored, not just a display setting -- pandas represents datetime64 values as an integer count of units since an epoch, so a value stored at second resolution and a value stored at nanosecond resolution are, under the hood, integers counted in different-sized steps. Two timestamps that print identically (same year-month-day-hour-minute-second) are NOT guaranteed to compare as exactly equal across a merge if the comparison machinery has to reconcile two different internal units, and depending on how the values were constructed, a second-resolution timestamp might not be bit-for-bit the same instant as what you'd expect from truncating the nanosecond one. The practical fix: don't rely on two differently-generated datetime columns matching exactly -- either cast both sides to the same explicit unit before joining (.astype("datetime64[ns]") or the unit= argument to date_range), or use merge_asof's tolerance parameter so you're doing a nearest-match join instead of requiring exact equality.`,
    answer: `pandas stores datetime64 values as integers in a specific time unit (s, ms, us, or ns), and that unit is part of the dtype, not just cosmetic. Two columns built at different resolutions can look identical when printed but fail to compare equal in a merge if the underlying representations don't reconcile exactly. The fix is to explicitly cast both sides to the same unit before joining -- pd.date_range(..., unit="ns") or df["ts"].astype("datetime64[ns]") -- rather than trusting that two datetime columns from different sources already share one.`,
    python: `import pandas as pd

# calendar built at second resolution to save memory
calendar = pd.date_range("2024-01-01", periods=3, freq="D", unit="s")
print(calendar.dtype)  # datetime64[s]

# feed timestamps arrive at nanosecond resolution (the pandas default)
feed_ts = pd.to_datetime(["2024-01-01", "2024-01-02", "2024-01-03"])
print(feed_ts.dtype)  # datetime64[ns]

# cast explicitly to a common unit before relying on exact-match joins
calendar_ns = calendar.astype("datetime64[ns]")
print((calendar_ns == feed_ts).all())  # True once both sides share one resolution

# safer default for any join-by-timestamp: standardize units immediately on load
def to_common_unit(ts) -> pd.DatetimeIndex:
    return pd.DatetimeIndex(ts).astype("datetime64[ns]")`,
    trap: `Trusting that two datetime64 columns "must" be comparable just because pandas lets you print, plot, and even subtract them without raising -- subtraction and display work across units, but exact equality comparisons used inside a merge key can behave unexpectedly if the two sides weren't built at the same resolution; always cast explicitly rather than assuming.`,
  },
  {
    id: "qr-calendars-20261202-custombusinessday-oneoff-closure",
    module: "calendars",
    title: "CustomBusinessDay's holidays= parameter for a one-off exchange closure no library will ever encode",
    difficulty: "core",
    question: `Your US equities trading calendar is built from CustomBusinessDay with a standard USFederalHolidayCalendar. The exchange was closed for one extra day a few years back for an unscheduled reason (a weather emergency) that isn't in any holiday calendar library. Your calendar still marks that date as a valid trading day. How do you fix it without hand-rolling a whole new calendar class?`,
    thinking: `CustomBusinessDay already accepts a holidays= parameter alongside (or instead of) a calendar= object -- you don't need to subclass AbstractHolidayCalendar just to bolt on a handful of one-off dates that no library will ever encode, since they're genuinely irregular, not rule-based. The right mental model: calendar= handles the RULE-based holidays (fixed dates, nth-weekday rules) that recur every year, while holidays= is the escape hatch for exceptions history actually produced -- unscheduled closures, emergency shutdowns, anything that was a one-time event rather than a recurring policy. Passing both together gives you the union of the rule-based calendar's output and your manually maintained list of exceptions, which is exactly the right division of labor: don't try to encode a one-off historical event as a "rule," and don't abandon the rule-based calendar just because it's missing a handful of dates it was never designed to know about.`,
    answer: `Pass the one-off date directly into CustomBusinessDay's holidays= parameter alongside your existing calendar=; the two combine via union, so you keep all the rule-based holidays from the calendar object and add the exception without writing a new Holiday rule for an event that will never recur on a predictable schedule.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay
from pandas.tseries.holiday import USFederalHolidayCalendar

# rule-based calendar: covers recurring federal holidays every year
standard_bday = CustomBusinessDay(calendar=USFederalHolidayCalendar())

# the unscheduled one-off closure isn't a "rule" -- it's a single
# historical exception, so it goes in holidays=, not a new Holiday object
market_bday = CustomBusinessDay(
    calendar=USFederalHolidayCalendar(),
    holidays=["2012-10-30"],  # example: an unscheduled full-market closure
)

window = pd.date_range("2012-10-26", "2012-11-02", freq=standard_bday)
window_fixed = pd.date_range("2012-10-26", "2012-11-02", freq=market_bday)

print("without the one-off exception:", list(window.date))
print("with the one-off exception:   ", list(window_fixed.date))
# the second list correctly skips 2012-10-30, the first one doesn't`,
    trap: `Treating a one-off closure as a reason to abandon the maintained calendar library entirely and hardcode your own full holiday list -- you lose all the rule-based correctness (weekday offsets, observance rules) the library already gives you for free, just to fix a single exceptional date that holidays= could have patched in one line.`,
    followUp: `If you accumulate several one-off exceptions over the years, should they live as a hardcoded list in the calendar-construction code, or somewhere else? (Generally somewhere else -- a small versioned config file or table of known exceptions, reviewed and appended to as they occur, so the exception list has its own audit trail separate from the code that builds the calendar, and isn't buried inside a function argument that's easy to forget was ever edited.)`,
  },
  {
    id: "qr-calendars-20261203-resample-origin-session-anchor",
    module: "calendars",
    title: "resample()'s default midnight anchor misaligns an off-round intraday bar size from the session's actual open",
    difficulty: "warmup",
    question: `You're building 13-minute intraday bars from tick data for a US equity -- 13 minutes chosen deliberately, so your bar boundaries don't line up with the swarm of traders using round 5- or 15-minute bars. You call ticks.resample("13min").sum() on data starting right at the 9:30am open. The first bar in the output looks wrong: short, and it reports way fewer ticks than the others. What is resample() actually doing, and how do you anchor the bins to the session open instead?`,
    thinking: `resample() needs some reference point in time to decide where its bin edges fall, and by default that reference is midnight -- it counts forward in fixed-size steps from 00:00:00 that day, regardless of when your actual data starts. For bar sizes like 5, 15, or 30 minutes, this default is invisible, because those sizes divide evenly into the 570 minutes between midnight and the 9:30 open, so a midnight-anchored grid happens to land exactly on 9:30 anyway. 13 minutes does NOT divide 570 evenly, so the midnight-anchored grid places a bin edge partway between 9:17 and 9:30, and your "first bar" is really a partial window that only catches whatever few minutes of real trading fall before the next edge. The fix is the origin parameter: pass the session's own open timestamp as origin, which tells resample() to start counting bins from there instead of from midnight.`,
    answer: `resample() anchors its bin grid to midnight by default, counting forward in fixed steps from 00:00:00 -- invisible for bar sizes like 5 or 15 minutes that happen to divide evenly into the 570 minutes from midnight to the 9:30 open, but 13 minutes doesn't, so the midnight-anchored grid places an edge misaligned with the open and your first bar is a short, partial window. Pass origin=<session open timestamp> to resample() so the bin grid starts counting from the actual open instead of midnight.`,
    python: `import pandas as pd

idx = pd.date_range("2026-01-05 09:30:00", "2026-01-05 10:10:00", freq="1min")
ticks = pd.Series(1, index=idx)  # one trade per minute, for clarity

# default: bins anchored to midnight -- invisible for round bar sizes,
# but 13 minutes doesn't divide 570 minutes (midnight to 9:30) evenly
default_bins = ticks.resample("13min").sum()
print(default_bins)
# first bin is dated 09:19 and only holds 2 ticks -- it's the tail end
# of a bin that started before trading data even existed that day

# anchor the bin grid to the session's own open instead of midnight
anchored_bins = ticks.resample("13min", origin="2026-01-05 09:30:00").sum()
print(anchored_bins)
# every bin before the last is a full, clean 13-minute window from the open`,
    trap: `Assuming a fixed bar size is self-evidently well-defined without asking "anchored to what clock?" -- the same 13-minute bar size produces two different sets of bin boundaries depending on the origin, and only one of them actually represents 13 minutes of real trading starting from the open.`,
    followUp: `Does the same misalignment risk apply to daily resampling across different exchange sessions in the same study -- say, aggregating US and Japanese equity ticks into "daily" bars with a single resample("1D") call? (Yes, and worse -- "1D" anchors to midnight UTC by default, which falls in the middle of the US trading day, so each exchange needs its own origin or its ticks need to be grouped by that exchange's own session date before any resampling happens.)`,
  },
  {
    id: "qr-calendars-20261204-bms-vs-exchange-first-trading-day",
    module: "calendars",
    title: "freq='BMS' gives the calendar month start, not the exchange's first trading day",
    difficulty: "warmup",
    question: `Your rebalance rule is "trade on the first trading day of every month." You generate the schedule with pd.date_range(start, end, freq="BMS"). For a month where the 1st falls on a weekend and the next weekday is a market holiday, what date lands in your rebalance list, and is it actually a trading day?`,
    thinking: `"BMS" stands for business month start, and pandas' notion of "business" here means exactly one thing: Monday through Friday. It has no concept of exchange holidays at all, so it will happily hand you a date that is a weekday but a market holiday, with no way to tell from the alias alone that it needs to look further. The fix isn't a different frequency string -- no built-in pandas offset alias encodes a specific exchange's holiday calendar -- it's generating the full set of actual trading days from a real exchange calendar (via a library like pandas_market_calendars, or a CustomBusinessDay built with that exchange's holiday list) and then taking the first trading day inside each calendar month from that set, rather than asking date_range for a frequency it can't actually give you.`,
    answer: `BMS only skips Saturdays and Sundays -- it has no idea what a holiday is. If the first weekday of the month happens to be a market holiday, BMS still returns a date with no guarantee it was open for trading. The fix is to build the schedule from a real exchange trading-day index and take the first date inside each calendar month, not from a generic business-day frequency alias.`,
    python: `import pandas as pd

# BMS: pandas' generic "business month start" -- weekends only, no holidays
generic = pd.date_range("2027-01-01", "2027-03-01", freq="BMS")
print(generic)
# a market holiday landing on what BMS thinks is the month's first business
# day wouldn't change this output at all -- BMS can't see holidays

# a real exchange trading-day index (stand-in: a known holiday list)
trading_days = pd.bdate_range("2027-01-01", "2027-03-31")
market_holidays = pd.to_datetime(["2027-01-01", "2027-01-18", "2027-02-15"])
trading_days = trading_days.difference(market_holidays)

# first ACTUAL trading day inside each calendar month
first_trading_day = (
    pd.Series(trading_days, index=trading_days)
    .groupby(trading_days.to_period("M"))
    .first()
)
print(first_trading_day.values)
# diverges from the BMS dates exactly in any month whose nominal
# first business day got knocked out by a holiday`,
    trap: `Assuming pandas' alphabet soup of frequency aliases (BMS, BME, BQS, BAS, etc.) means "business" in the exchange-calendar sense. Every one of them means Monday through Friday and nothing more; holidays, half-days, and other exchange-specific closures need an explicit calendar object layered on top, not a different alias.`,
  },
  {
    id: "qr-calendars-20261205-settlement-cycle-change-t-plus-1",
    module: "calendars",
    title: "Settlement cycle changes over time: a hardcoded T+2 silently mis-dates trades before 2017 and after May 2024",
    difficulty: "hard",
    question: `Your backtest computes a trade's settlement date as trade_date + pd.tseries.offsets.BDay(2) everywhere across US equities history, from 2005 through today. A teammate flags that cash availability in the backtest looks wrong for trades after May 2024. What changed, and what's the actual bug?`,
    thinking: `Settlement cycles aren't physics, they're an industry rule with effective dates set by regulators, and US equities moved T+3 to T+2 in September 2017 and T+2 to T+1 in May 2024. A hardcoded BDay(2) is quietly correct only for the stretch in between; it overstates settlement speed before 2017 (real settlement took three business days, not two) and understates the lag after May 2024 (it now takes one). This is the same failure shape as a hardcoded holiday list going stale, just applied to a cash/collateral assumption instead of a price -- nothing errors, every cash balance and margin check near a regime boundary is just quietly off by a business day, and that compounds into wrong financing-cost P&L across a decade-plus backtest. The fix is a settlement-lag lookup table keyed by date range, the identical pattern you'd reach for with any rule regulators periodically amend.`,
    answer: `The settlement cycle itself changed twice over that history: T+3 before September 2017, T+2 from September 2017 to May 2024, T+1 since May 2024. A single hardcoded BDay(2) is only correct for the middle stretch -- replace it with a date-indexed settlement-lag lookup instead of one fixed offset applied across the whole history.`,
    python: `import pandas as pd
import numpy as np

trades = pd.DataFrame({
    "trade_date": pd.to_datetime(["2015-06-01", "2020-01-10", "2025-03-03"]),
})

# US equity settlement cycle changed twice -- a fixed BDay(2) is only
# correct for the 2017-09-05 .. 2024-05-28 window
lag_days = np.select(
    [trades["trade_date"] < "2017-09-05", trades["trade_date"] < "2024-05-28"],
    [3, 2],
    default=1,
)

trades["settle_date"] = [
    d + pd.tseries.offsets.BDay(int(n)) for d, n in zip(trades["trade_date"], lag_days)
]
print(trades)`,
    trap: `Treating "T+2" as settlement arithmetic you can hardcode once and forget -- the same mistake as hardcoding a holiday list. Both are regulatory facts with effective dates, and both need a lookup keyed by date, not a constant baked into the code.`,
    followUp: `Does the settlement cycle change also affect Reg T margin timing in the backtest? (Yes -- buying-power and margin calculations that assume a specific settlement lag for cash availability need the same date-indexed lookup, otherwise they compute buying power under the wrong cycle on one side of a change date.)`,
  },
  {
    id: "qr-calendars-20261206-dayofweek-monday-zero",
    module: "calendars",
    title: "pandas' dayofweek convention is Monday=0: the number that's wrong in exactly one other library you've used",
    difficulty: "warmup",
    question: `You filter a panel to Friday-only rebalance rows with df[df.index.dayofweek == 4]. A teammate skimming the code assumes dayofweek == 4 must mean something else and asks what numbering pandas actually uses. What's the convention, and what's a safer way to write this filter so nobody has to memorize the mapping?`,
    thinking: `pandas' .dt.dayofweek follows Python's own datetime.weekday() convention: Monday is 0, Tuesday is 1, ... Sunday is 6, so Friday is 4. That's internally consistent, but it's exactly the kind of small fact that's trivially wrong when a number gets carried over from a different convention -- Excel's WEEKDAY() defaults to Sunday=1 through Saturday=7, and plenty of other languages and libraries start the week on Sunday at 0. A bare integer filter gives no hint to a reader (or to future-you) which convention it's using, and a copy-pasted "== 5" from a Sunday-start system silently rebalances on Saturday here instead of the intended day. The fix isn't to memorize pandas' mapping correctly forever -- it's to stop writing code that depends on anyone having memorized it, by filtering on the name instead of the number.`,
    answer: `pandas' dayofweek is Monday=0 through Sunday=6 (the same convention as Python's datetime.weekday()), so Friday is 4 -- but trusting the bare integer is exactly the kind of thing that silently breaks when ported from a library with a different convention, like Excel's WEEKDAY() (Sunday=1). Prefer .dt.day_name() == "Friday" for self-documenting code, or define a named constant once (FRIDAY = 4) instead of re-deriving or copy-pasting the number at every call site.`,
    python: `import pandas as pd

dates = pd.date_range("2026-12-01", periods=7, freq="D")
df = pd.DataFrame({"date": dates})

# pandas dayofweek: Monday=0, Tuesday=1, ... Sunday=6 -- same as python's
# datetime.weekday(), NOT the same as Excel's WEEKDAY() (Sunday=1..7)
df["dayofweek"] = df["date"].dt.dayofweek
df["day_name"] = df["date"].dt.day_name()
print(df)

# bare integer filter -- correct, but reads like it could mean any day
friday_only = df[df["dayofweek"] == 4]

# self-documenting filter -- no one has to look up the numbering
friday_only_readable = df[df["day_name"] == "Friday"]
print(friday_only_readable["date"].tolist())`,
    trap: `Porting a day-of-week filter from a spreadsheet model or another language without checking its convention first. The same integer means a different day in Excel's WEEKDAY(), pandas' dayofweek, and plenty of other libraries' own weekday functions, so a straight copy-paste of a numeric comparison silently rebalances on the wrong day with no error anywhere.`,
    followUp: `Does .dt.dayofweek know anything about whether that date was actually a trading day? (No -- it's a pure calendar calculation; Friday 2026-12-25 is dayofweek 4 just like any other Friday, even though it's a market holiday, so a day-of-week filter still needs to be combined with a real exchange calendar before it's used to pick rebalance dates.)`,
  },
  {
    id: "qr-calendars-20261208-event-study-window-non-trading-day",
    module: "calendars",
    title: "Building a fixed trading-day event-study window when the event date itself isn't a trading day",
    difficulty: "core",
    question: `You want to build a (-5, +5 trading-day) window of returns around each company's earnings announcement date, to measure the average price reaction. Several announcement dates in your data are Saturdays (the company issued a press release over the weekend) or fall on an exchange holiday. A teammate's code uses date + pd.Timedelta(days=-5) and date + pd.Timedelta(days=5). What's wrong with that, and how should the window actually be built?`,
    thinking: `A trading-day window has to be defined relative to the trading calendar, not the calendar clock -- "5 trading days before" and "5 calendar days before" are different numbers the moment a weekend or holiday sits inside that stretch, and they diverge even further when the anchor date itself isn't a trading day at all. Timedelta(days=-5) just subtracts five 24-hour periods, so it can land the window's start on a day with no price row, or capture fewer than five actual trading sessions if a holiday falls inside the stretch. The right approach is to work in INDEX POSITIONS on the trading calendar: first snap the (possibly non-trading) event date onto the nearest trading day using the convention that matches how the news actually reached the market -- the next trading day, for weekend or after-hours news, since that's the first day price could react -- then take a fixed number of positions before and after that index location, not a fixed number of calendar days.`,
    answer: `Timedelta(days=-5)/+5 counts raw calendar days, so weekends and holidays inside the window shrink the number of ACTUAL trading sessions captured, and if the event date itself isn't a trading day there's no row to anchor on in the first place. Instead, snap the event date to the next trading day (the first session the market could react on), find that day's integer position in the trading-day index, and slice +/-5 POSITIONS from there -- e.g. with searchsorted against the trading calendar, then iloc slicing a fixed number of rows around it.`,
    python: `import pandas as pd

trading_days = pd.bdate_range("2026-01-01", "2026-12-31")  # stand-in for a real exchange calendar
event_date = pd.Timestamp("2026-03-14")  # a Saturday -- not in trading_days

# snap to the next trading day: the first session the market could react on
anchor_pos = trading_days.searchsorted(event_date, side="left")
anchor_day = trading_days[anchor_pos]

# fixed-width window by INDEX POSITION, not by calendar Timedelta
window_start = max(anchor_pos - 5, 0)
window_end = min(anchor_pos + 5, len(trading_days) - 1)
window = trading_days[window_start : window_end + 1]

print(anchor_day.date())  # the Monday after the Saturday release
print(len(window))        # exactly 11 trading sessions, not fewer from a holiday`,
    trap: `Using date_range(start, end, freq="B") to build the window. "B" (business day) only skips Saturday/Sunday -- it has no concept of exchange holidays, so a window spanning, say, Thanksgiving will silently include a day the market was closed, reported as a trading day with no price change rather than correctly excluded.`,
    followUp: `What if the earnings release timestamp says 4:05pm on a trading day, after the close? (Then even though the calendar date IS a trading session, the market couldn't react until the next session -- so the snap-forward rule has to key off the full timestamp and the session's close time, not just the calendar date.)`,
  },
  {
    id: "qr-calendars-20261209-naive-now-vs-exchange-local-now",
    module: "calendars",
    title: "pd.Timestamp.now() is naive local machine time -- not UTC, and not any exchange's local time",
    difficulty: "warmup",
    question: `Your intraday feature pipeline calls pd.Timestamp.now() to compute "how many minutes into today's trading session are we," comparing it directly against a 9:30am session-open time. It works fine in testing on your laptop, then comes out wrong by several hours once deployed to a production server. What's the bug?`,
    thinking: `pd.Timestamp.now() (same as python's datetime.now()) returns a NAIVE timestamp -- no timezone attached at all -- in whatever local time the machine or process happens to be configured to. It is not UTC by default, and it is definitely not automatically the timezone of whichever exchange's session you're computing against. Comparing that naive "now" straight against a session's 9:30am open only works when the machine's own local timezone happens to match the exchange's, which is pure coincidence, not a guarantee -- move the job to a server in another region, or compute the same feature for a different exchange, and the comparison silently breaks with no error raised anywhere. The fix is to always grab an explicit, timezone-AWARE UTC now, then tz_convert to the specific venue's local time before comparing it to that venue's session boundaries.`,
    answer: `pd.Timestamp.now() returns a naive local timestamp in whatever timezone the machine or process happens to be set to -- not UTC, and not automatically any exchange's local time. Comparing it directly to a session's open/close times only works by coincidence, when the server's own timezone matches that venue's. Always grab an explicit UTC now (pd.Timestamp.now(tz="UTC")) and tz_convert it to the venue you actually care about before comparing to session boundaries.`,
    python: `import pandas as pd

# WRONG: naive "now" -- whatever timezone the machine/process happens to be in
naive_now = pd.Timestamp.now()
print(naive_now.tzinfo)  # None -- not UTC, not any exchange's time, just "local"

# RIGHT: explicit UTC now, then convert to the venue you actually care about
utc_now = pd.Timestamp.now(tz="UTC")
nyse_now = utc_now.tz_convert("America/New_York")

session_open = nyse_now.normalize() + pd.Timedelta(hours=9, minutes=30)
minutes_into_session = (nyse_now - session_open).total_seconds() / 60
print(round(minutes_into_session, 1))`,
    trap: `Patching this by hardcoding a fixed offset for "the exchange's timezone" (e.g., always subtract 5 hours for NYSE). That's only correct outside DST transitions -- tz_convert against a real IANA timezone name handles the DST switch automatically twice a year; a fixed numeric offset does not.`,
    followUp: `Does running the same pipeline across containers in different cloud regions make this worse? (Yes -- naive now() can then differ by container too, so the bug stops being even consistently wrong; it becomes non-deterministic across runs of "the same" job, which is exactly the kind of thing that's miserable to debug after the fact.)`,
  },
  {
    id: "qr-calendars-20261210-dst-transition-overnight-real-hours",
    module: "calendars",
    title: "A DST transition day changes how many real hours the market was closed overnight -- naive timestamp subtraction doesn't know that",
    difficulty: "core",
    question: `You compute an "overnight holding period in hours" feature as (next_open_timestamp - today_close_timestamp), both stored as naive local-exchange timestamps, to normalize an overnight-return feature by elapsed real time. Twice a year this number comes out exactly one hour off from what every other day shows. What's going on, and how do you fix the timestamps?`,
    thinking: `Naive timestamps carry no timezone information, so subtracting two naive local-time timestamps does plain wall-clock arithmetic -- it assumes local civil time advances at a constant rate, which is false exactly at DST transitions, when the clock jumps forward an hour (spring) or repeats an hour (fall). A plain Timedelta subtraction on naive timestamps silently uses wall-clock math, which is wrong by exactly one hour on the two days the UTC offset itself changes between the two timestamps you're diffing. The fix is to localize both timestamps to a real IANA timezone (e.g. "America/New_York") before subtracting -- tz-aware subtraction correctly nets out the offset change at the exact moment it happens, giving true elapsed real time instead of a civil-clock illusion.`,
    answer: `Naive timestamp subtraction does wall-clock arithmetic that assumes local civil time advances at a constant rate, which is false exactly at DST transitions, when the UTC offset shifts by an hour between the two timestamps being diffed. Localize both timestamps to a real IANA timezone before subtracting (tz_localize, or construct with tz="America/New_York"); tz-aware Timestamp subtraction correctly nets out the offset change and returns true elapsed real time, not civil-clock time.`,
    python: `import pandas as pd

# naive timestamps around a US spring-forward transition (clocks skip 2am->3am)
close_naive = pd.Timestamp("2026-03-13 16:00:00")
open_naive = pd.Timestamp("2026-03-16 09:30:00")
print(open_naive - close_naive)  # looks like a plain ~65.5 hour gap -- wrong by 1 hour

# fix: localize both to the real exchange timezone before subtracting
close_aware = close_naive.tz_localize("America/New_York")
open_aware = open_naive.tz_localize("America/New_York")
print(open_aware - close_aware)  # correctly nets out the DST hour that was skipped`,
    trap: `Patching this by special-casing "add or subtract one hour on DST transition dates." That requires maintaining your own DST transition calendar by hand and gets the sign wrong half the time (spring-forward vs fall-back); tz-aware arithmetic handles both directions automatically from the IANA timezone database.`,
    followUp: `Does this affect a feature computed purely from trading-day counts, like "held for 3 trading days"? (No -- a trading-day count isn't affected by how many literal hours a session spanned. Only elapsed-REAL-TIME features, like funding-rate accrual or theta decay by calendar time, need tz-aware real-time subtraction.)`,
  },
  {
    id: "qr-calendars-20261211-futures-overnight-session-trade-date",
    module: "calendars",
    title: "A futures trade printed at 11pm Sunday on an electronic overnight session belongs to Monday's trading day, not the calendar date stamped on the raw timestamp -- the exchange's own session boundary decides, not midnight",
    difficulty: "warmup",
    question: `You're building daily bars for a futures contract from raw tick data. Electronic trading starts Sunday evening and runs nearly continuously through Friday afternoon. If you bucket ticks into trading days using the raw timestamp's calendar date, what goes wrong, and how should trade date actually be assigned?`,
    thinking: `A calendar date boundary at midnight has nothing to do with how a futures exchange defines a trading day -- an overnight electronic session opens in the evening and runs into the next calendar date, so a tick printed at 11pm Sunday is economically part of MONDAY's session, the first session of the week, even though its raw timestamp's calendar date still reads Sunday. Bucketing by raw calendar date either creates a near-empty "Sunday" bar with just a few evening ticks, or worse, silently merges that evening's price discovery into whatever you call Sunday instead of into the Monday session it actually belongs to economically. The fix is to shift the trade-date assignment by the exchange's own session-start boundary (e.g. anything at or after 6pm rolls to the next calendar date) before bucketing, so "trade date" means "which session" rather than "which midnight-to-midnight calendar day."`,
    answer: `Midnight is not the futures exchange's session boundary -- an overnight electronic session opens Sunday evening, and the tick at 11pm Sunday economically belongs to Monday's session, the first trading day of the week. Bucketing by raw calendar date creates a spurious near-empty "Sunday" bucket and misattributes that evening's price discovery to the wrong day. Assign trade date by the exchange's actual session boundary (roll anything at or after the session-start hour forward to the next calendar date) instead of the raw timestamp's calendar date.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "timestamp": pd.to_datetime([
        "2026-01-04 23:00:00",  # Sunday 11pm -- the week's first session starts here
        "2026-01-05 09:30:00",  # Monday daytime, same session
        "2026-01-05 23:30:00",  # Monday 11:30pm -- the NEXT session already started
    ]),
    "price": [100.0, 100.5, 101.0],
})

# WRONG: raw calendar date splits the Sunday-evening tick into its own
# near-empty "Sunday" bucket instead of Monday's session
wrong_trade_date = ticks["timestamp"].dt.date

# RIGHT: the session boundary is 6pm -- anything at or after 6pm belongs
# to the NEXT calendar date's session
session_start_hour = 18
rolls_forward = (ticks["timestamp"].dt.hour >= session_start_hour).astype(int)
right_trade_date = (ticks["timestamp"] + pd.to_timedelta(rolls_forward, unit="D")).dt.date

print("raw calendar date:  ", wrong_trade_date.tolist())
print("session trade date: ", right_trade_date.tolist())`,
    trap: `Assuming this only matters for the week's very first session. Every single evening of the week has the same boundary issue -- any tick after the session-start hour belongs to the NEXT calendar date's session, not the one its raw timestamp reads.`,
  },
  {
    id: "qr-calendars-20261212-tz-localize-vs-tz-convert",
    module: "calendars",
    title: "tz_localize relabels a naive timestamp as if it already carries a timezone; tz_convert requires an already tz-aware series and actually shifts the clock",
    difficulty: "core",
    question: `A vendor's timestamp column is naive datetime64 (no tz attached) but documented as already being US/Eastern wall-clock time, not UTC. You want it converted to UTC. Calling .dt.tz_convert('UTC') on it directly fails. Why, and what's the correct two-step fix?`,
    thinking: `tz_convert's whole job is to shift an ALREADY tz-aware series' clock to a different zone -- it needs to know the current zone to compute the offset, so calling it on naive data raises, because pandas has no idea what zone the raw numbers represent in the first place. tz_localize does the opposite job: it attaches a timezone LABEL to naive numbers without touching the underlying clock values at all -- it's answering "these numbers you already have, call them this zone," nothing more. So the fix is tz_localize('America/New_York') first, which correctly labels the existing wall-clock numbers as Eastern time (and forces you to resolve the DST-ambiguous-hour question while you're at it), THEN tz_convert('UTC'), which now has an aware series to actually shift. Doing it backwards -- localizing straight to UTC -- falsely claims the raw numbers were already UTC wall-clock time, silently shifting every single timestamp by the UTC offset (4 or 5 hours, depending on DST) in the wrong direction.`,
    answer: `tz_localize attaches a timezone label to naive data without moving the clock. tz_convert requires an already tz-aware series and actually shifts it to a new zone -- that's why calling tz_convert on naive data raises. Since the vendor data is naive Eastern time, the fix is .dt.tz_localize('America/New_York') first to correctly label it, then .dt.tz_convert('UTC') to shift to UTC. Localizing straight to UTC instead would falsely treat the raw numbers as already being UTC wall-clock time, shifting every timestamp by 4-5 hours.`,
    python: `import pandas as pd

# vendor data: naive, but documented as Eastern wall-clock time
naive_ts = pd.Series(pd.to_datetime(["2026-03-08 09:30:00", "2026-11-01 09:30:00"]))

# step 1: label the existing numbers as Eastern -- clock values unchanged.
# ambiguous='infer' resolves the one fall-back hour that repeats during DST;
# nonexistent='shift_forward' handles the one spring-forward hour that never happened
eastern = naive_ts.dt.tz_localize(
    "America/New_York", ambiguous="infer", nonexistent="shift_forward"
)
print(eastern.tolist())
# clock values look identical to naive_ts, just now carrying a tz offset

# step 2: NOW shift the clock to UTC -- this is the step that actually moves time
utc = eastern.dt.tz_convert("UTC")
print(utc.tolist())
# each value is 4 or 5 hours ahead of the Eastern original, depending on DST`,
    trap: `Calling .dt.tz_localize('UTC') directly on naive data that's actually Eastern time, because tz_localize doesn't raise the way tz_convert does -- it will happily "succeed" while silently mislabeling every timestamp.`,
    followUp: `What happens on the one day a year this column crosses a DST transition, where the same wall-clock hour occurs twice during fall-back? (tz_localize raises AmbiguousTimeError unless you pass ambiguous= explicitly -- 'infer' uses the data's own ordering to resolve which occurrence is which, or you pass a boolean array if you know the UTC offset independently.)`,
  },
  {
    id: "qr-calendars-20261213-weekly-resample-anchor-ignores-holidays",
    module: "calendars",
    title: "resample('W-FRI') labels a week by Friday even when Friday was a market holiday -- it silently grabs Thursday's close under a Friday-dated label",
    difficulty: "core",
    question: `You build weekly closes with daily_px.resample('W-FRI').last() to get a Friday-anchored weekly series. One week, Friday was a market holiday (so there's no Friday row in daily_px at all), but the output still has a row dated that Friday with a non-null price. Where did that value actually come from, and is it wrong?`,
    thinking: `A 'W-FRI' resample anchor is a purely calendar-based rule: it groups every row into weekly buckets that each END on a Friday, and it has no concept of market holidays at all -- it's the same anchor pandas would use for a dataset that has nothing to do with exchanges. When the real Friday has no row in your DataFrame, .last() just returns the last row that DOES exist inside that bucket, which is Thursday's close, and stamps it with the bucket's label date -- Friday. The number itself isn't corrupted (it genuinely is the last price known that week), but the LABEL is misleading: anyone joining this weekly series against another feed by exact date, or computing a Friday-to-Friday return and assuming both ends are real trading-day closes, is actually comparing a real Friday close one week to a stand-in Thursday close the next. The fix is either to resample against the actual trading calendar's week-ending dates (pandas_market_calendars) rather than a generic calendar anchor, or to explicitly relabel resampled rows with the last real trading date in each bucket.`,
    answer: `resample('W-FRI') is a pure calendar rule with no knowledge of market holidays -- it buckets rows into weeks ending on a Friday regardless of whether that Friday actually traded. When Friday is a holiday, .last() returns the last row that exists in the bucket (Thursday's close) but still stamps it with the Friday label. The price is real, but the label is misleading -- any join or week-over-week return calculation that assumes the label date is also the trading date is implicitly comparing a holiday-shortened week to a full one without knowing it.`,
    python: `import pandas as pd

# a week where Friday (Jan 1, New Year's Day) is a market holiday
idx = pd.to_datetime(["2027-12-27", "2027-12-28", "2027-12-29", "2027-12-30"])  # Mon-Thu, no Fri row
daily_px = pd.Series([100, 101, 102, 103], index=idx)

weekly = daily_px.resample("W-FRI").last()
print(weekly)
# label is 2028-01-01 (a Friday) but the VALUE is 103, Thursday's close --
# resample has no idea that Friday was a holiday, it just took the bucket's last row

# fix: tag each row with its own calendar date, carry that through
last_real_date = daily_px.resample("W-FRI").apply(lambda s: s.index.max())
weekly_honest = pd.DataFrame({
    "close": weekly,
    "actual_trading_date": last_real_date,
})
print(weekly_honest)
# actual_trading_date column reveals the Friday-labeled row really came from Dec 30`,
    trap: `Assuming a resampled weekly series' index label always corresponds to a real trading session just because it fell on a weekday -- a holiday-shortened week silently substitutes the nearest prior trading day's value without flagging it.`,
    followUp: `Would a left join of this weekly series against a second feed that's genuinely Friday-dated (like an options-expiration series) break here? (Yes -- the join would succeed on matching Friday labels and pair a real Friday value from the second feed against a stand-in Thursday value from this one, with nothing in the join itself signaling the mismatch.)`,
  },
  {
    id: "qr-calendars-20261214-custombusinessday-loop-vs-vectorized",
    module: "calendars",
    title: "Adding CustomBusinessDay offsets one date at a time in a python loop is dramatically slower than building the same range with date_range -- and it's not just python-loop overhead",
    difficulty: "core",
    question: `A teammate needs 500 trading days of settlement dates and writes a loop: start with today, and 500 times do current = current + cbd, where cbd is a CustomBusinessDay built from the NYSE holiday calendar, appending each result to a list. It works but takes several seconds. Using pd.date_range(start=today, periods=500, freq=cbd) instead finishes almost instantly. Why is the loop so much slower, when both approaches are doing "the same" 500 holiday-aware date additions?`,
    thinking: `CustomBusinessDay isn't a cheap fixed-size timedelta -- each time you add it, pandas has to re-derive which candidate day is a valid business day by checking it against the holiday calendar and weekend mask, and the machinery that builds that holiday-aware comparison from the calendar object carries real per-call overhead that a plain Timedelta doesn't have. Doing that setup once per offset-add, 500 times in a row, pays this overhead 500 separate times. date_range(freq=cbd) does the equivalent work in a fundamentally different way: it generates a candidate range and filters it against the holiday set in one batched pass, so the per-call overhead you were paying 500 times gets paid roughly once. This is the general lesson with pandas offset objects: "same operation, called once vs called in a loop" is almost never actually the same amount of work, because a batched pandas operation can exploit vectorization that a chain of individual calls cannot.`,
    answer: `CustomBusinessDay's holiday-and-weekend check carries real setup cost on every single add, so doing it 500 times in a python loop pays that cost 500 times over. date_range(freq=cbd) instead generates and validates the whole sequence of candidate dates in one vectorized pass against the holiday calendar, paying roughly that same fixed cost once. The fix is never "loop faster" -- it's recognizing that repeated pandas offset arithmetic in a loop almost always has a direct vectorized equivalent, here date_range, that does the same holiday-aware logic without re-paying setup cost on every iteration.`,
    python: `import time
import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from pandas.tseries.offsets import CustomBusinessDay

cbd = CustomBusinessDay(calendar=USFederalHolidayCalendar())
start = pd.Timestamp("2024-01-02")

# SLOW: one offset-add per iteration, 500 times
t0 = time.perf_counter()
current = start
loop_dates = []
for _ in range(500):
    current = current + cbd
    loop_dates.append(current)
loop_elapsed = time.perf_counter() - t0

# FAST: one vectorized call generates and validates all 500 at once
t0 = time.perf_counter()
vec_dates = pd.date_range(start=start, periods=500, freq=cbd)
vec_elapsed = time.perf_counter() - t0

print("loop seconds:", round(loop_elapsed, 3))
print("vectorized seconds:", round(vec_elapsed, 3))
print("same end date:", loop_dates[-1] == vec_dates[-1])`,
    trap: `Assuming the slowdown is generic "python for-loops are slow" overhead and reaching for a faster loop construct (a list comprehension, a while loop) instead of recognizing the real cost is inside CustomBusinessDay's own per-call holiday lookup, which no loop restructuring fixes -- only replacing the repeated offset-add with one batched date_range call does.`,
    followUp: `Would the same slowdown appear using a plain pd.offsets.BDay() (weekends only, no holiday calendar) in the same loop? (Much less -- BDay's weekend check is cheap arithmetic on the day-of-week with no holiday-calendar lookup involved, so the per-call overhead that dominates CustomBusinessDay mostly disappears; the lesson is specific to calendar-based offsets, not pandas offsets in general.)`,
  },
  {
    id: "qr-calendars-20261215-bdate-range-weekmask-non-western",
    module: "calendars",
    title: "pd.bdate_range's default Monday-Friday weekmask is wrong for exchanges whose weekend isn't Saturday-Sunday",
    difficulty: "warmup",
    question: `You're building a trading calendar for the Saudi exchange (Tadawul), which trades Sunday through Thursday -- Friday and Saturday are the weekend. You call pd.bdate_range(start, end) and get a calendar with Mondays through Fridays. What's wrong, and how do you fix it without hand-building a date list?`,
    thinking: `bdate_range's default business-day frequency ('B') hardcodes a Monday-Friday weekmask baked in from Western market convention -- it has no idea which country or exchange you're modeling, it's just "5 days on, 2 days off starting Monday." For any market where the weekend isn't Saturday/Sunday, that default is simply the wrong set of days, silently -- no error, just dates that don't correspond to real trading days. The fix is pandas' CustomBusinessDay with an explicit weekmask string, letting you specify exactly which weekdays count as business days, independent of the Western convention, and you can layer exchange-specific holidays on top of it the same way you would for any other calendar.`,
    answer: `bdate_range's default 'B' frequency assumes a Monday-Friday business week, which is a Western convention, not something pandas adapts per exchange. For a Sunday-Thursday market like Tadawul, use CustomBusinessDay(weekmask="Sun Mon Tue Wed Thu") as the freq, instead of relying on bdate_range's hardcoded weekmask.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay

start, end = "2026-06-01", "2026-06-14"

# WRONG: bdate_range's 'B' freq hardcodes Mon-Fri, regardless of exchange
wrong = pd.bdate_range(start, end)
print(wrong.day_name().unique().tolist())  # includes Friday -- not a Tadawul trading day

# RIGHT: explicit weekmask for a Sunday-Thursday trading week
tadawul_week = CustomBusinessDay(weekmask="Sun Mon Tue Wed Thu")
right = pd.date_range(start, end, freq=tadawul_week)
print(right.day_name().unique().tolist())  # Sunday..Thursday only`,
    trap: `Assuming bdate_range's 'B' is a generic "business days" concept that pandas resolves per-market -- it's one fixed weekmask with no awareness of which exchange's calendar you're actually trying to represent.`,
    followUp: `Can you still layer exchange holidays on top of a custom weekmask? (Yes -- pass holidays= to the same CustomBusinessDay constructor alongside weekmask=; the two combine, excluding both the non-trading weekdays and the specific holiday dates.)`,
  },
  {
    id: "qr-calendars-20261216-exchange-specific-holiday-calendar-vs-generic",
    module: "calendars",
    title: "pandas' built-in USFederalHolidayCalendar tracks US federal holidays, not exchange closures -- NYSE closes on days the government doesn't and stays open on some it does",
    difficulty: "core",
    question: `You build your trading calendar with pandas.offsets.CustomBusinessDay(calendar=USFederalHolidayCalendar()) to skip holidays before computing trading-day counts. A calendar audit shows your calendar marks Good Friday as a trading day, when NYSE was actually closed, and marks Columbus Day as a holiday, when NYSE was actually open. What's the underlying mistake, and how do you fix it?`,
    thinking: `USFederalHolidayCalendar encodes which days the US government observes, not which days a given exchange is closed -- the two calendars happen to overlap on the big ones (New Year's, Independence Day, Thanksgiving, Christmas) but diverge on the rest. NYSE closes for Good Friday, which the federal government doesn't observe, and stays open on Columbus Day and Veterans Day, which the government does observe. The fix is to source the actual exchange calendar -- a library like pandas_market_calendars ships NYSE's real holiday schedule, including early-close days -- rather than reaching for whatever generic calendar happens to be closest at hand. The general lesson: a "business day" calendar is a convenience default, never a substitute for knowing exactly which calendar your downstream numbers actually need.`,
    answer: `USFederalHolidayCalendar tracks US federal government holidays, which only partially overlap with NYSE's actual closures -- NYSE closes for Good Friday (not a federal holiday) and stays open on Columbus Day and Veterans Day (federal holidays). The fix is to use the exchange's real holiday calendar, e.g. pandas_market_calendars's NYSE schedule, instead of a generic government calendar.`,
    python: `import pandas as pd
import pandas_market_calendars as mcal

# WRONG assumption: federal holidays == exchange holidays
generic_cal = pd.offsets.CustomBusinessDay(calendar=pd.tseries.holiday.USFederalHolidayCalendar())
generic_days = pd.bdate_range("2026-01-01", "2026-12-31", freq=generic_cal)

# RIGHT: ask the exchange itself which days it was open
nyse = mcal.get_calendar("NYSE")
schedule = nyse.schedule(start_date="2026-01-01", end_date="2026-12-31")
nyse_days = schedule.index  # actual NYSE trading days, early closes included

# the two calendars disagree on Good Friday and on Columbus/Veterans Day
mismatch = generic_days.difference(nyse_days).union(nyse_days.difference(generic_days))
print(len(mismatch), "days where the two calendars disagree")`,
    trap: `Assuming any "US business day" calendar is interchangeable with "US exchange trading day" -- they systematically diverge on a predictable set of holidays, not just edge cases.`,
    followUp: `Does early close (1pm the day after Thanksgiving) matter for a daily-bar strategy? (Not for which days count as trading days, but it matters a lot for anything using intraday volume or a fixed end-of-day timestamp, since "close" happened hours earlier than usual.)`,
  },
  {
    id: "qr-calendars-20261217-normalize-tz-aware-midnight-which-timezone",
    module: "calendars",
    title: "normalize() on a tz-aware timestamp snaps to midnight in ITS timezone, and converting afterward can jump a calendar day",
    difficulty: "core",
    question: `You have a tz-aware intraday timestamp in US/Eastern and call .normalize() to get a clean "daily" key, then .tz_convert("UTC") to store it. A teammate does the two calls in the opposite order and gets a different date out. Who's right, and why does the order matter?`,
    thinking: `normalize() strips the time-of-day down to midnight, but midnight IN WHATEVER TIMEZONE THE TIMESTAMP CURRENTLY HOLDS -- it doesn't reach for UTC first. Normalize-then-convert gives you US/Eastern midnight, re-expressed as whatever UTC instant that actually is (typically 4-5am UTC depending on DST), which still carries the Eastern trading day's date once you look at it correctly. Convert-then-normalize gives you the UTC calendar day of that same instant, snapped to UTC midnight -- and because Eastern midnight is already several hours into the next UTC day, this can be the SAME UTC date as the original Eastern day, or the next one, depending on the original time-of-day and DST. There's no universally "right" order; there's only "which calendar day do you actually mean," decided before either call runs.`,
    answer: `normalize() zeroes the time while keeping the CURRENT timezone, so the two orderings produce midnight in two different zones -- not the same date relabeled. Normalize first if you want the trading day's own local date; convert first if you want the UTC calendar date that instant falls on. Pick based on which "day" the downstream join key is actually supposed to mean, and standardize the order across the codebase.`,
    python: `import pandas as pd

ts = pd.Timestamp("2026-06-15 23:30", tz="US/Eastern")  # late Eastern session

normalize_then_convert = ts.normalize().tz_convert("UTC")
convert_then_normalize = ts.tz_convert("UTC").normalize()

print(normalize_then_convert)  # 2026-06-15 04:00:00+00:00 (Eastern midnight, in UTC)
print(convert_then_normalize)  # 2026-06-16 00:00:00+00:00 (UTC midnight of the LATER day)
# same instant to start, two different "daily" keys depending on call order`,
    trap: `Treating normalize() as timezone-agnostic "round to midnight" and assuming the two call orders are interchangeable -- they agree only when the original time-of-day happens to be far from either zone's midnight boundary, which hides the bug until a specific time window exposes it.`,
    followUp: `Does to_period("D") have the same ambiguity? (Yes -- to_period anchors to whatever timezone the timestamp is currently expressed in at the moment you call it, for exactly the same reason.)`,
  },
  {
    id: "qr-calendars-20261218-period-groupby-month-end-rebalance",
    module: "calendars",
    title: "Pulling exact month-end rebalance dates from an already-filtered trading calendar with to_period, instead of rolling a calendar month-end back to the nearest business day",
    difficulty: "warmup",
    question: `You rebalance a portfolio on the last trading day of each month. Given a DatetimeIndex that's already filtered down to actual trading days (holidays and weekends removed), what's the simplest correct way to pull out just the month-end rebalance dates?`,
    thinking: `Two approaches look similar but aren't. The calendar-offset approach rolls each date forward to the nearest pd.offsets.MonthEnd, but a calendar month-end can land on a Saturday or a holiday, so you'd then need a second step rolling that back to the nearest actual trading day -- easy to forget, and wrong until you add it. The simpler approach works FROM the trading-day index you already have: group it by month using idx.to_period("M") and take the max timestamp within each group. Since every candidate value in that max() is already a timestamp drawn from your trading calendar, the result is guaranteed to be an actual trading day by construction -- there's no separate rollback step to remember or get wrong.`,
    answer: `Group the trading-day index by its month Period (idx.to_period("M")) and take the max date in each group -- that's always an actual trading day, since it's selected from the trading-day index itself. Computing a calendar month-end with pd.offsets.MonthEnd and rolling it onto your calendar is an extra, easy-to-forget step and the wrong place to start.`,
    python: `import pandas as pd

# a trading calendar with Jan 31 falling on a holiday (so Jan 30 is the real last trading day)
trading_days = pd.DatetimeIndex([
    "2026-01-28", "2026-01-29", "2026-01-30",   # Jan 31 is a holiday, correctly absent
    "2026-02-26", "2026-02-27",
])

month_end_dates = (
    pd.Series(trading_days, index=trading_days)
    .groupby(trading_days.to_period("M"))
    .max()
)
print(month_end_dates.tolist())
# [Timestamp('2026-01-30'), Timestamp('2026-02-27')] -- both real trading days`,
    trap: `Computing pd.offsets.MonthEnd().rollforward(date) against a trading-calendar index and using that result directly -- it gives the calendar month-end, which can be a weekend or holiday, so it needs its own separate "roll back to nearest business day" step that's easy to skip.`,
    followUp: `How would you adapt this for a semi-monthly rebalance near the 15th instead of month-end? (Build a similar grouping key that buckets each date into "first half" or "second half" of its month -- e.g. compare day-of-month to 15 -- then take max per bucket the same way, still selecting only from dates already in the trading calendar.)`,
  },
  {
    id: "qr-calendars-20261219-dst-fallback-ambiguous-tick-localize",
    module: "calendars",
    title: "Localizing a column of intraday tick timestamps across a fall-back DST transition hits an ambiguous hour that repeats, and ambiguous='infer' isn't always safe to reach for",
    difficulty: "core",
    question: `You have a day of US equity tick data stored as naive wall-clock strings, one row per trade, and you need to localize the timestamp column to America/New_York so you can later convert everything to UTC. The file happens to span the first Sunday in November, when clocks fall back and 1:00-1:59am local time occurs twice. tz_localize raises AmbiguousTimeError on that column. What's going on, and how do you fix it correctly?`,
    thinking: `Work out why the error exists before reaching for a flag to silence it. During fall-back, the wall clock reads 1:00, 1:01, ... 1:59, then rolls back to 1:00 and counts up through 1:59 again -- so every naive timestamp in that hour is genuinely ambiguous, it could mean either of two distinct real instants an hour apart, and pandas correctly refuses to guess. ambiguous='infer' resolves this by assuming the data is sorted and using the ORDER of repeated timestamps to infer which occurrence is first (pre-fall-back, still daylight time) versus second (post-fall-back, standard time) -- the first time a given naive stamp appears maps to the earlier UTC offset, the second to the later one. That only works if your rows are actually monotonically increasing in true chronological order already; tick data sitting in an unsorted file, or merged from multiple feeds, breaks infer's core assumption and can silently mislabel which block of trades gets which offset. The robust fix is sorting by a trustworthy monotonic key (an exchange sequence number, or a UTC receipt timestamp from the feed itself) before localizing, or better, never storing wall-clock-naive intraday data in the first place -- capture and store UTC at ingestion and only render to local wall-clock for display.`,
    answer: `The 1am hour on fall-back day is genuinely ambiguous -- every naive timestamp in it could mean either of two real instants an hour apart -- so tz_localize correctly refuses to guess without help. ambiguous='infer' resolves it by assuming the rows are already sorted in true chronological order and using which occurrence of a repeated timestamp comes first versus second to assign the earlier or later UTC offset; that assumption breaks on unsorted or multi-feed-merged tick data and can silently swap which trades get which offset. The robust fix is sorting by a genuine monotonic key (sequence number or UTC receipt time) before localizing -- or, better, capturing and storing UTC at ingestion so naive local timestamps never have to be reconstructed after the fact.`,
    python: `import pandas as pd

# naive wall-clock strings spanning fall-back: 1:00-1:59am occurs twice
raw = pd.Series([
    "2026-11-01 00:59:00",
    "2026-11-01 01:30:00",  # first pass through 1:30am -- still EDT (UTC-4)
    "2026-11-01 01:30:00",  # second pass through 1:30am -- now EST (UTC-5)
    "2026-11-01 02:05:00",
])
naive = pd.to_datetime(raw)

try:
    naive.dt.tz_localize("America/New_York")
except Exception as e:
    print(type(e).__name__)  # AmbiguousTimeError

# safe only because these rows are already in true chronological order --
# infer uses occurrence order of the repeated 01:30 to split EDT vs EST
localized = naive.dt.tz_localize(
    "America/New_York", ambiguous="infer", nonexistent="shift_forward"
)
print(localized.dt.tz_convert("UTC"))
# the two 01:30 rows convert to UTC times one hour apart, correctly`,
    trap: `Reaching for ambiguous="infer" as a default fix without checking that the underlying rows are sorted in genuine chronological order first. On a feed that arrives slightly out of order, or a file concatenated from two sources, infer can flip which half of the repeated hour is "first," silently mislabeling an hour's worth of trades with the wrong UTC offset -- a bug that looks identical to correct output until someone computes a cross-venue time difference and it's off by exactly one hour.`,
    followUp: `The same file also needs to handle the spring-forward transition, where 2:00-2:59am never occurs at all that day. What does nonexistent="shift_forward" actually do with a naive timestamp that falls in that nonexistent hour, and when would you want shift_backward or a raw timedelta shift instead? (shift_forward moves the nonexistent local time ahead to the first valid instant after the gap, which matches what a real clock physically did; shift_backward instead rolls it back before the gap, which is rarely what you want for data ingestion, since it reassigns real trades to the wrong side of the jump.)`,
  },
  {
    id: "qr-calendars-20261220-half-day-early-close-bar-count-anomaly",
    module: "calendars",
    title: "A naive data-quality check that flags any day with an unusual intraday bar count misfires on legitimate half-day early closes (day after Thanksgiving, Christmas Eve) unless it's cross-referenced against a real exchange calendar first",
    difficulty: "core",
    question: `You build a check that flags any trading day whose intraday 5-minute bar count deviates more than 10% from the typical day's count, as a proxy for a feed outage or a truncated session. Running it on November data, it flags the day after Thanksgiving as broken. Is it? What's actually going on, and how do you fix the check?`,
    thinking: `Before concluding anything is broken, ask whether that day is actually supposed to look different. The day after Thanksgiving, and Christmas Eve in most years, are NYSE-scheduled early closes -- the exchange shuts trading at 1:00pm instead of 4:00pm, by design, published well in advance. A bar-count check with no notion of the exchange's actual calendar can't distinguish "the session ended 3 hours early because that's the published schedule" from "the feed died 3 hours early" -- both produce an identical symptom, a short bar count for that date. The fix isn't a tighter or looser threshold, it's a better definition of "typical": pull the exchange's calendar (pandas_market_calendars, or a maintained early-close list) and either exclude those dates from the check or compute each day's expected bar count from its own scheduled session length before comparing.`,
    answer: `It's not broken -- the day after Thanksgiving is a scheduled NYSE early close (1:00pm instead of 4:00pm), so a legitimately shorter session produces a legitimately shorter bar count. A check that doesn't know the exchange's calendar can't tell a scheduled early close apart from a real outage, since both look identical from bar count alone. Fix it by cross-referencing known early-close dates and computing each day's expected bar count from its own scheduled session length, not one global "typical day" threshold.`,
    python: `import pandas as pd

# 5-minute bars for 5 trading days; day index 3 is a scheduled NYSE
# early close (day after Thanksgiving: 09:30-13:00, not 09:30-16:00)
days = pd.bdate_range("2026-11-24", periods=5)
bar_counts = {}
for i, d in enumerate(days):
    close_hour = 13 if i == 3 else 16
    start = d + pd.Timedelta(hours=9, minutes=30)
    end = d + pd.Timedelta(hours=close_hour)
    bar_counts[d] = len(pd.date_range(start, end, freq="5min"))

counts = pd.Series(bar_counts)
median_count = counts.median()

# naive check: flag anything more than 10% off the median bar count
naive_flag = (counts - median_count).abs() > 0.1 * median_count
print("naively flagged:", counts.index[naive_flag].tolist())
# [Timestamp('2026-11-27')] -- the scheduled early close, not a real outage

# fix: exclude known scheduled early-close dates before flagging anything
known_early_closes = {pd.Timestamp("2026-11-27")}
real_anomaly = naive_flag & ~counts.index.isin(known_early_closes)
print("real anomalies:", counts.index[real_anomaly].tolist())
# [] -- nothing left once the legitimate early close is excluded`,
    trap: `Hard-coding a tolerance band around the typical day's bar count and calling it done -- it "works" until the next early-close date that wasn't in whatever sample tuned the tolerance, or until a short session falls just inside the band one year and just outside it the next if the published schedule shifts slightly.`,
    followUp: `Your universe spans NYSE and LSE listings of the same name. Do they share one early-close calendar? (No -- each exchange publishes its own schedule independently, so a single early-close list valid for one exchange will misclassify the other market's sessions; you need a per-exchange calendar, not one global list.)`,
  },
  {
    id: "qr-calendars-20261221-numpy-datetime64-unit-tzaware-roundtrip",
    module: "calendars",
    title: "numpy datetime64 arrays carry no timezone and a fixed unit (s, ms, ns) -- wrapping one in a pandas DatetimeIndex isn't the same as attaching a timezone",
    difficulty: "warmup",
    question: `A numpy-only upstream pipeline hands you an array of dtype datetime64[s] values that are actually UTC instants. You need to align them against a pandas DataFrame indexed by a tz-aware (America/New_York) DatetimeIndex. What goes wrong if you just do pd.DatetimeIndex(numpy_array), and what's the right conversion?`,
    thinking: `numpy's datetime64 has no concept of timezone -- it's just an integer count of a fixed unit since epoch, always interpreted as naive. Wrapping it in pd.DatetimeIndex gives you a naive (tz-unaware) index, not a UTC-aware one, even though the underlying values genuinely represent UTC instants. Joining that naive index against a tz-aware one raises in pandas rather than silently guessing -- which is the system doing you a favor, because the alternative (quietly stripping tz from the other side, or assuming the naive values are already local time) would misalign everything by exactly the UTC offset with no error at all. The fix is explicit: tz_localize("UTC") first to state what the values already represent, then tz_convert to whatever zone you actually need for display or session-boundary logic.`,
    answer: `pd.DatetimeIndex(arr) treats the numpy array as naive -- it has no way to know those integers represent UTC. You have to tz_localize("UTC") first to attach that fact explicitly, then tz_convert("America/New_York") if you need local wall-clock alignment. Joining a naive index against a tz-aware one raises in pandas, which is useful: it forces the UTC assumption into the open instead of letting you silently join on the wrong instant.`,
    python: `import numpy as np
import pandas as pd

# upstream gives naive-looking values that are actually UTC instants
raw = np.array(["2026-12-21T14:30:00", "2026-12-21T14:31:00"], dtype="datetime64[s]")

naive_idx = pd.DatetimeIndex(raw)
print(naive_idx.tz)  # None -- pandas has no idea these are UTC

# correct conversion: say what they are, then convert to the zone you need
utc_idx = naive_idx.tz_localize("UTC")
ny_idx = utc_idx.tz_convert("America/New_York")
print(ny_idx[0])  # 2026-12-21 09:30:00-05:00 -- same instant, NY wall clock

target = pd.DataFrame({"px": [100.0, 101.0]}, index=pd.date_range(
    "2026-12-21 09:30", periods=2, freq="min", tz="America/New_York"
))

# a naive index can't be aligned against a tz-aware one -- pandas raises
# rather than silently guessing which instant you meant
try:
    target.reindex(naive_idx)
except TypeError as e:
    print("raised:", type(e).__name__)

# the correctly localized/converted index aligns cleanly
print(target.reindex(ny_idx))`,
    trap: `Calling tz_localize("America/New_York") directly on the naive array (skipping the UTC step) when the values are actually UTC -- this reinterprets each UTC instant as if it were already New York wall-clock time, silently shifting every timestamp by 4-5 hours with no error raised anywhere.`,
    followUp: `What if the numpy array mixes datetime64[s] and datetime64[ns] entries from two different upstream calls? Pandas upcasts to the finer (ns) resolution on concat, and a second-resolution array loses nothing doing so -- the risk runs the other direction: truncating an already-ns array down to seconds would silently drop real sub-second data, so always upcast, never downcast, when unifying resolutions.`,
  },
  {
    id: "qr-calendars-20261222-mixed-naive-local-time-multi-source-merge",
    module: "calendars",
    title: "Merging tick data from two vendors, each saved as naive timestamps in their OWN local time zone, with no tz label anywhere in the files",
    difficulty: "warmup",
    question: `You get a US equities feed from vendor A whose timestamps are naive (no tz info) but are actually US/Eastern wall-clock time, and a London feed from vendor B whose timestamps are naive but are actually Europe/London wall-clock time. Before you can merge_asof them into one aligned panel, what do you have to do, and what breaks if you just concatenate the naive timestamps as-is?`,
    thinking: `A naive pandas Timestamp carries no timezone information at all -- it's just a wall-clock reading with no idea which zone that clock is in. If you blindly concatenate vendor A's and vendor B's naive timestamps, pandas treats "14:00" from both feeds as the exact same instant, when they're actually four or five hours apart in real elapsed time depending on the date's DST status. The fix is to localize each feed to its OWN true zone first -- tz_localize("America/New_York") for A, tz_localize("Europe/London") for B -- which stamps each with its real UTC offset without changing the wall-clock numbers at all, then tz_convert both to one shared zone like UTC before any join. Only after that does a merge_asof comparison mean "these are close in real elapsed time," rather than "these happen to have similar-looking clock digits."`,
    answer: `Naive timestamps carry no zone info, so concatenating vendor A's and vendor B's as-is makes pandas treat matching wall-clock times as simultaneous even though they're hours apart in real time. Localize each feed to its true zone first with tz_localize -- America/New_York for A, Europe/London for B -- which stamps the real UTC offset without altering the clock digits, then tz_convert both to one common zone like UTC before any merge_asof or alignment.`,
    python: `import pandas as pd

# both feeds look identical at a glance -- "14:00" -- but mean different instants
vendor_a = pd.DataFrame(
    {"price": [189.50]},
    index=pd.to_datetime(["2026-03-10 14:00:00"]),  # naive, actually US/Eastern
)
vendor_b = pd.DataFrame(
    {"price": [72.10]},
    index=pd.to_datetime(["2026-03-10 14:00:00"]),  # naive, actually Europe/London
)

# localize each to ITS OWN real zone -- stamps the true UTC offset,
# doesn't shift the wall-clock numbers at all
a_aware = vendor_a.tz_localize("America/New_York")
b_aware = vendor_b.tz_localize("Europe/London")

# now convert both to one shared zone before comparing or merging
a_utc = a_aware.tz_convert("UTC")
b_utc = b_aware.tz_convert("UTC")

print(a_utc.index[0], b_utc.index[0])
# 2026-03-10 18:00:00+00:00   2026-03-10 14:00:00+00:00
# four hours apart in real time -- exactly what "14:00 == 14:00" hid`,
    trap: `Assuming two naive timestamps that print identically are simultaneous. Pandas has no way to know otherwise -- merge_asof will happily match them as a near-exact pair, silently fabricating a same-instant relationship between prints that were actually hours apart.`,
    followUp: `What if one vendor's naive timestamps are already UTC rather than local wall-clock time? Then you'd tz_localize straight to "UTC" instead of to a local zone -- the bug being guarded against is the same either way: never assume naive timestamps are directly comparable across sources without knowing, and confirming, what zone each one is actually in.`,
  },
  {
    id: "qr-calendars-20261223-options-expiration-saturday-vs-last-trading-day",
    module: "calendars",
    title: "Standard US equity options: the OCC's official 'expiration date' field is the Saturday after the third Friday, but the actual last trading day is the Friday itself",
    difficulty: "warmup",
    question: `You're building a days-to-expiry feature for a vectorized options backtest, pulling "expiration_date" straight from a vendor feed. During expiration week, your trading-days-to-expiry count comes out one day higher than it should. The vendor's field itself is correct and matches the OCC's own records. What's going on?`,
    thinking: `Think about what the OCC's "expiration date" field actually encodes versus what you need. Standard listed US equity options settle administratively on the SATURDAY following the third Friday of the month -- a historical artifact from when the OCC needed a non-trading day set aside to process exercise and assignment paperwork. No trading happens on that Saturday at all; the LAST TRADING DAY, the one that actually matters for any price-based or trading-day-count feature, is the third Friday itself. A vendor reporting the OCC's literal administrative definition isn't wrong, it's just answering a different question than the one your feature needs. Subtracting a trading-day index from the Saturday field overcounts by exactly one trading day during expiration week, because you're measuring distance to a day the market was never open on in the first place.`,
    answer: `The OCC's formal "expiration date" is the Saturday after the third Friday, reserved purely for exercise/assignment processing -- no trading happens on it. The actual last trading day is the third Friday itself. Any trading-day-count or price-based feature should be built from the last trading day derived off your real trading calendar, never from the vendor's literal administrative expiration field, which answers a different, OCC-specific question.`,
    python: `import pandas as pd
from pandas.tseries.offsets import WeekOfMonth

month = pd.Timestamp("2026-12-01")

# third Friday of the month -- the actual LAST TRADING DAY for
# standard monthly equity options
third_friday = month + WeekOfMonth(week=2, weekday=4)
print(third_friday.date())
# 2026-12-18

# the OCC's official "expiration date" is the next day, a Saturday --
# no trading happens on it, it exists purely for settlement processing
occ_expiration = third_friday + pd.Timedelta(days=1)
print(occ_expiration.date())
# 2026-12-19

# trading-days-to-expiry must be measured against the Friday, not the
# vendor's raw "expiration_date" Saturday field
trading_days = pd.bdate_range(pd.Timestamp("2026-12-15"), third_friday)
print(len(trading_days) - 1)
# 3 -- Tue, Wed, Thu, Fri remain; counting to the Saturday field
# instead would silently claim one extra day still exists`,
    trap: `Feeding the OCC's Saturday field directly into a trading-day count or trading-calendar lookup. It's not a trading day at all, so the count comes out one day off from the Friday you actually meant, and nothing about the mistake looks obviously wrong since the Saturday field itself is a real, correctly-reported value.`,
    followUp: `What about monthly contracts rescheduled off the third Friday because it happened to be a market holiday (rare, but it happens)? The Saturday-after convention still applies relative to whatever the REALIZED last trading day becomes, not to a fixed "third Friday of month" formula -- so you still have to derive the last trading day from the actual calendar rather than hardcode the usual rule.`,
  },
  {
    id: "qr-calendars-20261224-0dte-expiration-calendar",
    module: "calendars",
    title: "0DTE options break a calendar function that assumes expiration always lands on a future trading day",
    difficulty: "hard",
    question: `Your options-analytics code has a helper, days_to_expiry(trade_date, expiry_date), that counts trading days between the two using np.busday_count and then divides vol inputs by that count. Since 0DTE (same-day expiration) contracts became common, the function occasionally throws a ZeroDivisionError or returns a weirdly negative number. What's going on, and how do you fix the function's assumption?`,
    thinking: `Walk through what busday_count actually computes: it is defined as an exclusive, half-open count of valid business days from the START date up to but not including the END date. The function was written implicitly assuming expiry is always strictly after trade_date, so days_to_expiry always comes back >= 1. A 0DTE option breaks that assumption at the root: trade_date equals expiry_date, so the count is legitimately zero, not an edge case the function mishandled -- dividing annualized vol by zero trading days is a real mathematical singularity, not a bug to patch around with try/except. The actual fix is upstream of the arithmetic: 0DTE time-to-expiry has to be measured in sub-day units (hours or minutes remaining in the session), not whole trading days, because "zero trading days left" and "six hours left before expiry" are two completely different amounts of time risk for the exact same underlying number.`,
    answer: `busday_count's exclusive definition correctly returns 0 when trade_date equals expiry_date -- that's not a bug, it's the honest answer that zero FULL trading days remain. The function's real flaw is using a days-based time-to-expiry unit at all for a contract that can expire same-day: 0DTE time value has to be measured as a fraction of the session (hours/minutes remaining until the close), not in whole trading days, since dividing by zero days is a genuine singularity, not an edge case to catch and retry.`,
    python: `import numpy as np
import pandas as pd

def time_to_expiry_years(now: pd.Timestamp, expiry_date: pd.Timestamp,
                          session_close: pd.Timestamp, trading_days_per_year: int = 252) -> float:
    # whole trading days strictly BETWEEN today and expiry (excludes both ends)
    full_days = np.busday_count(now.date(), expiry_date.date())

    if now.date() == expiry_date.date():
        # 0DTE: no whole trading days left -- measure the SAME session's
        # remaining time as a fraction of one trading day instead
        seconds_left = max((session_close - now).total_seconds(), 0.0)
        session_seconds = 6.5 * 3600  # a 6.5-hour cash equity session
        fraction_of_day = seconds_left / session_seconds
        return fraction_of_day / trading_days_per_year

    return full_days / trading_days_per_year

now = pd.Timestamp("2026-12-24 14:00")
close = pd.Timestamp("2026-12-24 16:00")
expiry = pd.Timestamp("2026-12-24")
print(time_to_expiry_years(now, expiry, close))  # small positive fraction, never a /0`,
    trap: `Wrapping the division in a try/except ZeroDivisionError and falling back to some small epsilon like 1e-6 trading days. That silently manufactures an arbitrary, unexamined number that then flows into a Black-Scholes-style vol calc -- the right fix is changing what unit you're measuring in for same-day expiry, not disguising a real zero with a fake near-zero.`,
    followUp: `How would you handle a contract that expires intraday but NOT at the close -- say a 0DTE SPX option settling off an AM print? The "remaining session" denominator isn't 6.5 hours from now to the regular close anymore; it has to be hours from now to the contract's own actual settlement cutoff, which for AM-settled index options can be the opening print, not the close at all.`,
  },
  {
    id: "qr-calendars-20261225-multi-exchange-intersection",
    module: "calendars",
    title: "Combining NYSE and LSE trading calendars for a global book: the shared trading day set is the INTERSECTION of both calendars, not the union",
    difficulty: "core",
    question: `You're building a backtest for a strategy that trades both US and UK equities together, rebalancing once a day. You take the NYSE calendar's trading days, take the LSE calendar's trading days, and union them so you don't miss a day either market was open. What's wrong with that, and what should you use instead?`,
    thinking: `Ask what a "trading day" means for a book that holds positions on both markets simultaneously: it's a day you can observe and act on BOTH legs, not a day either leg happened to be open. If you union the two calendars, you get days where, say, NYSE is open but LSE is closed for a UK bank holiday -- on that day you have a fresh US close but a stale UK close, and if your rebalance logic treats both as "today's price" it's silently mixing a real update with a leftover from the prior session. The fix is to intersect the two calendars: keep only days both exchanges were open, which shrinks your trading-day count but guarantees every row has two genuinely fresh closes. Separately, days each market was open but the other wasn't still need to be handled -- usually by holding positions unchanged and marking-to-market with the last valid price, explicitly, rather than silently rolling them into the backtest's active day count.`,
    answer: `Use the intersection of the two calendars for the days you actually rebalance on, not the union. A union includes days one exchange is closed, which means one leg's "close" is stale from the prior session even though it looks like a fresh row -- that corrupts same-day cross-asset signals and P&L attribution. Days in the union but not the intersection should still exist in the data for mark-to-market purposes, just flagged separately from genuine two-sided trading days.`,
    python: `import pandas as pd
import pandas_market_calendars as mcal

nyse_days = mcal.get_calendar("NYSE").valid_days(start_date="2026-05-01", end_date="2026-05-31")
lse_days = mcal.get_calendar("LSE").valid_days(start_date="2026-05-01", end_date="2026-05-31")

nyse_days = nyse_days.tz_localize(None)
lse_days = lse_days.tz_localize(None)

# the days you can REBALANCE both legs on -- both markets had a fresh close
rebalance_days = nyse_days.intersection(lse_days)

# UK's early May bank holiday: NYSE open, LSE closed -- in the union but
# correctly excluded from the rebalance set
union_only = nyse_days.union(lse_days).difference(rebalance_days)
print(len(rebalance_days), len(union_only))`,
    trap: `Unioning calendars "to be safe" because it feels like it loses less data. It actually introduces silent staleness instead of an honest gap -- a stale price that looks fresh is worse than a day you correctly skip, because nothing downstream flags it.`,
    followUp: `How would this generalize to a basket of five exchanges across different continents, where no two might share every holiday?`,
  },
  {
    id: "qr-calendars-20261226-custombusinessday-us-holidays",
    module: "calendars",
    title: "pd.date_range with freq='B' silently includes US market holidays like Thanksgiving as trading days -- why you need CustomBusinessDay instead",
    difficulty: "warmup",
    question: `You build a daily trading calendar with pd.date_range(start, end, freq="B") to get "business days." Your backtest then shows a trade on Thanksgiving Day and on Christmas Day, both of which the NYSE is actually closed. What's wrong with freq="B", and what should you use instead?`,
    thinking: `"B" (business day) in pandas means literally Monday through Friday -- a pure weekday filter with no notion of holidays at all. The NYSE is closed on a short, fixed list of US holidays (New Year's, MLK Day, Presidents' Day, Good Friday, Memorial Day, Juneteenth, July 4th, Labor Day, Thanksgiving, Christmas) plus occasional one-off closures, none of which "B" knows about. You need pandas' CustomBusinessDay with an explicit holiday calendar -- pandas' own USFederalHolidayCalendar is a reasonable starting point, though it's not exchange-exact, since Good Friday isn't a federal holiday but IS an NYSE closure, so even that built-in calendar needs patching for equities work. A dedicated market-calendar library that already encodes NYSE's real schedule, including half-days, is the more robust fix. The deeper habit: never assume a generic date utility matches your specific market's actual calendar -- check the asset class and exchange explicitly.`,
    answer: `freq="B" only filters to Monday through Friday; it has no concept of holidays at all, so it happily includes Thanksgiving, Christmas, and every other NYSE closure as a "trading day." Use pd.offsets.CustomBusinessDay with an explicit holiday calendar, or better, a dedicated market-calendar library that encodes the exchange's actual holiday and half-day schedule -- pandas' own USFederalHolidayCalendar is a reasonable start but isn't exchange-exact, since it's missing Good Friday, which NYSE observes but isn't a federal holiday.`,
    python: `import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from pandas.tseries.offsets import CustomBusinessDay

# freq="B" is just "weekday" -- it knows nothing about holidays
naive_days = pd.date_range("2026-11-23", "2026-11-27", freq="B")
print(naive_days)
# includes 2026-11-26, Thanksgiving Day -- NYSE is closed, this is wrong

# CustomBusinessDay plus a holiday calendar actually skips it
us_holidays = USFederalHolidayCalendar()
nyse_ish = CustomBusinessDay(calendar=us_holidays)
calendar_days = pd.date_range("2026-11-23", "2026-11-27", freq=nyse_ish)
print(calendar_days)
# 2026-11-26 is correctly excluded

# still not exchange-exact: Good Friday isn't a federal holiday but
# NYSE is closed for it -- a real backtest should add exchange-specific
# closures on top, or use a library that already encodes NYSE's calendar`,
    trap: `Assuming pandas' built-in USFederalHolidayCalendar is a complete, exchange-accurate trading calendar. It's a reasonable approximation for equities but misses exchange-specific closures like Good Friday, and it's the wrong reference entirely for calendars like bonds or futures that trade through some federal holidays equities don't.`,
    followUp: `How would you handle a day the exchange is open but closes early -- a half-day, like the day after Thanksgiving?`,
  },
];
