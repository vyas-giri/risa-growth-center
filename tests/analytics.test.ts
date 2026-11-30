import fs from "fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadWorkbook, DEFAULT_XLSX, ensureSchema } from "../lib/seed";
import { overview, campaignMetrics, weekly } from "../lib/analytics";
import { addSpend, addTargetVersion, updateCampaign } from "../lib/actions";
import { q } from "../lib/db";

beforeAll(async () => {
  await ensureSchema();
  await loadWorkbook(fs.readFileSync(DEFAULT_XLSX));
});

describe("cleaning rules", () => {
  it("deduplicates import-retry copies", async () => {
    const raw = await q(`SELECT (SELECT count(*) FROM checkins)::int raw, (SELECT count(*) FROM v_checkins)::int clean`);
    expect(raw[0].raw).toBeGreaterThan(raw[0].clean);
  });
});

describe("final snapshot matches the Part 1 analysis", () => {
  it("funnel totals", async () => {
    const o = await overview("2025-04-20");
    expect(o.funnel.identified_external_people).toBe(3625);
    expect(o.funnel.registered_people).toBe(2800);
    expect(o.funnel.confirmed).toBe(2500);
    expect(o.funnel.verified_visitors).toBe(2050);
    expect(o.funnel.walk_in_or_unregistered_visitors).toBe(125);
    expect(o.spend_inr).toBe(274000);
    expect(o.targets?.visitors_goal).toBe(2200);
    expect(o.targets?.budget_inr).toBe(300000);
  });
  it("campaign rows", async () => {
    const c = await campaignMetrics("2025-04-20");
    const by = Object.fromEntries(c.map((x) => [x.campaign_name, x]));
    expect(by["Paid Social"].cost_per_visitor_inr).toBe(274);
    expect(by["College Partnerships"].visitors).toBe(385);
    expect(by["Student Referrals"].cost_per_visitor_inr).toBe(69);
    expect(c.reduce((s, x) => s + x.visitors, 0)).toBe(1925);
  });
});

describe("snapshots never leak later outcomes", () => {
  it("no visitors and launch-plan targets before the event", async () => {
    const o = await overview("2025-03-01");
    expect(o.funnel.verified_visitors).toBe(0);
    expect(o.targets?.version).toBe("Attendee launch plan");
    expect(o.cost_per_visitor_inr).toBeNull();
    expect(o.projection.is_assumption).toBe(true);
  });
  it("weekly series stops at the snapshot", async () => {
    const w = await weekly("2025-02-16");
    expect(w[w.length - 1].week_start <= "2025-02-16").toBe(true);
  });
});

describe("changes to the data update analytics", () => {
  it("a manual spend entry flows into spend and cost per registration", async () => {
    const before = (await campaignMetrics("2025-04-20")).find((x) => x.campaign_id === "C02")!;
    const earlier = (await overview("2025-04-09")).spend_inr;
    await addSpend({ campaign_id: "C02", activity_date: "2025-04-10", marketing_spend_inr: 10000 });
    const after = (await campaignMetrics("2025-04-20")).find((x) => x.campaign_id === "C02")!;
    expect(after.spend_inr).toBe(before.spend_inr + 10000);
    expect((await overview("2025-04-20")).spend_inr).toBe(284000);
    // not visible in an earlier snapshot
    expect((await overview("2025-04-09")).spend_inr).toBe(earlier);
  });
  it("a new target version takes effect from its date only", async () => {
    await addTargetVersion({ effective_at: "2025-04-01", identified_external_people_goal: 4000, registration_goal: 3500, unique_external_visitors_goal: 2500, marketing_budget_inr: 320000, target_version: "Test plan" });
    expect((await overview("2025-04-20")).targets?.visitors_goal).toBe(2500);
    expect((await overview("2025-03-20")).targets?.visitors_goal).toBe(2200);
  });
  it("changing scale/stop lines changes the signal", async () => {
    await updateCampaign("C04", { scale_cpr_inr: 1, stop_cpr_inr: 2 });
    const c = (await campaignMetrics("2025-03-20")).find((x) => x.campaign_id === "C04")!;
    expect(c.signal).toBe("Stop");
    await updateCampaign("C04", { status: "paused" });
    expect((await campaignMetrics("2025-03-20")).find((x) => x.campaign_id === "C04")!.signal).toBe("Paused");
  });
});
