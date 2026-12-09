import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DeploriX Flow — Modern HRMS & Workforce SaaS",
  description:
    "Multi-tenant HRMS platform for attendance, shifts, leave, India statutory payroll, private document vault, and compliance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
        />
      </head>
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
