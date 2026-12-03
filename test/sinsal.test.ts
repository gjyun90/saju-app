import { describe, expect, it } from "vitest";
import { BRANCHES, STEMS, TWELVE_SINSAL, TWELVE_STAGE_HANGUL, pillarSinsal, twelveSinsal, twelveStage } from "../src/engine";

const s = (ch: string) => STEMS.findIndex((x) => x.hanja === ch);
const b = (ch: string) => BRANCHES.findIndex((x) => x.hanja === ch);

// 만세력 화면과 대조한 명식: 시 戊子 · 일 辛巳 · 월 壬戌 · 연 癸未
const P = { hour: "戊子", day: "辛巳", month: "壬戌", year: "癸未" };
const dayStem = s(P.day[0]);
const yb = b(P.year[1]), db = b(P.day[1]), hb = b(P.hour[1]);
const sin12 = (gz: string) => [yb, db, hb].map((base) => twelveSinsal(base, b(gz[1])));
const gs = (gz: string) => pillarSinsal(dayStem, s(gz[0]), b(gz[1]), yb, db);
const stage = (stem: number, gz: string) => TWELVE_STAGE_HANGUL[twelveStage(stem, b(gz[1]))];

describe("12신살", () => {
  it("삼합 그룹별 지살·역마·화개 자리", () => {
    // 寅午戌: 지살 寅, 년살(도화) 卯, 역마 申, 화개 戌
    expect(twelveSinsal(b("午"), b("寅"))).toBe("지살");
    expect(twelveSinsal(b("午"), b("卯"))).toBe("년살");
    expect(twelveSinsal(b("午"), b("申"))).toBe("역마살");
    expect(twelveSinsal(b("午"), b("戌"))).toBe("화개살");
    // 申子辰: 겁살 巳, 장성 子
    expect(twelveSinsal(b("辰"), b("巳"))).toBe("겁살");
    expect(twelveSinsal(b("辰"), b("子"))).toBe("장성살");
    // 같은 그룹은 결과가 같음
    for (let t = 0; t < 12; t++) expect(twelveSinsal(b("亥"), t)).toBe(twelveSinsal(b("未"), t));
    // 한 기준에서 12개가 모두 한 번씩
    expect(new Set(Array.from({ length: 12 }, (_, t) => twelveSinsal(b("酉"), t))).size).toBe(TWELVE_SINSAL.length);
  });

  it("만세력 화면 대조: 년지·일지·시지 기준", () => {
    expect(sin12(P.hour)).toEqual(["년살", "육해살", "장성살"]);
    expect(sin12(P.day)).toEqual(["역마살", "지살", "겁살"]);
    expect(sin12(P.month)).toEqual(["천살", "반안살", "월살"]);
    expect(sin12(P.year)).toEqual(["화개살", "월살", "천살"]);
  });
});

describe("12운성 (일간 기준 / 자좌)", () => {
  it("만세력 화면 대조", () => {
    expect(Object.values(P).map((gz) => stage(dayStem, gz))).toEqual(["장생", "사", "관대", "쇠"]);
    expect(Object.values(P).map((gz) => stage(s(gz[0]), gz))).toEqual(["태", "사", "관대", "묘"]);
  });
});

describe("귀인·살", () => {
  it("만세력 화면 대조 (+ 화면에 없던 도화: 년지 未 → 亥卯未 그룹의 도화 子)", () => {
    expect(gs(P.hour)).toEqual(["문창귀인", "천주귀인", "학당귀인", "도화살"]);
    expect(gs(P.day)).toEqual(["복성귀인", "천복귀인", "현침살"]);
    expect(gs(P.month)).toEqual(["양인살", "협록", "백호살", "괴강살"]);
    expect(gs(P.year)).toEqual([]);
  });
  it("도화(년지·일지 기준)와 홍염", () => {
    // 일간 甲, 년지 午(寅午戌 → 도화 卯)
    expect(pillarSinsal(s("甲"), s("丁"), b("卯"), b("午"), b("午"))).toContain("도화살");
    expect(pillarSinsal(s("甲"), s("丙"), b("午"), b("子"), b("子"))).toContain("홍염살");
    expect(pillarSinsal(s("甲"), s("丙"), b("午"), b("子"), b("子"))).not.toContain("도화살");
  });
});
