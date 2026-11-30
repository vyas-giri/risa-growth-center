"""Historical CampusFest 2025 funnel, overall and by campaign, at the final snapshot."""
import os
import sys
import pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from load import load, snapshot

pd.set_option("display.width", 250)
pd.set_option("display.max_columns", 30)

t, _ = load()
s = snapshot(t, "2025-04-20")
P = s["people"]
ext = P[P.person_type == "external"]
ext_ids = set(ext.person_id)

regs = s["regs"][s["regs"].person_id.isin(ext_ids)]
regs = regs.assign(status=regs.registration_id.map(s["status"]))
chk = s["checkins"]
ver = chk[(chk.result == "admitted") & (chk.verification == "verified") & chk.person_id.isin(ext_ids)]
visitors = set(ver.person_id)

print("Targets (latest):")
print(s["targets"].to_string(index=False))
print()
print("Identified external people:", len(ext_ids))
print("External people with a registration:", regs.person_id.nunique())
print("Registrations by latest status:", regs.status.value_counts().to_dict())
print("Verified external visitors:", len(visitors))
reg_people = set(regs.person_id)
print("  of which registered:", len(visitors & reg_people), " walk-ins/unregistered:", len(visitors - reg_people))
conf = set(regs[regs.status == "confirmed"].person_id)
print("  confirmed registrants:", len(conf), " confirmed who attended:", len(conf & visitors),
      f"({len(conf & visitors)/len(conf):.1%})")
for st in ["cancelled", "waitlisted"]:
    ids = set(regs[regs.status == st].person_id)
    print(f"  {st}: {len(ids)}, attended {len(ids & visitors)}")
print("Total net spend:", int(s["daily"].marketing_spend_inr.sum()))
print()

# Per campaign (first-touch attribution for people/visitors; registration source for regs)
first = ext.set_index("person_id").first_campaign_id
rows = []
d = s["daily"]
for cid, cname in t["Campaigns"][["campaign_id", "campaign_name"]].values:
    ppl = set(ext[ext.first_campaign_id == cid].person_id)
    r = regs[regs.campaign_id == cid]
    rp = set(r.person_id)
    cp = set(r[r.status == "confirmed"].person_id)
    vis_first = {p for p in visitors if first.get(p) == cid}
    vis_reg = rp & visitors
    dd = d[d.campaign_id == cid]
    spend = dd.marketing_spend_inr.sum()
    rows.append(dict(campaign=cname, impressions=int(dd.impressions.sum()), clicks=int(dd.clicks.sum()),
                     sessions=int(dd.landing_page_sessions.sum()), people=len(ppl), registrants=len(rp),
                     confirmed=len(cp), visitors_regsrc=len(vis_reg), visitors_first=len(vis_first),
                     spend=int(spend)))
df = pd.DataFrame(rows)
df["reg_rate_of_people"] = (df.registrants / df.people).round(3)
df["showup_of_registrants"] = (df.visitors_regsrc / df.registrants).round(3)
df["visit_of_people"] = (df.visitors_first / df.people).round(3)
df["cost_per_reg"] = (df.spend / df.registrants).round(0)
df["cost_per_visitor"] = (df.spend / df.visitors_regsrc).round(0)
print(df.to_string(index=False))
tot = df[["people", "registrants", "confirmed", "visitors_regsrc", "visitors_first", "spend"]].sum()
print("TOTAL", tot.to_dict())
df.to_csv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "campaign_funnel_2025.csv"), index=False)

# Agreement between first-touch campaign and registration source
m = regs.assign(first=regs.person_id.map(first))
print("\nreg source == first-touch campaign:", (m.first == m.campaign_id).mean().round(3))

# Spend over time vs budget
d2 = d.assign(month=pd.to_datetime(d.activity_date).dt.to_period("M"))
print(d2.groupby(["month", "campaign_name"]).marketing_spend_inr.sum().unstack().fillna(0).astype(int))
print("negative spend rows:", (d.marketing_spend_inr < 0).sum(), d[d.marketing_spend_inr < 0][["campaign_name","activity_date","marketing_spend_inr","platform"]].to_string())
