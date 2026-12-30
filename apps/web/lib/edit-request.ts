import "server-only";
import { isOperator, takesFiles } from "@radev/core";
import { type Edit, getEdit } from "@radev/db";
import { z } from "zod";
import { allowedEmails, auth } from "@/lib/auth";
import { db } from "@/lib/db";

// The upload of an edit's material, in parts (ADR 0037). Routes, not Server Actions: an action
// takes 6 MB and a phone video is hundreds. Every part is a request of 8 MB at most.

export const refused = (message: string, status = 400) => Response.json({ message }, { status });

/** Whether the request comes from the operator's session (no redirect: these are fetch calls). */
export async function isOperatorRequest(request: Request): Promise<boolean> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session !== null && isOperator(session.user, allowedEmails);
}

export const NOT_TAKING = "La edición ya no está recibiendo material.";

/** The edit, only while it takes material and only for a request from this panel. */
export async function uploadingEdit(request: Request, id: string): Promise<Edit | Response> {
  if (!(await isOperatorRequest(request))) return refused("Tu sesión venció: volvé a entrar.", 401);
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || new URL(origin).host !== host) return refused("Pedido de otro sitio.", 403);
  const parsed = z.uuid().safeParse(id);
  const edit = parsed.success ? await getEdit(db, parsed.data) : null;
  if (!edit) return refused("Esa edición no existe.", 404);
  if (!takesFiles(edit, null)) return refused(NOT_TAKING, 409);
  return edit;
}
