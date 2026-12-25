import { ChevronRight, Menu } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";

type HeaderProps = {
  home: string;
  title: string;
  expanded: boolean;
  onToggle?: () => void;
  section?: string;
  actions?: ReactNode;
  children: ReactNode;
};

export function AppHeader({ home, title, section, expanded, onToggle, actions, children }: HeaderProps) {
  return (
    <header className="topbar">
      <Button
        variant="icon"
        aria-label={expanded ? "Contraer menú" : "Abrir menú"}
        aria-expanded={expanded}
        aria-controls="main-sidebar"
        onClick={onToggle}
      >
        <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <nav className="breadcrumbs" aria-label="Ruta de navegación">
        {section && (
          <>
            <Link href={section}>{home}</Link>
            <ChevronRight size={16} aria-hidden="true" />
          </>
        )}
        <h1 aria-current="page" title={title}>{title}</h1>
      </nav>
      <div className="topbar-actions">
        {actions}
        <ThemeToggle />
        {children}
      </div>
    </header>
  );
}
