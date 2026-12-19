/**
 * Covariate regression (spec 0097 FR7): ordinary least squares of a series on covariates such as
 * barometric pressure, temperature and an optional NMDB reference, with standard errors and
 * residual checks. Standard errors assume independent residuals; with autocorrelated residuals
 * (reported by the Durbin–Watson statistic and the lag-1 autocorrelation) they are too small, which
 * is why the correlation protocol bases its inference on surrogates, not on these errors.
 *
 * An NMDB neutron-monitor reference has a different particle and energy response from a surface
 * scintillator: regressing on it removes a shared variability approximately; it is never an exact
 * subtraction.
 */

export interface OlsResult {
  readonly status: "ok" | "not-computable";
  readonly names: string[];
  /** Slopes in the order of `names`. */
  readonly coefficients: number[];
  readonly standardErrors: number[];
  readonly intercept: number;
  /** Full-length residuals; NaN where the row was excluded (a missing value in y or a covariate). */
  readonly residuals: number[];
  readonly used: number;
  readonly dof: number;
  readonly r2: number;
  readonly durbinWatson: number;
  readonly residualLag1: number;
}

function invert(a: number[][]): number[][] | null {
  const n = a.length;
  const m = a.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs((m[r] as number[])[c] as number) > Math.abs((m[piv] as number[])[c] as number))
        piv = r;
    }
    const pr = m[piv] as number[];
    const p = pr[c] as number;
    if (Math.abs(p) < 1e-12) return null;
    m[piv] = m[c] as number[];
    m[c] = pr;
    for (let j = 0; j < 2 * n; j++) pr[j] = (pr[j] as number) / p;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const row = m[r] as number[];
      const f = row[c] as number;
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) row[j] = (row[j] as number) - f * (pr[j] as number);
    }
  }
  return m.map((row) => row.slice(n));
}

function notComputable(names: string[], length: number): OlsResult {
  return {
    status: "not-computable",
    names,
    coefficients: names.map(() => Number.NaN),
    standardErrors: names.map(() => Number.NaN),
    intercept: Number.NaN,
    residuals: Array.from({ length }, () => Number.NaN),
    used: 0,
    dof: 0,
    r2: Number.NaN,
    durbinWatson: Number.NaN,
    residualLag1: Number.NaN,
  };
}

/** OLS of y on an intercept plus the named covariates (predictors are centered internally). */
export function ols(
  y: readonly number[],
  covariates: Readonly<Record<string, readonly number[]>>,
): OlsResult {
  const names = Object.keys(covariates).sort();
  const n = y.length;
  for (const k of names) {
    if ((covariates[k] as readonly number[]).length !== n)
      throw new RangeError(`covariate ${k} has the wrong length`);
  }
  const rows: number[] = [];
  for (let i = 0; i < n; i++) {
    if (
      Number.isFinite(y[i]) &&
      names.every((k) => Number.isFinite((covariates[k] as readonly number[])[i]))
    )
      rows.push(i);
  }
  const p = names.length;
  if (rows.length < p + 3) return notComputable(names, n);
  const col = (k: string) => covariates[k] as readonly number[];
  const xMean = names.map((k) => rows.reduce((s, i) => s + (col(k)[i] as number), 0) / rows.length);
  const yMean = rows.reduce((s, i) => s + (y[i] as number), 0) / rows.length;
  const xtx = names.map(() => names.map(() => 0));
  const xty = names.map(() => 0);
  for (const i of rows) {
    const xi = names.map((k, j) => (col(k)[i] as number) - (xMean[j] as number));
    const yi = (y[i] as number) - yMean;
    for (let a = 0; a < p; a++) {
      xty[a] = (xty[a] as number) + (xi[a] as number) * yi;
      for (let b = 0; b < p; b++) {
        (xtx[a] as number[])[b] =
          ((xtx[a] as number[])[b] as number) + (xi[a] as number) * (xi[b] as number);
      }
    }
  }
  const inv = p === 0 ? [] : invert(xtx);
  if (inv === null) return notComputable(names, n);
  const beta = names.map((_, a) =>
    xty.reduce((s, v, b) => s + ((inv[a] as number[])[b] as number) * v, 0),
  );
  const intercept = yMean - beta.reduce((s, b, j) => s + b * (xMean[j] as number), 0);
  const residuals = Array.from({ length: n }, () => Number.NaN);
  let rss = 0;
  let tss = 0;
  for (const i of rows) {
    const fit =
      intercept + names.reduce((s, k, j) => s + (beta[j] as number) * (col(k)[i] as number), 0);
    const r = (y[i] as number) - fit;
    residuals[i] = r;
    rss += r * r;
    tss += ((y[i] as number) - yMean) ** 2;
  }
  const dof = rows.length - p - 1;
  const sigma2 = rss / dof;
  const standardErrors = names.map((_, a) =>
    Math.sqrt(sigma2 * ((inv[a] as number[])[a] as number)),
  );
  // Residual checks on consecutive used rows.
  let dwNum = 0;
  let lagNum = 0;
  for (let j = 1; j < rows.length; j++) {
    const r1 = residuals[rows[j] as number] as number;
    const r0 = residuals[rows[j - 1] as number] as number;
    dwNum += (r1 - r0) ** 2;
    lagNum += r1 * r0;
  }
  return {
    status: "ok",
    names,
    coefficients: beta,
    standardErrors,
    intercept,
    residuals,
    used: rows.length,
    dof,
    r2: tss > 0 ? 1 - rss / tss : Number.NaN,
    durbinWatson: rss > 0 ? dwNum / rss : Number.NaN,
    residualLag1: rss > 0 ? lagNum / rss : Number.NaN,
  };
}
