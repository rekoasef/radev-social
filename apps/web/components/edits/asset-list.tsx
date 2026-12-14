import { formatBytes } from "@radev/core";
import type { EditAsset } from "@radev/db";
import { clock, proxyPath } from "@radev/video";
import { DeleteAssetButton } from "@/components/edits/edit-controls";

// The material of an edit with its short name (the one the cut uses), what the worker measured and
// its copy: a prepared video plays here (the editor's light copy), so the operator sees the colors
// as they will come out.

const KIND_LABELS = {
  video: "Video",
  photo: "Foto",
  logo: "Logo",
  music: "Música",
  voice: "Tu voz",
} as const satisfies Record<EditAsset["kind"], string>;

const media = (path: string) => `/media/${path}`;

function poster(asset: EditAsset): string | undefined {
  const frames = asset.frames ?? [];
  const middle = frames[Math.floor(frames.length / 2)];
  return middle ? media(middle.file) : undefined;
}

export function AssetList({ assets, deletable }: { assets: EditAsset[]; deletable: boolean }) {
  if (assets.length === 0) {
    return <p className="text-sm text-ink-faint">Todavía no subiste nada.</p>;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {assets.map((asset) => {
        const image = poster(asset);
        return (
          <li
            key={asset.id}
            className="flex flex-col gap-2 overflow-hidden rounded-md border border-bezel bg-panel"
          >
            <div className="grid aspect-video place-items-center bg-black/40">
              {asset.kind === "video" && asset.preparedFile ? (
                // biome-ignore lint/a11y/useMediaCaption: the operator's own footage, there is no text to caption
                <video
                  src={media(`edits/${asset.editId}/${proxyPath(asset.ref)}`)}
                  poster={image}
                  controls
                  preload="none"
                  className="h-full w-full object-contain"
                />
              ) : (asset.kind === "photo" || asset.kind === "logo") && asset.preparedFile ? (
                // biome-ignore lint/performance/noImgElement: a private file of the operator, not for next/image
                <img
                  src={media(asset.preparedFile)}
                  alt={asset.originalName}
                  className="h-full w-full object-contain"
                />
              ) : (asset.kind === "music" || asset.kind === "voice") && asset.preparedFile ? (
                // biome-ignore lint/a11y/useMediaCaption: music or the operator's recording
                <audio
                  src={media(asset.preparedFile)}
                  controls
                  preload="none"
                  className="w-11/12"
                />
              ) : (
                <span className="text-xs text-ink-faint">
                  {asset.problem ? "no se puede usar" : "sin preparar"}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1 px-3 pb-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm text-ink">
                  <span className="callsign mr-2">{asset.ref}</span>
                  {asset.originalName}
                </span>
              </div>
              <p className="timecode text-xs text-ink-dim">
                {asset.recording ? "Grabación" : KIND_LABELS[asset.kind]} ·{" "}
                {formatBytes(asset.bytes)}
                {asset.seconds !== null && ` · ${clock(asset.seconds)}`}
                {asset.width && asset.height && ` · ${asset.width}×${asset.height}`}
              </p>
              {asset.problem && <p className="text-sm text-tally-red">{asset.problem}</p>}
              {deletable && <DeleteAssetButton editId={asset.editId} assetId={asset.id} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
