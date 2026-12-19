"use client";

// Phase 392: the last resort, when the root layout itself fails: it replaces the whole document, so
// it brings its own <html>, title and styles and asks nothing of the server.
import "./globals.css";
import { ErrorPage } from "@/components/error-page";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>Something went wrong</title>
        <ErrorPage full error={error} retry={retry} home={{ href: "/", label: "Back to home" }} />
      </body>
    </html>
  );
}
