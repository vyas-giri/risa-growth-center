"""Attendee target model for the next CampusFest (Bengaluru), built from 2025 channel rates.

Per channel: spend -> identified people -> registrants -> confirmed -> verified visitors.
All rates come from the 2025 data (campaign_funnel_2025.csv). Assumptions are listed in ASSUMPTIONS.
"""
import json
import os
import pandas as pd

h = pd.read_csv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "campaign_funnel_2025.csv")).set_index("campaign")
h["cost_per_person"] = h.spend / h.people
h["reg_rate"] = h.registrants / h.people
h["conf_rate"] = h.confirmed / h.registrants
h["show_rate"] = h.visitors_regsrc / h.confirmed

BUDGET = 300_000           # same as the 2025 revised plan (assumption: budget unchanged)
WALKINS_2025 = 125
WAITLISTED_2025 = 88       # waitlisted registrants; none attended in 2025

# Spend plan (INR). Reserve is held back and released to winning channels after week 4.
PLAN = {
    "College Partnerships": 60_000,
    "Campus Ambassadors": 60_000,
    "Student Referrals": 35_000,
    "Community Groups": 20_000,
    "Organic Search": 15_000,
    "Paid Social": 45_000,
    "Creator Partners": 15_000,
}
SHOWUP_PROGRAM = 15_000    # WhatsApp reminders + reconfirmation + 'plan your day' brochure
RESERVE = BUDGET - sum(PLAN.values()) - SHOWUP_PROGRAM

SCENARIOS = {
    "base": dict(
        scale_cost_mult=1.30,      # people beyond 2025 volume cost 30% more (diminishing returns)
        paid_eff=1.00,             # paid channels: no efficiency gain assumed
        noshow_cut=0.15,           # show-up program removes 15% of confirmed no-shows
        waitlist_recovered=40,     # backfill freed (cancelled) slots from the waitlist
        walkins=WALKINS_2025,
        reserve_to="none",
    ),
    "stretch": dict(
        scale_cost_mult=1.15,      # Bengaluru's college density gives more headroom
        paid_eff=0.85,             # keep only early flights + retargeting (2025 Feb CPR was ~20% below avg)
        noshow_cut=0.30,
        waitlist_recovered=70,
        walkins=250,               # on-spot registration desk + nearby-campus flyering on event days
        reserve_to="College Partnerships",
    ),
}


def people_from_spend(ch, spend, sc):
    base_cost = h.loc[ch, "cost_per_person"]
    vol_2025 = h.loc[ch, "people"]
    if ch in ("Paid Social", "Creator Partners"):
        return spend / (base_cost * sc["paid_eff"])
    spend_2025 = h.loc[ch, "spend"]
    if spend <= spend_2025:
        return spend / base_cost
    return vol_2025 + (spend - spend_2025) / (base_cost * sc["scale_cost_mult"])


def run(name):
    sc = SCENARIOS[name]
    plan = dict(PLAN)
    if sc["reserve_to"] != "none":
        plan[sc["reserve_to"]] += RESERVE
    rows = []
    for ch, spend in plan.items():
        ppl = people_from_spend(ch, spend, sc)
        reg = ppl * h.loc[ch, "reg_rate"]
        conf = reg * h.loc[ch, "conf_rate"]
        show = h.loc[ch, "show_rate"]
        show_new = show + (1 - show) * sc["noshow_cut"]
        vis = conf * show_new
        rows.append(dict(channel=ch, spend=spend, people=ppl, registrants=reg, confirmed=conf,
                         show_rate_2025=show, show_rate_plan=show_new, visitors=vis,
                         cost_per_visitor=spend / vis))
    df = pd.DataFrame(rows)
    campaign_vis = df.visitors.sum()
    total = campaign_vis + sc["waitlist_recovered"] + sc["walkins"]
    spent = df.spend.sum() + SHOWUP_PROGRAM
    out = dict(
        scenario=name,
        identified_people=round(df.people.sum()),
        registrants=round(df.registrants.sum()),
        confirmed=round(df.confirmed.sum()),
        campaign_visitors=round(campaign_vis),
        waitlist_recovered=sc["waitlist_recovered"],
        walkins=sc["walkins"],
        verified_visitors=round(total),
        spend=int(spent),
        reserve_unspent=int(BUDGET - spent),
        cost_per_visitor=round(spent / total),
        daily_peak_est=round(total * 1430 / 2050),   # 2025: day-1 unique visitors / total unique
    )
    return df, out


if __name__ == "__main__":
    pd.set_option("display.width", 250)
    print(h[["spend", "people", "cost_per_person", "reg_rate", "conf_rate", "show_rate"]].round(3))
    print("\nReserve:", RESERVE)
    results = {}
    for n in SCENARIOS:
        df, out = run(n)
        print(f"\n=== {n} ===")
        print(df.round(2).to_string(index=False))
        print(json.dumps(out, indent=1, default=float))
        results[n] = dict(summary=out, channels=df.round(3).to_dict(orient="records"))
    json.dump(results, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "model_results.json"), "w"), indent=1, default=float)
