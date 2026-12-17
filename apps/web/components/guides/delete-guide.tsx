"use client";

import { deleteGuideAction } from "@/app/(panel)/(studio)/guides/actions";

/** Deletes a guide and its versions, after asking. Pausing keeps it. */
export function DeleteGuide({ id, title }: { id: string; title: string }) {
  return (
    <form
      action={deleteGuideAction}
      onSubmit={(event) => {
        const ok = window.confirm(
          `¿Borrar «${title}» y todas sus versiones? No se puede deshacer. Si solo querés que no se use, pausala.`,
        );
        if (!ok) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="console-button">
        Borrar
      </button>
    </form>
  );
}
