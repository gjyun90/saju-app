import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import type { ReportDoc } from "../src/renderer/components/ReportPages";
import type { HistoryInput } from "../src/renderer/lib/history";
import { analyzeEntry } from "../src/renderer/lib/multiView";
import { ReportStore, fromRecord, sameTarget, toRecord } from "../src/renderer/lib/reportStore";

const A: HistoryInput = { name: "샘플A", gender: "M", calendar: "LUNAR", isLeapMonth: false, year: 1975, month: 1, day: 3, time: "08:00" };
const B: HistoryInput = { name: "샘플B", gender: "F", calendar: "SOLAR", isLeapMonth: false, year: 1977, month: 5, day: 3, time: "16:00" };

const doc = (): ReportDoc => ({
  kind: "pair",
  subjects: [{ entry: A, analysis: analyzeEntry(A)!, label: "A" }, { entry: B, analysis: analyzeEntry(B)!, label: "B" }],
  options: { items: ["year", "relation"], year: 2026, length: "brief", tone: "friendly", sendRealName: false },
  mode: "KOREAN", provider: "anthropic", model: "claude-sonnet-5-5", createdAt: 1_800_000_000_000,
  cover: { status: "done", data: { kind: "cover", headline: "한 줄", keywords: [] } },
  sections: { year: { status: "done", data: { kind: "text", summary: "s", paragraphs: ["p"], points: [] } }, relation: { status: "run" } },
});

describe("리포트 보관함", () => {
  it("저장용으로 바꾸면 분석 결과는 빼고, 만드는 중인 항목은 실패로", () => {
    const r = toRecord(doc(), 5);
    expect(r).not.toHaveProperty("id");
    expect(JSON.stringify(r)).not.toContain("analysis");
    expect(r.sections.relation).toEqual({ status: "error", error: "만드는 도중 멈춤" });
    expect(r.names).toEqual(["샘플A", "샘플B"]);
  });

  it("다시 열면 사주를 다시 계산", () => {
    const d = fromRecord(toRecord(doc()))!;
    expect(d.subjects[0].analysis.chart.dayMaster).toBe(doc().subjects[0].analysis.chart.dayMaster);
    expect(d.provider).toBe("anthropic");
    expect(fromRecord({ ...toRecord(doc()), subjects: [{ entry: { ...A, month: 13 }, label: "A" }] })).toBeNull();
  });

  it("같은 대상 찾기: 종류·사람·순서·연도", () => {
    const r = toRecord(doc());
    expect(sameTarget(r, "pair", [A, B], 2026)).toBe(true);
    expect(sameTarget(r, "pair", [B, A], 2026)).toBe(false);
    expect(sameTarget(r, "pair", [A, B], 2027)).toBe(false);
    expect(sameTarget(r, "family", [A, B], 2026)).toBe(false);
  });

  it("저장·덮어쓰기·목록·삭제", async () => {
    const s = new ReportStore(new IDBFactory(), "t");
    const id = await s.save(toRecord(doc(), 1));
    expect(await s.list()).toHaveLength(1);
    await s.save({ ...toRecord({ ...doc(), id }, 2), year: 2027 });
    const list = await s.list();
    expect(list).toHaveLength(1);
    expect(list[0].year).toBe(2027);
    await s.save(toRecord(doc(), 3));
    expect((await s.list())[0].updatedAt).toBe(3);
    await s.remove(id);
    expect(await s.list()).toHaveLength(1);
  });
});
