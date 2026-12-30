export const count = (n: number | null) => (n === null ? "–" : n.toLocaleString("en"));
export const percent = (n: number | null) => (n === null ? "–" : `${Math.round(n)}%`);
/** 7 becomes "7 s", 75 becomes "1:15". */
export const length = (seconds: number) => (seconds < 60 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`);
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
