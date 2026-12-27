import Link from "next/link";
import { ClipboardCheck, Ticket } from "lucide-react";

import type { ProjectTaskItem } from "@/lib/api";
import { evidenceLabel, evidenceUrl } from "@/lib/task-evidence";

/** Enlace al ticket o al hallazgo que justifica la tarea. Sin dirección, no se muestra. */
export function EvidenciaTarea({ evidence }: { evidence: NonNullable<ProjectTaskItem["evidence"]> }) {
  const href = evidenceUrl(evidence);
  if (!href) return null;
  const Icon = evidence.kind === "ticket" ? Ticket : ClipboardCheck;
  return (
    <Link href={href} prefetch={false}
      className="flex items-start gap-2 py-2 font-semibold text-[var(--primary)] hover:underline">
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{evidenceLabel(evidence)}</span>
    </Link>
  );
}
