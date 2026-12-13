"use client";

import { useId, useState } from "react";
import { DEFAULT_BUDGET_INPUT, type BudgetInput, type BudgetResult } from "@/lib/budget";
import { formatDiff, formatPrice } from "@/lib/format";

type Props = {
  input: BudgetInput;
  onInput: (patch: Partial<BudgetInput>) => void;
  result: BudgetResult | null;
  /** 예산을 실거래가 또는 호가 상한으로 적용 */
  onApply: (basis: "trade" | "ask") => void;
  applied: "trade" | "ask" | null;
};

const INPUT_CLS =
  "w-full min-w-0 rounded-md border border-gray-300 px-2 py-1.5 text-right text-base focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 sm:text-sm";

function Field({
  label,
  unit,
  value,
  onChange,
  placeholder,
  hint,
  step = "0.1",
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  step?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-0.5 block text-[11px] font-medium text-gray-600">
        {label}
      </label>
      <div className="flex items-center gap-1 text-xs text-gray-500">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step={step}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLS}
        />
        <span className="w-6 shrink-0">{unit}</span>
      </div>
      {hint && <p className="mt-0.5 text-[10px] leading-snug text-gray-500">{hint}</p>}
    </div>
  );
}

const eok = (manwon: number) => formatPrice(Math.round(manwon / 10) * 10);

