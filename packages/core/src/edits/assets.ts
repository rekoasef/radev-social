import { EDIT_SCENE_ASSET_KINDS, type EditAssetKind } from "./constants";

// The short name of each uploaded file: the plan and the AI refer to them by it ("v2", "f1"),
// never by the file name, which can be long, repeated or say nothing.

const PREFIX = {
  video: "v",
  photo: "f",
  logo: "logo",
  music: "m",
  voice: "a",
} as const satisfies Record<EditAssetKind, string>;

/** The next free name for a file of `kind`, given the names already taken in the edit. */
export function nextAssetRef(kind: EditAssetKind, taken: readonly string[]): string {
  const prefix = PREFIX[kind];
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const ref = `${prefix}${n}`;
    if (!used.has(ref)) return ref;
  }
}

/** Whether a file of `kind` can be shown in a scene (videos and photos). */
export const isSceneAssetKind = (kind: EditAssetKind): boolean =>
  (EDIT_SCENE_ASSET_KINDS as readonly EditAssetKind[]).includes(kind);
