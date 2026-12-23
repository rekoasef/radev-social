import type { EditScriptRequest } from "@radev/core";
import type { Edit } from "@radev/db";
import type { ScriptPart } from "@radev/video";
import { describe, expect, it } from "vitest";
import type { AiRequest, EditAi } from "../ai";
import { createLogger } from "../logger";
import { type WriteScriptDeps, writeEditScript } from "./script";

const at = new Date("2026-12-17T12:00:00Z");
const asked = "2026-12-17T12:00:00.000Z";

const request = (over: Partial<EditScriptRequest> = {}): EditScriptRequest => ({
  status: "writing",
  at: asked,
  seconds: 30,
  note: null,
  ...over,
});

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "camera",
  brandId: "b1",
  name: "Remeras",
  brief: "Por qué nuestras remeras duran más.",
  facts: "Desde $12.500, entrega en 15 días.",
  format: "9x16",
  voiceSource: "none",
  voiceId: null,
  stage: "uploading",
  pausedAt: null,
  pauseReason: null,
  resumeAt: null,
  failure: null,
  note: null,
  scriptRequest: request(),
  publishRequest: null,
  approvedAt: null,
  originalsDeletedAt: null,
  createdAt: at,
  updatedAt: at,
  ...over,
});

const words = (n: number) => Array.from({ length: n }, () => "tela").join(" ");
// 30 s: about 75 words.
const parts = (over: { hook?: string; point?: string } = {}): ScriptPart[] => [
  { kind: "hook", text: over.hook ?? `Tu remera se arruina por esto. ${words(15)}` },
  { kind: "point", text: over.point ?? `Cuesta 12.500 y llega en 15 días. ${words(25)}` },
  { kind: "point", text: words(15) },
  { kind: "close", text: `Escribinos. ${words(12)}` },
];

type Answer = { ok: true; data: unknown } | { ok: false };

function setup(answers: Answer[], over: { edit?: Edit; current?: unknown } = {}) {
  const requests: AiRequest<unknown>[] = [];
  const calls = {
    finished: [] as Parameters<WriteScriptDeps["finish"]>[],
    rejected: [] as string[][],
  };
  const ai: EditAi = {
    run: async <T>(_edit: unknown, req: AiRequest<T>) => {
      requests.push(req as AiRequest<unknown>);
      const next = answers.shift();
      if (!next) throw new Error("no more answers");
      if (!next.ok) {
        return {
          ok: false,
          error: { kind: "provider_error", message: "Se cayó.", retryable: true },
        };
      }
      return { ok: true, data: req.schema.parse(next.data), runId: `run-${requests.length}` };
    },
    reject: async (_runId, problems) => {
      calls.rejected.push(problems);
    },
  };
  const deps: WriteScriptDeps = {
    getEdit: async () => over.edit ?? edit(),
    currentScript: async () => (over.current ? { data: over.current } : null),
    brandNotes: async () => "Hablamos de vos.",
    ai,
    finish: async (...args) => {
      calls.finished.push(args);
      return true;
    },
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, requests, calls, run: () => writeEditScript(deps, { editId: "e1", at: asked }) };
}

describe("writeEditScript", () => {
  it("writes the script with the brief, the data, the brand and the recording guides", async () => {
    const t = setup([{ ok: true, data: { parts: parts() } }]);
    expect(await t.run()).toBe("written");
    const req = t.requests[0];
    expect(req).toMatchObject({ task: "edit.script", guides: "recording" });
    expect(Object.keys(req?.files ?? {})).toEqual([
      "CLAUDE.md",
      "pedido.txt",
      "datos.txt",
      "marca.md",
    ]);
    expect(req?.prompt).toMatch(/unos 30 segundos/);
    const [id, when, outcome] = t.calls.finished[0] ?? [];
    expect([id, when]).toEqual(["e1", asked]);
    expect(outcome).toMatchObject({
      ok: true,
      generationRunId: "run-1",
      data: { seconds: 30, request: null, parts: parts() },
    });
  });

  it("changes the current script when the operator asks for something", async () => {
    const current = { seconds: 30, parts: parts(), request: null };
    const t = setup([{ ok: true, data: { parts: parts() } }], {
      edit: edit({ scriptRequest: request({ note: "Más directo" }) }),
      current,
    });
    expect(await t.run()).toBe("written");
    expect(t.requests[0]?.files["guion-actual.txt"]).toMatch(/^GANCHO:/);
    expect(t.requests[0]?.prompt).toMatch(/«Más directo»/);
    expect(t.calls.finished[0]?.[2]).toMatchObject({ data: { request: "Más directo" } });
  });

  it("asks once to correct an invented number, and fails if it insists (rule 9)", async () => {
    const invented = parts({ point: `El 80 % lo hace mal. ${words(30)}` });
    const fixed = setup([
      { ok: true, data: { parts: invented } },
      { ok: true, data: { parts: parts() } },
    ]);
    expect(await fixed.run()).toBe("written");
    expect(fixed.calls.rejected[0]?.join(" ")).toMatch(/«80»/);
    expect(fixed.requests[1]?.prompt).toMatch(/tenía estos problemas[\s\S]*«80»/);

    const stubborn = setup([
      { ok: true, data: { parts: invented } },
      { ok: true, data: { parts: invented } },
    ]);
    expect(await stubborn.run()).toBe("failed");
    expect(stubborn.calls.finished[0]?.[2]).toMatchObject({
      ok: false,
      message: expect.stringMatching(/no los corrigió:\n- Dice «80»/),
    });
  });

  it("saves a script a bit long after the correction: the operator trims it", async () => {
    const long = parts({ point: words(80) });
    const t = setup([
      { ok: true, data: { parts: long } },
      { ok: true, data: { parts: long } },
    ]);
    expect(await t.run()).toBe("written");
    expect(t.calls.rejected[0]?.join(" ")).toMatch(/palabras/);
  });

  it("tells why when the AI does not answer", async () => {
    const t = setup([{ ok: false }]);
    expect(await t.run()).toBe("failed");
    expect(t.calls.finished[0]?.[2]).toMatchObject({ ok: false, message: /Se cayó/ });
  });

  it("does nothing for an older request, one already done or an edit that is not on camera", async () => {
    for (const other of [
      edit({ scriptRequest: request({ at: "2026-12-17T11:00:00.000Z" }) }),
      edit({ scriptRequest: null }),
      edit({ scriptRequest: request({ status: "failed" }) }),
      edit({ kind: "takes" }),
    ]) {
      const t = setup([], { edit: other });
      expect(await t.run()).toBe("skipped");
      expect(t.requests).toHaveLength(0);
    }
  });
});
