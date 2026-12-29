/** The app has no password because only this computer can reach it. Refusing other host names stops websites from reaching it through DNS tricks. */
export function refuse(method: string, headers: Headers): string | null {
  const host = (headers.get("host") ?? "").replace(/:\d+$/, "");
  if (host !== "127.0.0.1" && host !== "localhost") return "Open this app at http://127.0.0.1";
  const site = headers.get("sec-fetch-site");
  return method !== "GET" && site && site !== "same-origin" ? "Blocked" : null;
}
