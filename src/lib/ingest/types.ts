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

/** API 적재 중 일부만 실패한 내용. 화면의 업데이트 안내에 씁니다. */
export type IngestReport = {
  basicFailed: number; // 이번 실행에서 받지 못한 기본정보(장애)
  basicOutage: boolean; // 장애가 이어져 기본정보 호출을 도중에 멈춤
  basicBudgetExhausted: boolean;
  basicMissing: number; // 단지목록 기준 아직 기본정보가 없는 단지
  listFailedRegions: string[];
  geocodeEnabled: boolean;
};

export type Dataset = {
  source: "sample" | "api";
  complexes: ComplexInput[];
  report?: IngestReport;
};
