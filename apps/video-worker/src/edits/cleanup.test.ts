import type { Edit } from "@radev/db";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { cleanApprovedEdits } from "./cleanup";

const now = new Date("2026-12-20T12:00:00Z");

function setup(marked = true) {
  const removed: string[] = [];
  let asked: Date | null = null;
  const deps = {
    listDue: async (before: Date) => {
      asked = before;
      return [{ id: "e1" } as Edit];
    },
    markDeleted: async () => marked,
    list: async () => ["original", "prepared", "proxy", "voice", "music", "render"],
    remove: async (path: string) => {
      removed.push(path);
    },
    now: () => now,
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, removed, asked: () => asked };
}

describe("cleanApprovedEdits", () => {
  it("deletes everything but the final video of edits approved 7 days ago", async () => {
    const { deps, removed, asked } = setup();
    expect(await cleanApprovedEdits(deps)).toEqual(["e1"]);
    expect(asked()).toEqual(new Date("2026-12-13T12:00:00Z"));
    expect(removed).toEqual([
      "edits/e1/original",
      "edits/e1/prepared",
      "edits/e1/proxy",
      "edits/e1/voice",
      "edits/e1/music",
    ]);
  });

  it("deletes nothing of an edit reopened meanwhile", async () => {
    const { deps, removed } = setup(false);
    expect(await cleanApprovedEdits(deps)).toEqual([]);
    expect(removed).toEqual([]);
  });
});
