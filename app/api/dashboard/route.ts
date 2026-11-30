import { handler, asOfFrom } from "@/lib/http";
import { overview, campaignMetrics, weekly } from "@/lib/analytics";
import { diagnose } from "@/lib/insights";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = handler(async (req: Request) => {
  const asOf = asOfFrom(req);
  const campaign = new URL(req.url).searchParams.get("campaign_id");
  const [ov, camps, wk] = await Promise.all([overview(asOf), campaignMetrics(asOf), weekly(asOf, campaign)]);
  return { overview: ov, campaigns: camps, weekly: wk, insights: diagnose(ov, camps) };
});
