export interface EvalCliOptions {
  limit: number;
  delayMs: number;
  ids: number[] | null;
  dryRun: boolean;
}

/**
 * Parses CLI flags for scripts/eval/run-eval.ts.
 * Supports both `--flag value` and `--flag=value`, skips bare `--` separators,
 * and rejects unexpected positional arguments or invalid values with a clear error.
 */
export function parseCliArgs(argv: string[]): EvalCliOptions {
  let limit = 40;
  let delayMs = 3500;
  let ids: number[] | null = null;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]!;
    if (raw === "--") continue;

    let key = raw;
    let inlineVal: string | undefined;
    const eqIdx = raw.indexOf("=");
    if (raw.startsWith("--") && eqIdx !== -1) {
      key = raw.slice(0, eqIdx);
      inlineVal = raw.slice(eqIdx + 1);
    }

    const takeValue = (): string | undefined => {
      if (inlineVal !== undefined) return inlineVal;
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        i++;
        return next;
      }
      return undefined;
    };

    if (key === "--limit") {
      const valStr = takeValue();
      const val = Number(valStr);
      if (!valStr || !Number.isInteger(val) || val < 1) {
        throw new Error(`Invalid --limit value "${valStr ?? ""}"; expected a positive integer.`);
      }
      limit = val;
    } else if (key === "--delay-ms") {
      const valStr = takeValue();
      const val = Number(valStr);
      if (valStr === undefined || valStr === "" || !Number.isFinite(val) || val < 0) {
        throw new Error(`Invalid --delay-ms value "${valStr ?? ""}"; expected a non-negative number.`);
      }
      delayMs = Math.round(val);
    } else if (key === "--ids") {
      const rawIds = takeValue() ?? "";
      const parsed = rawIds
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      if (parsed.length === 0) {
        throw new Error(`Invalid --ids value "${rawIds}"; expected comma-separated positive integers.`);
      }
      ids = parsed;
    } else if (key === "--dry-run") {
      dryRun = true;
    } else if (key.startsWith("--")) {
      throw new Error(`Unknown CLI flag: ${key}`);
    } else {
      throw new Error(
        `Unexpected positional argument "${raw}". Use --limit=<n> or --delay-ms=<ms> (or run "npm run eval:3").`
      );
    }
  }

  return { limit, delayMs, ids, dryRun };
}
