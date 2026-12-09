import { formatBytes, isLowDisk } from "@radev/core";

/** Below 15 GB free: recommend deleting old media (ADR 0037). Nothing is deleted by itself. */
export function DiskWarning({ freeBytes }: { freeBytes: number }) {
  if (!isLowDisk(freeBytes)) return null;
  return (
    <p role="status" className="border-l border-tally-amber pl-3 text-sm text-ink">
      Quedan {formatBytes(freeBytes)} libres en el disco. Conviene borrar archivos viejos o que no
      uses: descartá ediciones terminadas o videos que ya no necesites.
    </p>
  );
}
