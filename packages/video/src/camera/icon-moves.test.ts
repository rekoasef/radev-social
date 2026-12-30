import { describe, expect, it } from "vitest";
import { GRAPHIC_ICONS } from "./graphic-icons";
import { ICON_DRAW_FRAMES, iconPose } from "./icon-moves";

describe("the icons of the panel (ADR 0054)", () => {
  it("are drawn line by line, and then whole", () => {
    expect(iconPose("sun", 0, true).dash).toEqual({ array: 80, offset: 80 });
    const half = iconPose("sun", ICON_DRAW_FRAMES / 2, true).dash;
    expect(half?.offset).toBeGreaterThan(0);
    expect(half?.offset).toBeLessThan(40);
    expect(iconPose("sun", ICON_DRAW_FRAMES, true).dash).toBeNull();
  });

  it("all of them move while named, little and without jumps, and are quiet otherwise", () => {
    for (const icon of GRAPHIC_ICONS) {
      const poses = Array.from({ length: 240 }, (_, i) => iconPose(icon, i, true));
      expect(poses.some((p) => p.x || p.y || p.rotate || p.scale !== 1)).toBe(true);
      for (const [i, pose] of poses.entries()) {
        expect(Math.abs(pose.x) + Math.abs(pose.y)).toBeLessThan(0.1);
        expect(Math.abs(pose.scale - 1)).toBeLessThan(0.15);
        const before = poses[i - 1] ?? pose;
        expect(Math.abs(pose.rotate - before.rotate)).toBeLessThan(11);
        expect(Math.abs(pose.scale - before.scale)).toBeLessThan(0.08);
      }
      const { dash, ...quiet } = iconPose(icon, 100, false);
      expect({ dash, ...quiet }).toEqual({ dash: null, x: 0, y: 0, rotate: 0, scale: 1 });
    }
  });
});
