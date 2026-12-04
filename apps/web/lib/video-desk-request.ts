import { getVideo } from "@radev/db";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireOperator } from "@/lib/session";

// The uploads of the script desk (the operator's recording, ADR 0033; an image made with AI, ADR
// 0036) go through routes, not Server Actions: files are bigger than an action takes.

export const refused = (message: string, status = 400) => Response.json({ message }, { status });

/** The video, only while it waits at the script desk and only for a request from this panel. */
export async function deskVideo(request: Request, id: string) {
  await requireOperator();
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || new URL(origin).host !== host) return refused("Pedido de otro sitio.", 403);
  const parsed = z.uuid().safeParse(id);
  const video = parsed.success ? await getVideo(db, parsed.data) : null;
  if (video?.stage !== "script_review") {
    return refused("El video ya no está esperando tu aprobación del guion.", 409);
  }
  return video;
}
