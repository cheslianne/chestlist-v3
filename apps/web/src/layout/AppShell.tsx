import React, { useState } from 'react';
import { VerticalSidebar, type ShellControlsProps } from './VerticalSidebar';
import { MobileCapsuleDock, MobileHeaderBar } from './MobileCapsuleDock';

interface AppShellProps extends ShellControlsProps {
  children: React.ReactNode;
  /** Phone quick-add "+" shown inside the bottom bar (ADR-061). */
  dockAction?: React.ReactNode;
}

/**
 * Approved 5-UI Stitch App Shell (ADR-025):
 * - Desktop: Collapsible Left Vertical Sidebar (5 spaces + Discrete Mode + Theme + Alerts + Settings)
 * - Mobile: Slim Header + Floating 5-Icon Capsule Dock (zero More drawer, zero Quick Capture)
 */
export const AppShell: React.FC<AppShellProps> = ({ children, dockAction, ...controls }) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--c-canvas)] text-[var(--c-tertiary)]">
      <VerticalSidebar
        {...controls}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <MobileHeaderBar {...controls} />

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 fab-safe">
          {children}
        </main>
      </div>

      <MobileCapsuleDock
        activeSpace={controls.activeSpace}
        onSelectSpace={controls.onSelectSpace}
        action={dockAction}
      />
    </div>
  );
};
