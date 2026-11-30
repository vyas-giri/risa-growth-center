"""What drives show-up? Engagement signals, registration timing, and channel saturation."""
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
ext_ids = set(P[P.person_type == "external"].person_id)
regs = s["regs"][s["regs"].person_id.isin(ext_ids)].copy()
regs["status"] = regs.registration_id.map(s["status"])
chk = s["checkins"]
ver = chk[(chk.result == "admitted") & (chk.verification == "verified") & chk.person_id.isin(ext_ids)]
visitors = set(ver.person_id)
conf = regs[regs.status == "confirmed"].copy()
conf["attended"] = conf.person_id.isin(visitors)

# 1. Engagement signals among confirmed registrants
I = s["inter"]
for ev in ["nurture_email_sent", "nurture_email_opened", "nurture_email_clicked", "brochure_download",
           "event_question_submitted", "opted_out"]:
    ids = set(I[I.event_type == ev].person_id)
    has = conf.person_id.isin(ids)
    print(f"{ev:26s} confirmed with={has.sum():5d} show-up with={conf[has].attended.mean():.3f} without={conf[~has].attended.mean():.3f}")

# 2. Registration timing
conf["weeks_before"] = ((pd.Timestamp("2025-04-12") - conf.registered_at).dt.days // 7)
print(conf.groupby(pd.cut(conf.weeks_before, [-1, 1, 3, 5, 8, 20])).attended.agg(["size", "mean"]).round(3))

# 3. Weekly registrations and spend by campaign (saturation check)
regs["week"] = regs.registered_at.dt.to_period("W")
d = s["daily"].copy()
d["week"] = pd.to_datetime(d.activity_date).dt.to_period("W")
w = (regs.groupby(["campaign_name", "week"]).size().rename("regs").to_frame()
     .join(d.groupby(["campaign_name", "week"]).marketing_spend_inr.sum().rename("spend"), how="outer").fillna(0))
w["cpr"] = (w.spend / w.regs.where(w.regs > 0)).round(0)
for c in ["Paid Social", "Creator Partners", "Campus Ambassadors", "College Partnerships", "Student Referrals"]:
    print("\n", c); print(w.loc[c].T.to_string())

# 4. Day-level attendance
ver = ver.assign(day=ver.occurred_at.dt.date)
print(ver.groupby("day").person_id.nunique())
print("visitors both days:", (ver.groupby("person_id").day.nunique() == 2).sum())

# 5. Opt-outs by campaign context
print(I[I.event_type == "opted_out"].campaign_name.value_counts())
print(I[I.event_type == "nurture_email_sent"].campaign_name.value_counts())

# 6. Denied / pending check-ins
bad = chk[chk.result != "admitted"]
print("denied/pending people:", bad.person_id.nunique(), "of which later verified:", len(set(bad.person_id) & visitors))

# 7. Interested-but-unregistered pool (L- ids)
L = P[(P.person_type == "external") & ~P.person_id.isin(set(regs.person_id))]
print("identified external without registration:", len(L), "attended anyway:", len(set(L.person_id) & visitors))
print(L.first_touch_source.value_counts())
