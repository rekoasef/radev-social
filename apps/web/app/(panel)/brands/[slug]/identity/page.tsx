import { getBrandBySlug, listBrandAssets } from "@radev/db";
import {
  defaultTokens,
  isStylePreset,
  parseTheme,
  presets,
  STYLE_PRESETS,
  type StylePreset,
  tokenFormSpec,
} from "@radev/slides";
import {
  brandLookSchema,
  COLOR_LOOKS,
  type ColorSettings,
  cameraTypeSchema,
  colorLookOf,
  colorSchema,
  describeLook,
  isNaturalColor,
} from "@radev/video";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandTabs } from "@/components/brands/brand-tabs";
import { IdentityEditor } from "@/components/brands/identity-editor";
import { VideoClosingForm } from "@/components/brands/video-closing-form";
import { VideoTypeForm } from "@/components/brands/video-type-form";
import { Plate } from "@/components/console/plate";
import { mediaUrl, ROLE_LABELS } from "@/lib/brand-assets";
import { db } from "@/lib/db";
import { clearFootageColorAction } from "./actions";

export const metadata: Metadata = { title: "Identidad visual · RAdev Social" };

export default async function IdentityPage({ params }: PageProps<"/brands/[slug]/identity">) {
  const brand = await getBrandBySlug(db, (await params).slug);
  if (!brand) notFound();

  const preset: StylePreset = isStylePreset(brand.stylePreset) ? brand.stylePreset : "bold";
  const parsed = parseTheme(preset, brand.themeTokens);
  // Stored tokens that no longer validate open with the preset's defaults; nothing is lost
  // until the operator saves.
  const tokens = parsed.ok ? parsed.theme.tokens : defaultTokens(preset);
  const assets = await listBrandAssets(db, brand.id);
  const stored = colorSchema.safeParse(brand.footageColor);
  const videoType = cameraTypeSchema.safeParse(brand.videoType);
  const videoLook = brandLookSchema.safeParse(brand.videoLook);
  const footage = stored.success && !isNaturalColor(stored.data) ? stored.data : null;

  return (
    <>
      <BrandTabs brand={brand} current="identity" />
      <section aria-labelledby="identity-heading" className="flex flex-col gap-6">
        <Plate as="h1" id="identity-heading" aside={brand.name}>
          Identidad visual
        </Plate>
        {!parsed.ok && (
          <p role="alert" className="border-l border-tally-red pl-3 text-sm text-ink">
            La identidad guardada tenía errores ({parsed.issues.join("; ")}). Se abrió con los
            valores por defecto: revisala y guardá.
          </p>
        )}
        <IdentityEditor
          brand={{ id: brand.id, name: brand.name, slug: brand.slug }}
          initial={{ preset, tokens }}
          presets={STYLE_PRESETS.map((id) => ({
            id,
            name: presets[id].name,
            description: presets[id].description,
          }))}
          specs={
            Object.fromEntries(STYLE_PRESETS.map((id) => [id, tokenFormSpec(id)])) as Record<
              StylePreset,
              ReturnType<typeof tokenFormSpec>
            >
          }
          assets={assets.map((a) => ({
            id: a.id,
            role: a.role,
            url: mediaUrl(a.path),
            label: `${ROLE_LABELS[a.role]} · ${a.mime.replace("image/", "").replace("+xml", "").toUpperCase()}${a.width && a.height ? ` ${a.width}×${a.height}` : ""}`,
          }))}
        />
      </section>
      <section aria-labelledby="footage-color-heading" className="flex flex-col gap-3">
        <Plate id="footage-color-heading">Color del material</Plate>
        <p className="max-w-[70ch] text-sm text-ink-dim">
          El color con el que arranca cada edición nueva de {brand.name} (tus grabaciones, tomas y
          fotos; los textos no cambian):{" "}
          <span className="text-ink">
            {footage ? describeFootageColor(footage) : "como se filmó"}
          </span>
          . Se elige en una edición, viendo el video: en «Color», «Guardar como el de {brand.name}».
          Las ediciones que ya existen conservan el suyo.
        </p>
        {footage && brand.archivedAt === null && (
          <form action={clearFootageColorAction}>
            <input type="hidden" name="slug" value={brand.slug} />
            <button type="submit" className="console-button self-start">
              Sacarlo (que arranquen como se filmó)
            </button>
          </form>
        )}
      </section>
      <section aria-labelledby="video-closing-heading" className="flex flex-col gap-3">
        <Plate id="video-closing-heading">Cierre de los videos</Plate>
        <p className="max-w-[70ch] text-sm text-ink-dim">
          La frase con la que terminan los videos a cámara nuevos de {brand.name}, junto al logo. La
          IA no la cambia, y en cada video podés poner otra. Vacía, la IA propone una en cada video.
          Los videos que ya existen conservan la suya.
        </p>
        <VideoClosingForm
          slug={brand.slug}
          closing={brand.videoClosing}
          readOnly={brand.archivedAt !== null}
        />
      </section>
      <section aria-labelledby="video-look-heading" className="flex flex-col gap-3">
        <Plate id="video-look-heading">Estilo de los videos</Plate>
        <p className="max-w-[70ch] text-sm text-ink-dim">
          Cómo se ven y suenan los videos a cámara nuevos de {brand.name}:{" "}
          <span className="text-ink">
            {videoLook.success ? describeLook(videoLook.data) : "la IA elige uno distinto cada vez"}
          </span>
          . Se fija o se cambia desde un video que te guste, en «Estilo».
          {videoLook.success && " Mientras esté fijo, manda sobre las tipografías de abajo."}
        </p>
      </section>
      <section aria-labelledby="video-type-heading" className="flex flex-col gap-3">
        <Plate id="video-type-heading">Tipografías de los videos</Plate>
        <p className="max-w-[70ch] text-sm text-ink-dim">
          Con cuáles arrancan los videos a cámara nuevos de {brand.name}: un título grande y otra
          letra para el resto de la frase. En cada video podés elegir otras. Los videos que ya
          existen conservan las suyas.
        </p>
        <VideoTypeForm
          slug={brand.slug}
          type={videoType.success ? videoType.data : null}
          readOnly={brand.archivedAt !== null}
        />
      </section>
    </>
  );
}

/** A color by its look's name, or its controls that moved. */
function describeFootageColor(color: ColorSettings): string {
  const look = colorLookOf(color);
  if (look) return COLOR_LOOKS[look].label;
  const names: Record<keyof ColorSettings, string> = {
    temperature: "temperatura",
    saturation: "intensidad",
    contrast: "contraste",
    brightness: "brillo",
    greens: "verdes",
    blues: "azules",
    reds: "rojos",
    whites: "blancos",
    light: "luz",
  };
  const moved = (Object.keys(names) as (keyof ColorSettings)[])
    .filter((k) => color[k] !== 0)
    .map((k) => `${names[k]} ${color[k] > 0 ? "+" : ""}${color[k]}`);
  return `a tu gusto (${moved.join(", ")})`;
}
