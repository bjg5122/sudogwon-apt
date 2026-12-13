import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import AgentDock from "@/components/AgentDock";
import "./globals.css";

const notoSansKr = Noto_Sans_KR({
  variable: "--font-noto-kr",
  weight: ["400", "500", "700"],
  preload: false,
});

export const metadata: Metadata = {
  title: "수도권 아파트 단지 탐색",
  description: "국토교통부 실거래가와 K-apt 단지정보로 수도권 아파트 단지를 조건별로 찾아봅니다.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${notoSansKr.variable} h-full antialiased`}>
      {/* 브라우저 확장 프로그램이 body에 속성을 추가해 생기는 불일치 경고를 무시합니다. */}
      <body className="h-full" suppressHydrationWarning>
        {children}
        <AgentDock />
      </body>
    </html>
  );
}
