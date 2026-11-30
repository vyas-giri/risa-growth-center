"""Load the RISA attendee dataset and apply the README's cleaning rules.

Rules applied (from the dataset's own Read me / Field guide):
- Exact repeated source IDs are import copies: dedupe on activity_id, history_id,
  event_id, interaction_id, registration_id, person_id.
- Registration status: latest full-state version per registration_id at or before
  the snapshot (end of selected day, IST).
- Verified visitor = distinct external person with an admitted + verified check-in.
- Spend = net posted ledger (negatives are vendor credits), deduped by activity_id.
"""
import os
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PATH = os.path.join(ROOT, "data", "attendee-2025.xlsx")


def load():
    x = pd.ExcelFile(PATH)
    t = {s: x.parse(s) for s in x.sheet_names}
    raw = {k: len(v) for k, v in t.items()}
    keys = {
        "Daily Marketing": "activity_id",
        "People": "person_id",
        "Interest and Engagement": "interaction_id",
        "Registrations": "registration_id",
        "Registration History": "history_id",
        "Check-ins": "event_id",
    }
    dedup = {}
    for sheet, key in keys.items():
        df = t[sheet]
        full_dupes = df.duplicated().sum()
        key_dupes = df.duplicated(subset=[key]).sum()
        t[sheet] = df.drop_duplicates(subset=[key]).reset_index(drop=True)
        dedup[sheet] = (raw[sheet], int(full_dupes), int(key_dupes), len(t[sheet]))
    return t, dedup


def snapshot(t, date):
    """Return cleaned frames filtered to end of `date` (IST, naive timestamps)."""
    cutoff = pd.Timestamp(date) + pd.Timedelta(days=1) - pd.Timedelta(microseconds=1)
    people = t["People"][t["People"]["first_seen_at"] <= cutoff]
    regs = t["Registrations"][t["Registrations"]["registered_at"] <= cutoff]
    hist = t["Registration History"][t["Registration History"]["effective_at"] <= cutoff]
    latest = (hist.sort_values("effective_at")
                  .groupby("registration_id").tail(1)
                  .set_index("registration_id")["status"])
    chk = t["Check-ins"][t["Check-ins"]["occurred_at"] <= cutoff]
    inter = t["Interest and Engagement"][t["Interest and Engagement"]["occurred_at"] <= cutoff]
    daily = t["Daily Marketing"][pd.to_datetime(t["Daily Marketing"]["activity_date"]) <= pd.Timestamp(date)]
    tg = t["Targets"][t["Targets"]["effective_at"] <= cutoff].sort_values("effective_at").tail(1)
    return dict(people=people, regs=regs, status=latest, checkins=chk,
                inter=inter, daily=daily, targets=tg, cutoff=cutoff)
