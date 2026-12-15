"use client";

import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { useAuth } from "@/platform/auth/auth-provider";
import { Icon } from "@/shared/components/icon";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useState } from "react";

function LoginForm() {
  const { ready, isAuthenticated, login } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (ready && isAuthenticated) {
      router.replace(nextPath.startsWith("/") ? nextPath : "/dashboard");
    }
  }, [ready, isAuthenticated, router, nextPath]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      router.replace(nextPath.startsWith("/") ? nextPath : "/dashboard");
    } catch (err) {
      logApiError(err, "login");
      setError(
        formatApiError(
          err,
          "Không kết nối được API. Hãy chạy backend tại http://localhost:4000",
          { alwaysShowMeta: true },
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-card">
        <header className="login-header">
          <span className="brand-mark">
            <Icon name="check" size={18} />
          </span>
          <div>
            <h1>TeamFlow</h1>
            <p>Đăng nhập để xem và quản lý việc của team</p>
          </div>
        </header>

        <form className="login-form" onSubmit={onSubmit}>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Mật khẩu</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>

          {error ? <p className="login-error">{error}</p> : null}

          <button
            className="button button-primary login-submit"
            type="submit"
            disabled={submitting}
          >
            {submitting ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
        </form>

        {process.env.NODE_ENV !== "production" ? (
          <footer className="login-hint">
            <strong>Tài khoản demo (sau khi chạy seed)</strong>
            <span>an@teamflow.local · TeamFlow@123 (Admin)</span>
          </footer>
        ) : null}
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-loading">
          <div className="auth-loading-card">
            <p>Đang tải…</p>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
