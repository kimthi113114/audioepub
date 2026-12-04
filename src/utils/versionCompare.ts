/** Dotted numeric versions such as "0.2.1" (a leading "v" and a "-suffix" are ignored). */
const parts = (version: string): number[] =>
  version
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((p) => parseInt(p, 10))
    .map((n) => (Number.isFinite(n) ? n : 0));

export const compareVersions = (a: string, b: string): number => {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
};

export const isNewerVersion = (candidate: string, current: string): boolean =>
  compareVersions(candidate, current) > 0;

/** Native revision encoded in the shell's version string "1.0.<revision>" (CI writes it, see patch-ios-audio.mjs). */
export const nativeRevisionOf = (builtinVersion: string): number => {
  const last = parts(builtinVersion)[2];
  return Number.isFinite(last) ? last : 0;
};