function Line({ sign, label, value, note, strong }: { sign: string; label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-2 ${strong ? "font-bold text-gray-900" : "text-gray-700"}`}>
      <span className="min-w-0">
        <span className="inline-block w-3 text-gray-400">{sign}</span>
        {label}
        {note && <span className="ml-1 text-[10px] font-normal text-gray-500">{note}</span>}
      </span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

export default function BudgetPanel({ input, onInput, result, onApply, applied }: Props) {
  const [open, setOpen] = useState(true);
  const set = (key: keyof BudgetInput) => (v: string) => onInput({ [key]: v });
  const sale = Number(input.sale) * 10000 || 0;
  const existingLoan = Number(input.existingLoan) * 10000 || 0;
  const cash = Number(input.cash) * 10000 || 0;
  const touched = (Object.keys(DEFAULT_BUDGET_INPUT) as (keyof BudgetInput)[]).some((k) => input[k] !== DEFAULT_BUDGET_INPUT[k]);

  return (
    <section className="border-b border-gray-200 bg-indigo-50/40" aria-label="갈아타기 예산">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
      >
        <span className="text-sm font-bold text-gray-900">갈아타기 예산 계산</span>
        <span className="flex items-center gap-2 text-xs">
          {result ? (
            <span className="font-bold text-indigo-700">{formatPrice(result.budget)}</span>
          ) : (
            <span className="text-gray-500">매도가·현금 입력</span>
          )}
          <span aria-hidden className="text-gray-400">
            {open ? "▲" : "▼"}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <div className="grid grid-cols-2 gap-2">
            <Field label="현재 집 매도 예상가" unit="억" value={input.sale} onChange={set("sale")} placeholder="예: 8" />
            <Field label="기존 대출 잔액" unit="억" value={input.existingLoan} onChange={set("existingLoan")} placeholder="0" hint="매도 시 상환" />
            <Field label="보유 현금" unit="억" value={input.cash} onChange={set("cash")} placeholder="예: 3" />
            <Field label="연소득 (부부 합산)" unit="만" value={input.income} onChange={set("income")} placeholder="예: 9000" step="100" hint="DSR 한도 계산용" />
          </div>

          <details className="rounded-md border border-gray-200 bg-white text-xs">
            <summary className="cursor-pointer px-2.5 py-2 text-gray-700">
              신규 대출 조건 <span className="text-gray-500">· LTV {input.ltv || 0}% · DSR {input.dsr || 0}% · {input.rate || 0}% {input.years || 0}년{input.regulatedCap ? " · 규제 한도" : ""}</span>
            </summary>
            <div className="space-y-2 border-t border-gray-100 p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <Field label="LTV" unit="%" value={input.ltv} onChange={set("ltv")} step="5" hint="규제지역 40 · 비규제 70" />
                <Field label="DSR" unit="%" value={input.dsr} onChange={set("dsr")} step="5" hint="은행권 40" />
                <Field label="금리" unit="%" value={input.rate} onChange={set("rate")} hint="스트레스 금리 포함 권장" />
                <Field label="만기" unit="년" value={input.years} onChange={set("years")} step="5" />
              </div>
              <label className="flex items-start gap-1.5 text-[11px] text-gray-700">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={input.regulatedCap}
                  onChange={(e) => onInput({ regulatedCap: e.target.checked })}
                />
                <span>수도권 규제지역 주담대 한도 적용 (시가 15억 이하 6억 · 25억 이하 4억 · 초과 2억)</span>
              </label>
              <Field
                label="대출 한도 직접 입력 (선택)"
                unit="억"
                value={input.loanOverride}
                onChange={set("loanOverride")}
                placeholder="은행 상담 한도"
                hint="입력하면 LTV·DSR 계산 대신 이 금액을 씁니다"
              />
            </div>
          </details>

          <Field label="이사·인테리어 등 기타 비용" unit="만" value={input.moving} onChange={set("moving")} step="100" />

          {result ? (
            <div className="space-y-1 rounded-md border border-indigo-100 bg-white p-2.5 text-xs" aria-live="polite">
              {sale > 0 && <Line sign="" label="매도 예상가" value={eok(sale)} />}
              {result.saleFee > 0 && <Line sign="−" label="매도 중개보수" value={`${formatDiff(result.saleFee)}`} />}
              {existingLoan > 0 && <Line sign="−" label="기존 대출 상환" value={eok(existingLoan)} />}
              {cash > 0 && <Line sign="+" label="보유 현금" value={eok(cash)} />}
              <Line
                sign="+"
                label="신규 대출"
                note={`${result.loanLimitedBy} 기준${result.dsrLoan != null && result.loanLimitedBy !== "DSR" ? ` · DSR 한도 ${formatDiff(result.dsrLoan)}` : ""}`}
                value={eok(result.loan)}
              />
              <Line sign="−" label="취득세·지방교육세" value={formatDiff(result.acquisitionTax)} />
              <Line sign="−" label="매수 중개보수" value={formatDiff(result.buyFee)} />
              {result.moving > 0 && <Line sign="−" label="이사·기타" value={formatDiff(result.moving)} />}
              <div className="border-t border-gray-100 pt-1">
                <Line sign="=" label="매수 가능 예산" value={formatPrice(result.budget)} strong />
              </div>
              {input.income === "" && input.loanOverride === "" && (
                <p className="text-[10px] text-amber-700">연소득을 넣으면 DSR 한도도 반영합니다.</p>
              )}
              <div className="flex gap-1.5 pt-1.5">
                <button
                  type="button"
                  onClick={() => onApply("trade")}
                  aria-pressed={applied === "trade"}
                  className={`min-h-10 flex-1 rounded-md px-2 text-xs font-semibold ${
                    applied === "trade" ? "bg-indigo-100 text-indigo-800" : "bg-indigo-600 text-white hover:bg-indigo-700"
                  }`}
                >
                  {applied === "trade" ? "✓ 실거래가 상한 적용됨" : "이 예산으로 찾기"}
                </button>
                <button
                  type="button"
                  onClick={() => onApply("ask")}
                  aria-pressed={applied === "ask"}
                  className={`min-h-10 rounded-md border px-2 text-xs font-medium ${
                    applied === "ask" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {applied === "ask" ? "✓ 호가 적용됨" : "호가 기준"}
                </button>
              </div>
              <p className="text-[10px] leading-snug text-gray-500">
                추정치입니다. 1주택(일시적 2주택)·전용 85㎡ 이하 취득세, 중개보수 상한 요율, 양도세 비과세를 가정했습니다. 카드에 예산 대비
                여유·초과 금액이 표시됩니다.
              </p>
            </div>
          ) : (
            touched && (
              <p className="rounded-md bg-white p-2 text-[11px] text-gray-600">
                매도 예상가나 보유 현금을 입력하면 매수 가능 예산을 계산합니다. 기존 대출이 자금보다 크면 계산되지 않습니다.
              </p>
            )
          )}
          {touched && (
            <button
              type="button"
              onClick={() => onInput(DEFAULT_BUDGET_INPUT)}
              className="text-[11px] text-gray-500 underline underline-offset-2 hover:text-indigo-700"
            >
              예산 입력 지우기
            </button>
          )}
        </div>
      )}
    </section>
  );
}
