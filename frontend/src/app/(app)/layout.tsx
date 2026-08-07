import { AuthGate } from "@/shell/auth-gate";
import { AppShell } from "@/shell/app-shell";
import { WorkspaceProvider } from "@/shell/workspace-provider";
import type { ReactNode } from "react";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <WorkspaceProvider>
        <AppShell>{children}</AppShell>
      </WorkspaceProvider>
    </AuthGate>
  );
}
