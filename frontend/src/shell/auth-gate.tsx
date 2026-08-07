"use client";

import { useAuth } from "@/platform/auth/auth-provider";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

export function AuthGate({ children }: { children: ReactNode }) {
  const { ready, isAuthenticated } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!ready) return;
    if (!isAuthenticated) {
      const next = encodeURIComponent(pathname || "/dashboard");
      router.replace(`/login?next=${next}`);
    }
  }, [ready, isAuthenticated, router, pathname]);

  if (!ready) {
    return (
      <div className="auth-loading">
        <div className="auth-loading-card">
          <span className="brand-mark">✦</span>
          <p>Đang tải phiên làm việc…</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="auth-loading">
        <div className="auth-loading-card">
          <p>Chuyển tới đăng nhập…</p>
        </div>
      </div>
    );
  }

  return children;
}
