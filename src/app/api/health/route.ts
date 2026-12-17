import { pingDatabase } from "@/server/db/client";

export const dynamic = "force-dynamic";

/** Redis is left out on purpose: the web app keeps working without it. */
export async function GET() {
  try {
    await pingDatabase();
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
