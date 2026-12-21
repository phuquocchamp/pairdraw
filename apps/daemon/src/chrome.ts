import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

// Where playwright's `channel: "chrome"` looks for Google Chrome, plus PATH names on Linux.
export function findChrome(): string | null {
  const home = homedir();
  const fixed = process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", join(home, "Applications/Google Chrome.app/Contents/MacOS/Google Chrome")]
    : ["/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];
  const onPath = process.platform === "darwin" ? [] : (process.env.PATH ?? "").split(delimiter).flatMap((d) => ["google-chrome", "google-chrome-stable"].map((n) => join(d, n)));
  for (const p of [...fixed, ...onPath]) {
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {}
  }
  return null;
}

export const CHROME_HELP =
  "Google Chrome was not found. Pairdraw renders diagrams with the Chrome you already have installed. " +
  "Install it from https://www.google.com/chrome/ (macOS: brew install --cask google-chrome; Debian/Ubuntu: install the .deb from that page) and retry.";

// Turns a browser launch failure into a message a user can act on; other errors pass through.
export function describeStartupError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/Executable doesn't exist|chrome.*(not found|distribution)|Failed to launch|ENOENT.*chrom/i.test(msg) && !findChrome()) return CHROME_HELP;
  return msg;
}
