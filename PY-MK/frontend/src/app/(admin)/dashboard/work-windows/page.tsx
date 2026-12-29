"use client";

import { WorkWindowsBoard } from "@/components/work-windows/work-windows-board";
import { CalendarioTrabajo } from "@/components/calendario/calendario";

export default function DashboardWorkWindowsPage() {
  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Agenda de trabajo</h2></div>
      </div>
      <CalendarioTrabajo />
      <WorkWindowsBoard mode="staff" />
    </section>
  );
}
