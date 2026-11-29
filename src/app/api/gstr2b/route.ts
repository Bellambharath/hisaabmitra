import { handle, HttpError, snapshot, workspaceId } from "@/lib/api";
import { parseGstr2b } from "@/lib/gstr2b";
import { getStore } from "@/lib/store";

/** Upload the GSTR-2B JSON downloaded from the GST portal. */
export async function POST(request: Request) {
  return handle(async () => {
    const id = workspaceId(request);
    const body = await request.json().catch(() => null);
    if (!body) throw new HttpError(400, "Send the GSTR-2B JSON file contents.");
    let parsed;
    try {
      parsed = parseGstr2b(body);
    } catch (err) {
      throw new HttpError(422, err instanceof Error ? err.message : "Could not read this GSTR-2B file.");
    }
    await getStore().setGstr2b(id, parsed);
    return snapshot(id);
  });
}
