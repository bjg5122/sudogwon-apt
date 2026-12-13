export type TradeInput = {
  dealDate: string; // YYYY-MM-DD
  price: number; // 만원
  area: number; // 전용면적 ㎡
  floor: number | null;
};

/** 매매 호가(매물 등록 가격). 실거래가와 달리 공식 공개 API가 없어 어댑터로 주입합니다. */
export type ListingInput = {
  area: number; // 전용면적 ㎡
  askingPrice: number; // 만원
  floor?: number | null;
  listedDate: string; // YYYY-MM-DD, 매물 등록(또는 확인)일
  source: string; // 예: "sample", "csv:broker-a"
  sourceListingId?: string | null;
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
  listings?: ListingInput[];
};

export type Dataset = {
  source: "sample" | "api";
  complexes: ComplexInput[];
};
