import { describe, expect, it } from "vitest";
import {
  BirthInput, branchByHanja, branchPairRelations, compatChips, computeChart, stemByHanja, stemPairRelation,
} from "../src/engine";
import type { HistoryInput } from "../src/renderer/lib/history";
import {
  analyzeEntry, elementCounts, followSelection, isCustom, personMeta, pickDaeun, pickYear,
} from "../src/renderer/lib/multiView";
import { daeunIndexOfYear, daeunStartYear, initialSelection, seunYearsOf, wolunItems, type AgeMode } from "../src/renderer/lib/viewModel";

const SEOUL = { longitude: 126.98, tzId: "Asia/Seoul" };
const birth = (b: Partial<BirthInput>): BirthInput => ({
  calendar: "SOLAR", isLeapMonth: false, year: 2000, month: 1, day: 1, hour: 12, minute: 0, gender: "M", ...SEOUL, ...b,
});
const A = computeChart(birth({ calendar: "LUNAR", year: 1975, month: 1, day: 3, hour: 8 }));          // 乙卯 戊寅 庚寅 庚辰
const B = computeChart(birth({ year: 1977, month: 5, day: 3, hour: 16, gender: "F" }));               // 丁巳 甲辰 庚申 甲申
const E = computeChart(birth({ year: 1980, month: 3, day: 15, hour: 14, minute: 30 }));               // 庚申 己卯 丁亥 丁未
const D = computeChart(birth({ year: 2009, month: 3, day: 21, hour: null, gender: "F" }));            // 시간 모름

const s = stemByHanja, b = branchByHanja;
const kst = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 3);
const NOW = kst(2026, 11, 27);

describe("두 글자 관계", () => {
  it("천간 합·충", () => {
    expect(stemPairRelation(s("乙"), s("庚"))).toBe("STEM_HAP");
    expect(stemPairRelation(s("庚"), s("甲"))).toBe("STEM_CHUNG");
    expect(stemPairRelation(s("甲"), s("乙"))).toBeNull();
    expect(stemPairRelation(s("戊"), s("壬"))).toBeNull(); // 戊壬은 충 정의에 없음
  });

  it("지지 관계 (순서: 합·충·형·반합·파·해·원진)", () => {
    expect(branchPairRelations(b("寅"), b("申"))).toEqual(["CHUNG", "HYUNG"]);
    expect(branchPairRelations(b("巳"), b("申"))).toEqual(["YUKHAP", "HYUNG", "PA"]);
    expect(branchPairRelations(b("子"), b("未"))).toEqual(["HAE", "WONJIN"]);
    expect(branchPairRelations(b("申"), b("子"))).toEqual(["BANHAP"]);
    expect(branchPairRelations(b("子"), b("卯"))).toEqual(["HYUNG"]); // 상형
    expect(branchPairRelations(b("辰"), b("辰"))).toEqual(["HYUNG"]); // 자형
    expect(branchPairRelations(b("寅"), b("寅"))).toEqual([]);
    expect(branchPairRelations(b("寅"), b("亥"))).toEqual(["YUKHAP", "PA"]);
  });

  it("대칭: 두 글자 순서를 바꿔도 같은 결과", () => {
    for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++)
      expect(branchPairRelations(x, y)).toEqual(branchPairRelations(y, x));
    for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++)
      expect(stemPairRelation(x, y)).toBe(stemPairRelation(y, x));
  });
});

describe("궁합 칩", () => {
  it("샘플A ↔ 샘플B: 일간 비견, 일지 충·형, 연간 乙 ↔ 상대 일간 庚 합 (띠는 관계 없어 생략)", () => {
    expect(compatChips(A, B)).toEqual([
      { label: "일간", chars: "庚 · 庚", text: "상대가 비견", tone: "neutral" },
      { label: "일지", chars: "寅 ↔ 申", text: "충·형", tone: "chung" },
      { label: "연간", chars: "乙 ↔ 庚", text: "(상대 일간) 합", tone: "hap" },
    ]);
  });

  it("샘플A ↔ 샘플E: 상대가 정관, 일지 합·파, 띠 원진", () => {
    expect(compatChips(A, E)).toEqual([
      { label: "일간", chars: "庚 · 丁", text: "상대가 정관", tone: "neutral" },
      { label: "일지", chars: "寅 ↔ 亥", text: "합·파", tone: "hap" },
      { label: "띠", chars: "卯 ↔ 申", text: "원진", tone: "neutral" },
    ]);
  });

  it("상대 쪽 천간과 내 일간의 합도 찾음", () => {
    // B의 일간 庚 기준: A의 연간 乙이 합 → B 입장에서는 '상대 연간'
    const chips = compatChips(B, A);
    expect(chips.at(-1)).toEqual({ label: "상대 연간", chars: "乙 ↔ 庚", text: "(일간) 합", tone: "hap" });
  });

  it("시간 모름도 계산됨 (시주 없이)", () => {
    expect(() => compatChips(A, D)).not.toThrow();
    expect(compatChips(D, A)[0].label).toBe("일간");
  });
});

