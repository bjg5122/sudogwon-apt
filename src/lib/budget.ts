/**
 * 갈아타기 매수 가능 예산 추정. 금액은 모두 만원 단위입니다.
 * 세율·중개보수·대출 규제는 단순화한 추정치이며 실제 금액은 개인 조건과 시점에 따라 다릅니다.
 */

export type BudgetInput = {
  sale: string; // 억, 현재 집 매도 예상가
  existingLoan: string; // 억, 매도 시 상환할 기존 대출
  cash: string; // 억
  income: string; // 만원, 부부 합산 연소득
  ltv: string; // %
  dsr: string; // %
  rate: string; // %, 연 금리 (스트레스 금리 포함 권장)
  years: string; // 만기(년)
  regulatedCap: boolean; // 수도권 규제지역 주담대 한도 적용
  loanOverride: string; // 억, 은행에서 받은 한도를 알면 직접 입력
  moving: string; // 만원, 이사·인테리어 등
};

export const DEFAULT_BUDGET_INPUT: BudgetInput = {
  sale: "",
  existingLoan: "",
  cash: "",
  income: "",
  ltv: "40",
  dsr: "40",
  rate: "4.5",
  years: "30",
  regulatedCap: true,
  loanOverride: "",
  moving: "500",
};

export type LoanLimit = "LTV" | "DSR" | "규제 한도" | "직접 입력";

export type BudgetResult = {
  budget: number;
  equity: number;
  saleFee: number;
  loan: number;
  loanLimitedBy: LoanLimit;
  dsrLoan: number | null;
  acquisitionTax: number;
  buyFee: number;
  moving: number;
};

const EOK = 10000;
const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** 1주택(일시적 2주택 포함)·전용 85㎡ 이하 취득세 + 지방교육세 */
export function acquisitionTax(price: number) {
  const eok = price / EOK;
  const rate = eok <= 6 ? 1 : eok <= 9 ? (eok * 2) / 3 - 3 : 3;
  return price * (rate / 100) * 1.1;
}

/** 매매 중개보수 상한 요율(2021.10 개정) + 부가세 10% */
export function brokerageFee(price: number) {
  let fee: number;
  if (price < 5000) fee = Math.min(price * 0.006, 25);
  else if (price < 2 * EOK) fee = Math.min(price * 0.005, 80);
  else if (price < 9 * EOK) fee = price * 0.004;
  else if (price < 12 * EOK) fee = price * 0.005;
  else if (price < 15 * EOK) fee = price * 0.006;
  else fee = price * 0.007;
  return fee * 1.1;
}

/** 수도권 규제지역 주택담보대출 한도(2025.10 기준): 시가 15억 이하 6억, 25억 이하 4억, 초과 2억 */
export function regulatedLoanCap(price: number) {
  if (price <= 15 * EOK) return 6 * EOK;
  if (price <= 25 * EOK) return 4 * EOK;
  return 2 * EOK;
}

/** 원리금균등 상환 기준, 연 원리금이 소득 × DSR 이내가 되는 최대 대출액 */
export function dsrLoanLimit(incomeManwon: number, dsrPct: number, ratePct: number, years: number) {
  const monthly = (incomeManwon * (dsrPct / 100)) / 12;
  const n = Math.max(1, Math.round(years * 12));
  const i = ratePct / 100 / 12;
  if (i <= 0) return monthly * n;
  return (monthly * (1 - Math.pow(1 + i, -n))) / i;
}

export function computeBudget(input: BudgetInput): BudgetResult | null {
  const sale = (num(input.sale) ?? 0) * EOK;
  const existingLoan = (num(input.existingLoan) ?? 0) * EOK;
  const cash = (num(input.cash) ?? 0) * EOK;
  if (sale <= 0 && cash <= 0) return null;
  const saleFee = sale > 0 ? brokerageFee(sale) : 0;
  const moving = Math.max(0, num(input.moving) ?? 0);
  const equity = sale - saleFee - existingLoan + cash;

  const override = num(input.loanOverride);
  const income = num(input.income);
  const dsrLoan =
    income != null && income > 0
      ? dsrLoanLimit(income, num(input.dsr) ?? 40, num(input.rate) ?? 4.5, num(input.years) ?? 30)
      : null;
  const ltv = Math.min(Math.max(num(input.ltv) ?? 0, 0), 100) / 100;

  const loanAt = (price: number): [number, LoanLimit] => {
    if (override != null) return [Math.max(0, override * EOK), "직접 입력"];
    let best: [number, LoanLimit] = [price * ltv, "LTV"];
    if (dsrLoan != null && dsrLoan < best[0]) best = [dsrLoan, "DSR"];
    if (input.regulatedCap) {
      const cap = regulatedLoanCap(price);
      if (cap < best[0]) best = [cap, "규제 한도"];
    }
    return best;
  };
  // 쓸 수 있는 돈 − 매수가. 매수가가 오를수록 단조 감소하므로 이분 탐색으로 최대 매수가를 찾습니다.
  const slack = (price: number) => equity + loanAt(price)[0] - acquisitionTax(price) - brokerageFee(price) - moving - price;

  let lo = 0;
  let hi = 500 * EOK;
  if (slack(lo) < 0) return null;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (slack(mid) >= 0) lo = mid;
    else hi = mid;
  }
  const budget = Math.floor(lo / 100) * 100;
  if (budget <= 0) return null;
  const [loan, loanLimitedBy] = loanAt(budget);
  return {
    budget,
    equity,
    saleFee,
    loan,
    loanLimitedBy,
    dsrLoan,
    acquisitionTax: acquisitionTax(budget),
    buyFee: brokerageFee(budget),
    moving,
  };
}
