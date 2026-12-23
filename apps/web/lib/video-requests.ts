import type { UsageEvent } from "@radev/db";

/**
 * The notes the operator sent a documentary back to the script with, without repeats and oldest
 * first. Only the script's: neither the voice nor the render reads guides (ADR 0041).
 */
export function scriptRequests(
  events: readonly Pick<UsageEvent, "kind" | "office" | "data">[],
): string[] {
  const notes = events
    .filter((e) => e.kind === "return" && e.office === "scripting")
    .map((e) => (typeof e.data?.note === "string" ? e.data.note.trim() : ""))
    .filter((note) => note !== "");
  return [...new Set(notes)];
}
