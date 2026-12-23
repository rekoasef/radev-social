import type { AiRoute } from "@radev/core";
import type { GuideDraft } from "@radev/db";
import { describe, expect, it, vi } from "vitest";
import { createAiLock } from "./ai-lock";
import { draftGuide, type GuideDraftDeps } from "./guide-draft";

const route: AiRoute = {
  task: "guide.draft",
  brandId: null,
  primary: { provider: "claude-code", model: "sonnet" },
  fallback: null,
};
const row = { id: "d1", brandId: null, work: "camera", request: "tomas más cortas" } as GuideDraft;
const usage = { model: "m", inputTokens: 100, outputTokens: 10, costUsd: 0.05, durationMs: 5 };
const answer = (result: object) => ({
  result,
  attempts: [{ result: { ...result, usage }, target: route.primary, role: "primary" }],
});
const text = (content: string) => answer({ ok: true, data: { title: "Tomas cortas", content } });

function setup(overrides: Partial<GuideDraftDeps> = {}, ...answers: object[]) {
  const generate = vi.fn();
  for (const a of answers) generate.mockResolvedValueOnce(a);
  const deps = {
    start: vi.fn(async () => row),
    finish: vi.fn(async () => {}),
    routes: async () => [route],
    router: { generate },
    lock: createAiLock(),
    log: { info: vi.fn(), warn: vi.fn() },
    ...overrides,
  } satisfies GuideDraftDeps;
  return { deps, generate };
}

describe("draftGuide", () => {
  it("does nothing on a request already closed (a repeated job)", async () => {
    const { deps, generate } = setup({ start: vi.fn(async () => undefined) });
    expect(await draftGuide(deps, { draftId: "d1" })).toBe("skipped");
    expect(generate).not.toHaveBeenCalled();
    expect(deps.finish).not.toHaveBeenCalled();
  });

  it("keeps the text and what it spent", async () => {
    const { deps, generate } = setup({}, text("- Cortá las tomas antes."));
    expect(await draftGuide(deps, { draftId: "d1" })).toBe("succeeded");
    expect(deps.finish).toHaveBeenCalledWith(
      "d1",
      { ok: true, title: "Tomas cortas", content: "- Cortá las tomas antes." },
      usage,
    );
    expect(generate.mock.calls[0]?.[1].files["pedido.txt"]).toBe("tomas más cortas");
  });

  it("asks again when it adds a number nobody wrote (rule 9)", async () => {
    const { deps, generate } = setup({}, text("- Hasta 3 segundos."), text("- Más cortas."));
    expect(await draftGuide(deps, { draftId: "d1" })).toBe("succeeded");
    expect(generate.mock.calls[1]?.[1].prompt).toContain("«3»");
    expect(deps.finish).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ content: "- Más cortas." }),
      expect.objectContaining({ inputTokens: 200 }),
    );
  });

  it("fails, without a text, when the number stays or Claude does not answer", async () => {
    const stays = setup({}, text("- Hasta 3 segundos."), text("- Hasta 3 segundos."));
    expect(await draftGuide(stays.deps, { draftId: "d1" })).toBe("failed");
    expect(stays.deps.finish).toHaveBeenCalledWith(
      "d1",
      { ok: false, error: expect.stringContaining("«3»") },
      expect.anything(),
    );
    const limit = answer({ ok: false, error: { kind: "limit", message: "Límite de Claude." } });
    const t = setup({}, limit);
    expect(await draftGuide(t.deps, { draftId: "d1" })).toBe("failed");
    expect(t.deps.finish).toHaveBeenCalledWith(
      "d1",
      { ok: false, error: "Límite de Claude." },
      usage,
    );
  });
});
