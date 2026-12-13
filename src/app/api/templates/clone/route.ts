import { z } from "zod";
import {
  authorizeShareRequest,
  shareReply,
  shareFailure,
} from "@/lib/share-api";
import { cloneBuiltinTemplate } from "@/lib/templates";
import { isBuiltinTemplateId } from "@/lib/builtin-templates";

const bodySchema = z.object({
  templateId: z.string().refine(isBuiltinTemplateId, "Not a built-in template"),
});

async function readCloneJson(request: Request) {
  const type = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim();
  if (type !== "application/json") {
    return null;
  }
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const access = await authorizeShareRequest(request, true);

    const body = await readCloneJson(request);
    if (body == null) {
      return shareReply(400, { error: "Expected application/json body." });
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return shareReply(400, { error: "Invalid clone request." });
    }

    const id = await cloneBuiltinTemplate(
      access.userId,
      access.workspaceId,
      parsed.data.templateId,
    );

    return shareReply(201, { id });
  } catch (error) {
    return shareFailure(error);
  }
}