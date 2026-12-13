import { z } from "zod";
import {
  authorizeShareRequest,
  shareReply,
  shareFailure,
} from "@/lib/share-api";
import { createLandingDesign } from "@/lib/landing-designs";

const bodySchema = z.discriminatedUnion("designType", [
  z.object({
    designType: z.literal("theme"),
    name: z.string().trim().min(1).max(100),
    themeId: z.string().uuid(),
    logoImageId: z.string().uuid().optional(),
  }).strict(),
  z.object({
    designType: z.literal("custom"),
    name: z.string().trim().min(1).max(100),
    templateId: z.string().uuid(),
    logoImageId: z.string().uuid().optional(),
  }).strict(),
]);

export async function POST(request: Request) {
  try {
    const access = await authorizeShareRequest(request, true);

    let body: unknown;
    try { body = await request.json(); }
    catch { return shareReply(400, { error: "Invalid JSON." }); }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return shareReply(400, { error: "Invalid design request." });
    }

    const { id } = await createLandingDesign({
      workspaceId: access.workspaceId,
      userId: access.userId,
      ...parsed.data,
    });

    return shareReply(201, { id });
  } catch (error) {
    return shareFailure(error);
  }
}