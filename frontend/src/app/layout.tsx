import { AuthProvider } from "@/platform/auth/auth-provider";
import { RealtimeProvider } from "@/platform/realtime/realtime-provider";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "TeamFlow AI",
  description:
    "Quản lý công việc, dự án, chat realtime và nhắc việc thông minh.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <AuthProvider>
          <RealtimeProvider>{children}</RealtimeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
