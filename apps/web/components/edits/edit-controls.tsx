"use client";

import { useActionState, useState } from "react";
import {
  approveEditAction,
  backToEditorAction,
  backToUploadAction,
  deleteEditAssetAction,
  discardEditAction,
  type EditActionState,
  reopenEditAction,
  retryEditAction,
} from "@/app/(panel)/(studio)/edits/actions";

const idle: EditActionState = { status: "idle" };

function Failure({ state }: { state: EditActionState }) {
  if (state.status !== "error") return null;
  return (
    <p role="alert" className="text-sm text-tally-red">
      {state.message}
    </p>
  );
}

/** One button that posts the edit's id to an action. */
function EditButton({
  editId,
  action: run,
  label,
  busy,
}: {
  editId: string;
  action: typeof retryEditAction;
  label: string;
  busy: string;
}) {
  const [state, action, pending] = useActionState(run, idle);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="editId" value={editId} />
      <button type="submit" className="console-button" disabled={pending}>
        {pending ? busy : label}
      </button>
      <Failure state={state} />
    </form>
  );
}

export const RetryEditButton = ({ editId }: { editId: string }) => (
  <EditButton editId={editId} action={retryEditAction} label="Reintentar" busy="Encolando…" />
);

export const BackToUploadButton = ({ editId, label }: { editId: string; label: string }) => (
  <EditButton editId={editId} action={backToUploadAction} label={label} busy="Volviendo…" />
);

export const BackToEditorButton = ({
  editId,
  label = "Volver al editor",
}: {
  editId: string;
  label?: string;
}) => <EditButton editId={editId} action={backToEditorAction} label={label} busy="Volviendo…" />;

export const ApproveEditButton = ({ editId }: { editId: string }) => (
  <EditButton editId={editId} action={approveEditAction} label="Aprobar" busy="Aprobando…" />
);

export const ReopenEditButton = ({ editId }: { editId: string }) => (
  <EditButton
    editId={editId}
    action={reopenEditAction}
    label="Volver a revisar"
    busy="Volviendo…"
  />
);

/** «Borrar» on a file, while the material is still being uploaded. */
export function DeleteAssetButton({ editId, assetId }: { editId: string; assetId: string }) {
  const [state, action, pending] = useActionState(deleteEditAssetAction, idle);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="editId" value={editId} />
      <input type="hidden" name="assetId" value={assetId} />
      <button type="submit" className="console-button w-fit text-xs" disabled={pending}>
        {pending ? "Borrando…" : "Borrar"}
      </button>
      <Failure state={state} />
    </form>
  );
}

/** «Descartar»: asks first, right there, because it deletes the material. */
export function DiscardEditButton({ editId }: { editId: string }) {
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useActionState(discardEditAction, idle);
  if (!asking) {
    return (
      <button type="button" className="console-button w-fit" onClick={() => setAsking(true)}>
        Descartar
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3 border-l border-tally-red/60 pl-4">
      <input type="hidden" name="editId" value={editId} />
      <p className="text-sm text-ink-dim">
        La edición sale de la lista y se borra todo su material del servidor. No se puede deshacer.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="console-button console-button-danger" disabled={pending}>
          {pending ? "Descartando…" : "Descartar y borrar"}
        </button>
        <button type="button" className="console-button" onClick={() => setAsking(false)}>
          Cancelar
        </button>
      </div>
      <Failure state={state} />
    </form>
  );
}
