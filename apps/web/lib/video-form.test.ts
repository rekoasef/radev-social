import { describe, expect, it } from "vitest";
import { newVideoSchema } from "./video-form";

const voiceId = "3f1c2b9a-1111-4222-8333-444455556666";
const valid = { topic: "El apagón de Nueva York de 1977", brandId: "", voiceId, form: "" };

describe("newVideoSchema", () => {
  it("accepts a topic without a brand and trims it", () => {
    const r = newVideoSchema.parse({ ...valid, topic: `  ${valid.topic}  ` });
    expect(r).toEqual({ ...valid, length: "short", formats: "9x16" });
  });

  it("is short unless told otherwise, and only short or long (ADR 0034)", () => {
    expect(newVideoSchema.parse({ ...valid, length: "long" }).length).toBe("long");
    expect(newVideoSchema.safeParse({ ...valid, length: "medio" }).success).toBe(false);
  });

  it("is only a Short unless told otherwise, and only the three choices (ADR 0039)", () => {
    expect(newVideoSchema.parse(valid).formats).toBe("9x16");
    expect(newVideoSchema.parse({ ...valid, formats: "16x9" }).formats).toBe("16x9");
    expect(newVideoSchema.parse({ ...valid, formats: "both" }).formats).toBe("both");
    expect(newVideoSchema.safeParse({ ...valid, formats: "4x5" }).success).toBe(false);
  });

  it("takes an editing style, or none for the rotation (ADR 0040)", () => {
    expect(newVideoSchema.parse(valid).style).toBeUndefined();
    expect(newVideoSchema.parse({ ...valid, style: "noticiero" }).style).toBe("noticiero");
    expect(newVideoSchema.safeParse({ ...valid, style: "vaporwave" }).success).toBe(false);
  });

  it("takes a form of telling it, or none for automatic", () => {
    expect(newVideoSchema.parse({ ...valid, form: "misterio" }).form).toBe("misterio");
    expect(newVideoSchema.safeParse({ ...valid, form: "novela" }).success).toBe(false);
  });

  it("rejects a topic that is too short and a missing voice", () => {
    expect(newVideoSchema.safeParse({ ...valid, topic: "apagón" }).success).toBe(false);
    expect(newVideoSchema.safeParse({ ...valid, voiceId: "" }).success).toBe(false);
  });
});
