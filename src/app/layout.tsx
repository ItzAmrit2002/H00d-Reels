import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { currentUserId, db } from "@/lib/db";
import "./style.css";
import { Nav, Refresh } from "./ui";

export const metadata: Metadata = { title: { default: "Reels Studio", template: "%s · Reels Studio" }, description: "Write, render and schedule faceless Reels" };
export const dynamic = "force-dynamic";

export default function Layout({ children }: { children: ReactNode }) {
  const u = currentUserId();
  const { n: due } = db.prepare("SELECT COUNT(*) AS n FROM schedules WHERE user_id = ? AND status = 'due'").get(u) as { n: number };
  const beat = db.prepare("SELECT beat_at FROM worker_lock").get() as { beat_at: number } | undefined;
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand"><span aria-hidden="true" />Reels Studio</Link>
          <Nav due={due} />
        </header>
        {(!beat || Date.now() - beat.beat_at > 20000) && (
          <p className="banner" role="status">The background worker isn&apos;t running, so nothing will render or post. Stop the app and start it again.<Refresh every={4000} /></p>
        )}
        <main>{children}</main>
      </body>
    </html>
  );
}
