/** Rule-based diagnosis: what's working, what isn't, where the funnel leaks, and suggested moves. */
import type { CampaignRow } from "./analytics";

export interface Insight {
  kind: "good" | "bad" | "watch";
  title: string;
  detail: string;
  campaign_id?: string;
  suggested_task?: { title: string; campaign_id?: string; priority: "high" | "medium" | "low"; reason: string };
}

export function diagnose(ov: any, camps: CampaignRow[]): Insight[] {
  const out: Insight[] = [];
  const active = camps.filter((c) => c.registered > 0 || c.spend_inr > 0);
  if (!active.length) return [{ kind: "watch", title: "No campaign activity yet", detail: "Nothing has been spent or registered by this date." }];

  // Signals from thresholds
  for (const c of camps.filter((x) => x.signal === "Stop")) {
    out.push({
      kind: "bad",
      title: `${c.campaign_name} crossed its stop line`,
      detail: c.signal_reason,
      campaign_id: c.campaign_id,
      suggested_task: {
        title: `Pause or rework ${c.campaign_name} (last-14-day ₹${c.last14_cost_per_registration_inr ?? "—"} per registration)`,
        campaign_id: c.campaign_id,
        priority: "high",
        reason: c.signal_reason,
      },
    });
  }
  const scale = camps.filter((x) => x.signal === "Scale").sort((a, b) => (a.last14_cost_per_registration_inr ?? 0) - (b.last14_cost_per_registration_inr ?? 0));
  for (const c of scale.slice(0, 2)) {
    out.push({
      kind: "good",
      title: `${c.campaign_name} is beating its scale line`,
      detail: c.signal_reason,
      campaign_id: c.campaign_id,
      suggested_task: {
        title: `Add budget to ${c.campaign_name} while it stays at or under ₹${c.scale_cpr_inr} per registration`,
        campaign_id: c.campaign_id,
        priority: "medium",
        reason: c.signal_reason,
      },
    });
  }

  // Spend vs registrations share (efficiency gap)
  for (const c of active) {
    if ((c.share_of_spend_pct ?? 0) - (c.share_of_registrations_pct ?? 0) >= 10) {
      out.push({
        kind: "bad",
        title: `${c.campaign_name} takes ${c.share_of_spend_pct}% of spend for ${c.share_of_registrations_pct}% of registrations`,
        detail: `Cost per registration ₹${c.cost_per_registration_inr} to date.`,
        campaign_id: c.campaign_id,
      });
    }
  }

  // Funnel leaks
  const worstConv = [...active].filter((c) => c.identified >= 30).sort((a, b) => (a.identified_to_registered_pct ?? 100) - (b.identified_to_registered_pct ?? 100))[0];
  if (worstConv && (worstConv.identified_to_registered_pct ?? 100) < (ov.conversion_pct.identified_to_registered ?? 0) - 5) {
    out.push({
      kind: "watch",
      title: `Biggest leak: ${worstConv.campaign_name} converts ${worstConv.identified_to_registered_pct}% of identified people to registrations`,
      detail: `Event average is ${ov.conversion_pct.identified_to_registered}%.`,
      campaign_id: worstConv.campaign_id,
    });
  }
  const cancel = [...active].filter((c) => c.registered >= 30).map((c) => ({ c, rate: (c.cancelled / c.registered) * 100 })).sort((a, b) => b.rate - a.rate)[0];
  if (cancel && cancel.rate >= 8) {
    out.push({
      kind: "watch",
      title: `${cancel.c.campaign_name}: ${Math.round(cancel.rate)}% of registrations cancelled`,
      detail: `${cancel.c.cancelled} of ${cancel.c.registered}. Refill freed slots from the waitlist (${ov.funnel.waitlisted} waitlisted overall).`,
      campaign_id: cancel.c.campaign_id,
    });
  }
  if (ov.phase !== "pre_event") {
    const lowShow = [...active].filter((c) => c.registered >= 30 && c.showup_pct != null).sort((a, b) => (a.showup_pct ?? 0) - (b.showup_pct ?? 0))[0];
    if (lowShow)
      out.push({
        kind: "watch",
        title: `Lowest show-up: ${lowShow.campaign_name} at ${lowShow.showup_pct}%`,
        detail: `Cost per verified visitor ₹${lowShow.cost_per_visitor_inr}.`,
        campaign_id: lowShow.campaign_id,
      });
  }

  // Targets and budget pacing
  const t = ov.targets;
  if (t) {
    if (t.budget_used_pct != null && t.budget_used_pct > 100)
      out.push({ kind: "bad", title: `Over budget: ${t.budget_used_pct}% of ₹${t.budget_inr} used`, detail: `Spend ₹${ov.spend_inr}.` });
    if (ov.phase === "pre_event" && ov.projection?.projected_visitors != null && ov.projection.projected_visitors < t.visitors_goal) {
      out.push({
        kind: "bad",
        title: `Projected ${ov.projection.projected_visitors} visitors vs goal ${t.visitors_goal}`,
        detail: `Assumption-based projection (${ov.projection.days_to_event} days to go, ${ov.projection.registrations_per_day_last_14} registrations/day recently).`,
        suggested_task: {
          title: `Close the visitor gap: move budget to Scale channels`,
          priority: "high",
          reason: `Projection ${ov.projection.projected_visitors} vs goal ${t.visitors_goal} as of ${ov.as_of}.`,
        },
      });
    }
  }
  return out;
}
