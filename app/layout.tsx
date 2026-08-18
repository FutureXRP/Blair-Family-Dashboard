import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Blair Family Board",
  description: "Household logistics: what's next, who drives, who owes who.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="topbar">
            <Link href="/" className="brand">
              BLAIR BOARD
            </Link>
            <nav>
              <Link href="/">Today</Link>
              <Link href="/calendar">Calendar</Link>
              <Link href="/chores">Chores</Link>
              <Link href="/money">Money</Link>
              <Link href="/alerts">Alerts</Link>
              <Link href="/settings">Settings</Link>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
