const PATHS = {
  download: "M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 16h12",
  captions: "M3.5 5h13a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM5.5 11.5h4m2.5 0h2.5",
  again: "M16 10a6 6 0 1 1-1.8-4.3M16.2 3v3.2H13",
  check: "m4.5 10.5 3.5 3.5 7.5-8",
  alert: "M10 5.5v5.5m0 3.4v.1M10 2.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15Z",
  chevron: "m7.5 4.5 5.5 5.5-5.5 5.5",
  back: "M12.5 4.5 7 10l5.5 5.5",
} as const;

/** Always decorative: the words next to it carry the meaning. */
export const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg className="icon" viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[name]} /></svg>;
