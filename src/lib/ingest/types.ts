export type TradeInput = {
  dealDate: string; // YYYY-MM-DD
  price: number; // 만원
  area: number; // 전용면적 ㎡
  floor: number | null;
};

export type ComplexInput = {
  sourceKey: string;
  kaptCode?: string | null;
  name: string;
  sido: string;
  sigungu: string;
  dong: string;
  address?: string | null;
  roadAddress?: string | null;
  lawdCd?: string | null;
  lat?: number | null;
  lng?: number | null;
  households?: number | null;
  buildings?: number | null;
  buildYear?: number | null;
  approvalDate?: string | null;
  trades: TradeInput[];
};

export type Dataset = {
  source: "sample" | "api";
  complexes: ComplexInput[];
};