describe("기준 연도 맞춤 (2026-11-27 기준)", () => {
  const entryA: HistoryInput = { name: "샘플A", gender: "M", calendar: "LUNAR", isLeapMonth: false, year: 1975, month: 1, day: 3, time: "08:00" };
  const entryD: HistoryInput = { name: "샘플D", gender: "F", calendar: "SOLAR", isLeapMonth: false, year: 2009, month: 3, day: 21, time: null };
  const a = analyzeEntry(entryA)!;
  const d = analyzeEntry(entryD)!;

  it("올해를 따르면 사주분석 화면의 첫 선택과 같음", () => {
    for (const mode of ["KOREAN", "INTERNATIONAL"] as AgeMode[])
      expect(followSelection(a, 2026, NOW, mode)).toEqual(initialSelection(a, NOW, mode));
  });

  it("다른 해를 따르면 그 해가 속한 대운·그 해·첫 달", () => {
    const f = followSelection(a, 2031, NOW, "KOREAN");
    expect(f.year).toBe(2031);
    expect(seunYearsOf(a, f.daeun, "KOREAN")).toContain(2031);
    expect(f.month).toBe(0);
  });

  it("첫 대운 전 해는 첫 대운에 머묾", () => {
    const y = daeunStartYear(d, 0, "KOREAN") - 2;
    expect(followSelection(d, y, NOW, "KOREAN")).toMatchObject({ daeun: 0, year: y });
  });

  it("대운을 직접 고르면: 기준 연도가 그 안이면 그 해, 아니면 첫 해", () => {
    const cur = daeunIndexOfYear(a, 2026, "KOREAN");
    expect(pickDaeun(a, cur, 2026, NOW, "KOREAN").year).toBe(2026);
    const next = pickDaeun(a, cur + 1, 2026, NOW, "KOREAN");
    expect(next.year).toBe(seunYearsOf(a, cur + 1, "KOREAN")[0]);
    expect(next.month).toBe(0);
  });

  it("세운을 고르면 그 해의 기본 월 (올해면 이번 달)", () => {
    const sel = followSelection(a, 2026, NOW, "KOREAN");
    const back = pickYear(a, { ...sel, year: 2028, month: 0 }, 2026, NOW);
    expect(back.month).toBe(wolunItems(a, 2026, NOW).findIndex((m) => m.current));
  });

  it("되돌리기 표시: 개인 선택이 기준 연도와 다를 때만", () => {
    const sel = followSelection(a, 2026, NOW, "KOREAN");
    expect(isCustom(a, undefined, 2026, NOW, "KOREAN")).toBe(false);
    expect(isCustom(a, { ...sel, month: 3 }, 2026, NOW, "KOREAN")).toBe(false); // 같은 해 다른 달은 그대로
    expect(isCustom(a, { ...sel, year: 2027 }, 2026, NOW, "KOREAN")).toBe(true);
  });

  it("무작위 출생 300건: 따르기 선택의 해는 항상 고른 대운의 세운 목록 안 (대운 범위 안일 때)", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let k = 0; k < 300; k++) {
      const h: HistoryInput = {
        name: "x", gender: rnd(2) ? "M" : "F", calendar: "SOLAR", isLeapMonth: false,
        year: 1930 + rnd(90), month: 1 + rnd(12), day: 1 + rnd(28), time: rnd(4) ? `${String(rnd(24)).padStart(2, "0")}:30` : null,
      };
      const x = analyzeEntry(h)!;
      const mode: AgeMode = rnd(2) ? "KOREAN" : "INTERNATIONAL";
      const year = 1930 + rnd(170);
      const f = followSelection(x, year, NOW, mode);
      if (daeunIndexOfYear(x, year, mode) >= 0) expect(seunYearsOf(x, f.daeun, mode)).toContain(year);
      expect(f.daeun).toBeGreaterThanOrEqual(0);
      expect(f.daeun).toBeLessThan(x.luck.daeun.length);
    }
  });

  it("표시 정보", () => {
    expect(personMeta(entryA)).toBe("남 · 음력 1975.01.03 · 08:00");
    expect(personMeta(entryD)).toBe("여 · 양력 2009.03.21 · 시간 모름");
    expect(elementCounts(a).reduce((x, y) => x + y, 0)).toBe(8);
    expect(elementCounts(d).reduce((x, y) => x + y, 0)).toBe(6);
    expect(analyzeEntry({ ...entryA, month: 13 })).toBeNull();
  });
});
