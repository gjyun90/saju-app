import { IconFamily, IconImage, IconPair, IconPdf, IconPillars, IconSettings } from "./Icons";

export type Page = "single" | "pair" | "family";

interface Props {
  page: Page;
  onPage(p: Page): void;
  onSaveImage(): void;
  onPdf(): void;
  onSettings(): void;
}

const PAGES: { id: Page; icon: () => JSX.Element; label: [string, string?] }[] = [
  { id: "single", icon: IconPillars, label: ["사주분석"] },
  { id: "pair", icon: IconPair, label: ["궁합", "(2인)"] },
  { id: "family", icon: IconFamily, label: ["가족", "(4인)"] },
];

export function NavRail({ page, onPage, onSaveImage, onPdf, onSettings }: Props) {
  return (
    <nav className="rail" aria-label="주 메뉴">
      <div className="seal" aria-hidden="true">命</div>
      <div className="brand">사주<br />분석 지도</div>
      {PAGES.map(({ id, icon: Icon, label }) => (
        <button key={id} type="button" aria-current={page === id ? "page" : undefined} onClick={() => onPage(id)}>
          <Icon />{label[0]}{label[1] && <><br />{label[1]}</>}
        </button>
      ))}
      <button type="button" onClick={onSaveImage}><IconImage />이미지<br />저장</button>
      <button type="button" onClick={onPdf}><IconPdf />사주<br />리포트</button>
      <button type="button" className="bottom" onClick={onSettings}><IconSettings />설정</button>
    </nav>
  );
}
