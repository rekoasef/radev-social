import { House } from "lucide-react";
import { describe, expect, it } from "vitest";
import {
  currentSection,
  type PanelSection,
  panelSpaces,
  sharedSections,
  spaceOf,
} from "./sections";

const carousels = panelSpaces.find((space) => space.id === "carousels");
const studio = panelSpaces.find((space) => space.id === "studio");

describe("spaceOf", () => {
  it("puts the carousel pages in Carruseles", () => {
    for (const path of ["/", "/review", "/posts/RA-12", "/ideas", "/calendar", "/metrics/leads"]) {
      expect(spaceOf(path)?.id, path).toBe("carousels");
    }
  });

  it("puts videos and editing your material in Estudio", () => {
    for (const path of [
      "/videos",
      "/videos/new",
      "/videos/offices/script",
      "/edits",
      "/edits/x1",
    ]) {
      expect(spaceOf(path)?.id, path).toBe("studio");
    }
  });

  it("leaves brands and settings to both spaces", () => {
    for (const path of ["/brands", "/brands/radev", "/settings", "/settings/jobs"]) {
      expect(spaceOf(path), path).toBeUndefined();
    }
  });

  it("does not take a path that only starts with the same letters", () => {
    expect(spaceOf("/postsx")).toBeUndefined();
    expect(spaceOf("/videos-old")).toBeUndefined();
  });
});

describe("currentSection", () => {
  it("only matches Inicio on the home page", () => {
    expect(currentSection(carousels?.sections ?? [], "/")?.label).toBe("Inicio");
    expect(currentSection(carousels?.sections ?? [], "/posts/new")?.label).toBe("Posts");
  });

  it("finds the section of a nested studio page", () => {
    expect(currentSection(studio?.sections ?? [], "/videos/offices/voice")?.label).toBe("Videos");
    expect(currentSection(studio?.sections ?? [], "/edits/new")?.label).toBe("Editar mi material");
  });

  it("finds the shared section", () => {
    expect(currentSection(sharedSections, "/settings/jobs")?.label).toBe("Ajustes");
  });

  it("picks the longest match when sections nest", () => {
    const nested: PanelSection[] = [
      { label: "A", short: "A", icon: House, href: "/a" },
      { label: "B", short: "B", icon: House, href: "/a/b" },
    ];
    expect(currentSection(nested, "/a/b/c")?.label).toBe("B");
    expect(currentSection(nested, "/a/c")?.label).toBe("A");
  });
});
