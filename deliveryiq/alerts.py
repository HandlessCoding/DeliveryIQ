"""Point-in-time alert features and chronological replay evaluation."""
from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from itertools import product
from statistics import median
import random

TRAIN = (date(2017, 4, 1), date(2017, 12, 31))
HOLDOUT = (date(2018, 1, 1), date(2018, 8, 31))
MIN_DUE = 80
MIN_REFERENCE_DUE = 240
BASELINE_LAGS = (7, 14, 21, 28)
COOLDOWN = 7
WEEKLY_ALERT_BUDGET = 4.0


@dataclass(frozen=True)
class Feature:
    day: date
    state: str
    due: int
    overdue: int
    pre: int
    post: int
    ref_due: int
    ref_overdue: int
    ref_pre: int
    ref_post: int
    ref_weeks: int

    @property
    def rate(self):
        return self.overdue / self.due

    @property
    def baseline(self):
        return self.ref_overdue / self.ref_due if self.ref_due else None

    @property
    def excess(self):
        return None if self.baseline is None else self.overdue - self.due * self.baseline

    @property
    def comparable(self):
        return self.due >= MIN_DUE and self.ref_due >= MIN_REFERENCE_DUE and self.ref_weeks == 4


def features(rows):
    index = {(day,state):(due,overdue,pre,post) for day,state,due,overdue,pre,post in rows}
    if len(index) != len(rows):
        raise ValueError("Duplicate day/state snapshot.")
    all_features = []
    for (day,state),v in sorted(index.items()):
        refs = [index.get((day - timedelta(days=lag),state)) for lag in BASELINE_LAGS]
        sums = tuple(sum(r[i] for r in refs if r is not None) for i in range(4))
        all_features.append(Feature(day,state,*v,*sums,sum(r is not None for r in refs)))
    return all_features


@dataclass(frozen=True)
class Rule:
    method: str
    threshold: float
    min_excess: int = 0

    def flags(self,f):
        if not f.comparable:
            return False
        if self.method == "fixed":
            return f.rate >= self.threshold
        if self.method != "relative":
            raise ValueError(self.method)
        return f.rate - f.baseline >= self.threshold and f.excess >= self.min_excess


def notifications(all_features, rule):
    last = {}
    for f in all_features:
        if not rule.flags(f):
            continue
        if f.state in last and (f.day-last[f.state]).days < COOLDOWN:
            continue
        last[f.state] = f.day
        yield f


SHAPES = {
    "sharp": (0.11,0.10,0.07,0.03,0),
    "gradual": (0.02,0.04,0.07,0.09,0.09),
    "short": (0.07,0.06,0.02,0,0),
}


def scenarios(all_features, span, seed):
    rng = random.Random(seed)
    by_day = defaultdict(list)
    lookup = {(f.day,f.state):f for f in all_features}
    for f in all_features:
        by_day[f.day].append(f)
    start,end = span
    day = start + timedelta(days=6)
    while day <= end - timedelta(days=4):
        eligible = []
        for base in by_day[day]:
            chain = [lookup.get((day+timedelta(days=n),base.state)) for n in range(5)]
            if all(f and f.comparable and f.due>=125 and f.due-f.overdue>=20 for f in chain):
                eligible.append(chain)
        if eligible:
            chain = rng.choice(eligible)
            shape = list(SHAPES)[rng.randrange(len(SHAPES))]
            yield day,chain[0].state,shape,chain
        day += timedelta(days=13)


def compare_rules(all_features, planted, span, rule):
    events = list(notifications(all_features, rule))
    lo,hi=span
    count=sum(lo <= f.day <= hi for f in events)
    by_state=defaultdict(list)
    for f in events:
        by_state[f.state].append(f.day)
    detected, delays, records = 0, [], []
    for first,state,shape,chain in planted:
        original=by_state[state]
        deadline=first+timedelta(days=4)
        clean=next((d for d in original if first<=d<=deadline), None)
        prev=next((d for d in reversed(original) if d<first), None)
        observed=None
        for i,f in enumerate(chain):
            # Synthetic aggregate overlay only. Prior reference windows end
            # at least seven days earlier, so they do not see this incident.
            added=min(f.due-f.overdue,round(f.due*SHAPES[shape][i]))
            counterfactual=Feature(f.day,f.state,f.due,f.overdue+added,f.pre,f.post+added,
                                   f.ref_due,f.ref_overdue,f.ref_pre,f.ref_post,f.ref_weeks)
            if rule.flags(counterfactual) and (prev is None or (f.day-prev).days>=COOLDOWN):
                observed=f.day
                break
        # Credit only a new or earlier alert, not an alert already present
        # at the same time in the unmodified historical benchmark.
        credited=observed is not None and (clean is None or observed<clean)
        delay=(observed-first).days if credited else None
        if credited:
            detected+=1
            delays.append(delay)
        records.append({"start":str(first),"state":state,"shape":shape,"detected":credited,
                        "days_to_alert":delay,"clean_alert":str(clean) if clean else None})
    weeks=((hi-lo).days+1)/7
    return {"rule":asdict(rule),"historical_notifications":count,
            "notifications_per_week":round(count/weeks,2),
            "planted":len(planted),"detected":detected,
            "median_days_to_alert":median(delays) if delays else None,"scenarios":records}


def fit_and_evaluate(all_features):
    train=list(scenarios(all_features, TRAIN, 2518))
    test=list(scenarios(all_features, HOLDOUT, 1455))
    if not train or not test:
        raise ValueError("Training and holdout replay must both contain eligible synthetic scenarios.")
    grids={
        "relative":[Rule("relative",t,e) for t,e in product((0.025,0.04,0.055,0.07,0.09,0.12,0.18,0.30),(8,12,18,25,40))],
        "fixed":[Rule("fixed",t) for t in (0.08,0.10,0.12,0.14,0.16,0.20,0.24,0.30,0.40,0.60)],
    }
    output={}
    for method,rules in grids.items():
        trials=[(rule,compare_rules(all_features,train,TRAIN,rule)) for rule in rules]
        calendar_weeks=((TRAIN[1]-TRAIN[0]).days+1)/7
        allowed=[(rule,r) for rule,r in trials
                 if r["historical_notifications"] <= WEEKLY_ALERT_BUDGET * calendar_weeks]
        if not allowed:
            raise ValueError(f"No {method} candidate fit the training notification budget.")
        choose=lambda trial: (-trial[1]["detected"],trial[1]["historical_notifications"],
                              trial[1]["median_days_to_alert"] if trial[1]["median_days_to_alert"] is not None else 99,
                              trial[0].threshold,trial[0].min_excess)
        rule,trained=min(allowed,key=choose)
        output[method]={"train":trained,"holdout":compare_rules(all_features,test,HOLDOUT,rule)}
    return output


def stage_note(f):
    if not f.overdue or not f.ref_due or not f.comparable or f.excess <= 0:
        return "Not enough comparable evidence for a stage breakdown."
    pre=f.pre-f.due*f.ref_pre/f.ref_due
    post=f.post-f.due*f.ref_post/f.ref_due
    positive=max(pre,0)+max(post,0)
    if pre>=4 and pre/max(positive,1)>=0.60:
        return "Most positive excess is before recorded handoff. Check seller dispatch and missing handoff scans."
    if post>=4 and post/max(positive,1)>=0.60:
        return "Most positive excess is after recorded handoff. Check routes, scan completeness, and delivery attempts."
    return "Excess is spread across stages. Check both dispatch and in-transit records."
