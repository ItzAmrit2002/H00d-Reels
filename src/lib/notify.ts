import { execFile } from "node:child_process";

/** Shows a macOS notification. The text is passed as arguments, never as script. */
export function notify(title: string, body: string) {
  if (process.env.QUIET) return;
  execFile("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body], () => {});
}
