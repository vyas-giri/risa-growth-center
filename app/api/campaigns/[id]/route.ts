import { handler } from "@/lib/http";
import { updateCampaign } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const PATCH = handler(async (req: Request, { params }: { params: { id: string } }) =>
  updateCampaign(params.id, await req.json(), "user"));
