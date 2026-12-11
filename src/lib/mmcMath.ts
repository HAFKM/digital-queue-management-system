export interface MmcResult {
  c: number;
  lambda: number;
  mu: number;
  rho: number;
  stable: boolean;
  probWait: number;
  lq: number;
  wqMinutes: number;
  wMinutes: number;
  lTotal: number;
}

function factorial(n: number): number {
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

/**
 * Exact Erlang-C M/M/c Queueing Model
 */
export function calculateMmc(lambda: number, mu: number, c: number): MmcResult {
  const safeC = Math.max(1, Math.min(20, Math.round(c)));
  const safeLambda = Math.max(0.1, lambda);
  const safeMu = Math.max(0.5, mu);

  const a = safeLambda / safeMu; // offered traffic in Erlangs
  const rho = safeLambda / (safeC * safeMu);

  if (rho >= 1) {
    return {
      c: safeC,
      lambda: safeLambda,
      mu: safeMu,
      rho,
      stable: false,
      probWait: 1,
      lq: Infinity,
      wqMinutes: Infinity,
      wMinutes: Infinity,
      lTotal: Infinity,
    };
  }

  let sumTerms = 0;
  for (let k = 0; k < safeC; k++) {
    sumTerms += Math.pow(a, k) / factorial(k);
  }
  const lastTerm = (Math.pow(a, safeC) / factorial(safeC)) * (1 / (1 - rho));
  const p0 = 1 / (sumTerms + lastTerm);
  const probWait = lastTerm * p0;

  const lq = probWait * (rho / (1 - rho));
  const wqHours = lq / safeLambda;
  const wHours = wqHours + 1 / safeMu;
  const lTotal = safeLambda * wHours; // Little's Law: L = lambda * W

  return {
    c: safeC,
    lambda: safeLambda,
    mu: safeMu,
    rho,
    stable: true,
    probWait,
    lq,
    wqMinutes: wqHours * 60,
    wMinutes: wHours * 60,
    lTotal,
  };
}
