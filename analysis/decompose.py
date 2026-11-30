"""Split the gain over 2025 (2,050 verified visitors) into the five bets."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pandas as pd
from model import run, h, SCENARIOS, PLAN, SHOWUP_PROGRAM, RESERVE

out = {}
for n in SCENARIOS:
    df, s = run(n)
    df = df.set_index("channel")
    vol = df.confirmed * df.show_rate_2025 - h.loc[df.index, "visitors_regsrc"]   # volume effect at 2025 show-up
    show = df.visitors - df.confirmed * df.show_rate_2025                         # show-up program effect
    sc = SCENARIOS[n]
    bets = {
        "College partnerships": vol["College Partnerships"],
        "Show-up engine": show.sum() + sc["waitlist_recovered"] + (sc["walkins"] - 125),
        "Referral loop": vol["Student Referrals"],
        "Ambassador pay-per-attendee": vol["Campus Ambassadors"],
        "Paid cut to retargeting": vol["Paid Social"] + vol["Creator Partners"],
        "Organic + community (maintain)": vol["Organic Search"] + vol["Community Groups"],
    }
    spend_delta = {
        "College partnerships": df.spend["College Partnerships"] - 31000,
        "Show-up engine": SHOWUP_PROGRAM,
        "Referral loop": df.spend["Student Referrals"] - 19000,
        "Ambassador pay-per-attendee": df.spend["Campus Ambassadors"] - 42000,
        "Paid cut to retargeting": df.spend["Paid Social"] + df.spend["Creator Partners"] - 152000,
        "Organic + community (maintain)": df.spend["Organic Search"] + df.spend["Community Groups"] - 30000,
    }
    tot = sum(bets.values())
    print(f"\n{n}: total gain {tot:.0f} -> {2050+tot:.0f} (model {s['verified_visitors']})")
    for k in bets:
        print(f"  {k:32s} {bets[k]:+7.0f} visitors   spend delta {spend_delta[k]:+8.0f}")
    out[n] = {k: dict(visitors=round(bets[k]), spend_delta=int(spend_delta[k])) for k in bets}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "bet_contributions.json"), "w"), indent=1)
