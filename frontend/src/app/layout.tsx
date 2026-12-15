import { AuthProvider } from "@/platform/auth/auth-provider";
import { NotificationsProvider } from "@/platform/notifications/notifications-provider";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "TeamFlow",
  description: "Quản lý task và checklist cho team nhỏ — không bỏ sót việc.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <AuthProvider>
          <NotificationsProvider>{children}</NotificationsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
