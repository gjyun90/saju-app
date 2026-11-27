import { describe, expect, it } from "vitest";
import { aiErrorMessage, buildBody, endpoint, headers, keyHint, modelInfo, parseText, runLimited } from "../src/renderer/lib/ai";
import type { HistoryInput } from "../src/renderer/lib/history";
import { analyzeEntry } from "../src/renderer/lib/multiView";
import { imagesToPdf } from "../src/renderer/lib/pdf";
import {
  COVER_PROMPT, PERSON_ITEMS, PRESETS, coverPrompt, dataPrompt, estimateUsd, extractJson, itemDef, itemPrompt, itemsFor,
  maxTokensFor, normalizeItems, parseSection, personData, presetsFor, reportData, reportFileName, systemPrompt,
} from "../src/renderer/lib/report";
import { paginate } from "../src/renderer/components/ReportPages";

const A: HistoryInput = { name: "샘플A", gender: "M", calendar: "LUNAR", isLeapMonth: false, year: 1975, month: 1, day: 3, time: "08:00" };
const D: HistoryInput = { name: "샘플D", gender: "F", calendar: "SOLAR", isLeapMonth: false, year: 2009, month: 3, day: 21, time: null };
const NOW = Date.UTC(2026, 10, 27, 3);

describe("리포트 항목", () => {
  it("학업 항목 포함, 프리셋 '기본' = 기질·성격·대운·연간", () => {
    expect(PERSON_ITEMS.map((d) => d.title)).toContain("학업");
    expect(PRESETS[0].items).toEqual(["nature", "personality", "daeun", "year"]);
  });
  it("정렬·중복 제거", () => {
    expect(normalizeItems(["year", "nature", "year", "study"])).toEqual(["nature", "study", "year"]);
  });
});

describe("AI로 보내는 데이터", () => {
  const a = analyzeEntry(A)!;
  const d = personData(A, a, { year: 2027, sendRealName: false }, NOW, "KOREAN");

  it("이름은 기본으로 가림", () => {
    expect(d.name).toBe("A");
    expect(JSON.stringify(d)).not.toContain("샘플A");
    expect(personData(A, a, { year: 2027, sendRealName: true }, NOW, "KOREAN").name).toBe("샘플A");
  });

  it("엔진 계산값을 그대로 담음 (원국, 시지 辰 = 관성, 대운, 세운)", () => {
    expect(d.natal.pillars.map((p) => p.ganzhi)).toEqual(["庚辰", "庚寅", "戊寅", "乙卯"]);
    expect(d.natal.pillars[0].tenGods).toBe("비견 / 관성");
    expect(d.birth).toContain("음력 1975.01.03 · 08:00 (양력 1975.02.13)");
    expect(d.luck.daeun).toHaveLength(10);
    expect(d.luck.daeun.filter((x) => x.current)).toHaveLength(1);
    expect(d.year).toMatchObject({ year: 2027, ganzhi: "丁未(정미)", age: 53 });
    expect(d.year.daeun).toContain("53–62세");
    expect(d.months).toHaveLength(12);
    expect(d.months[0].month).toBe("2월");
  });

  it("시간 모름: 시주 없이 3주, hourUnknown 표시", () => {
    const dd = personData(D, analyzeEntry(D)!, { year: 2026, sendRealName: false }, NOW, "KOREAN");
    expect(dd.natal.pillars).toHaveLength(3);
    expect(dd.natal.hourUnknown).toBe(true);
  });

  it("프롬프트: 재계산 금지, 말투, JSON 형식", () => {
    expect(systemPrompt("friendly")).toMatch(/다시 계산하거나/);
    expect(systemPrompt("friendly")).toMatch(/근거를 먼저/);
    expect(systemPrompt("friendly")).toMatch(/명리 용어를 포함하되 친절하고 쉬운/);
    expect(itemPrompt(itemDef("study"), "brief")).toMatch(/\[요청 항목\] 학업[\s\S]*paragraphs는 1개/);
    expect(itemPrompt(itemDef("months"), "detailed")).toMatch(/"months"/);
    expect(COVER_PROMPT).toMatch(/headline/);
    expect(dataPrompt(d).startsWith("[사주 데이터]\n{")).toBe(true);
  });
});

describe("응답 검사", () => {
  it("코드 블록·앞뒤 문장이 섞여도 JSON을 꺼냄", () => {
    expect(extractJson('네, 여기 있습니다.\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson("JSON 없음")).toThrow();
  });
  it("본문 항목", () => {
    const s = parseSection('{"summary":"요약","paragraphs":["문단1","  ",3,"문단2"],"points":["가","나","다"]}', "text");
    expect(s).toEqual({ kind: "text", summary: "요약", paragraphs: ["문단1", "문단2"], points: ["가", "나", "다"] });
    expect(() => parseSection('{"summary":"요약","paragraphs":[]}', "text")).toThrow(/paragraphs/);
  });
  it("월별 항목은 6개월 이상 필요", () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `${i + 1}월`, text: "흐름" }));
    expect(parseSection(JSON.stringify({ summary: "s", months, points: [] }), "months")).toMatchObject({ kind: "months" });
    expect(() => parseSection(JSON.stringify({ summary: "s", months: months.slice(0, 3) }), "months")).toThrow();
  });
  it("표지", () => {
    expect(parseSection('{"headline":"한 줄","keywords":["a","b"]}', "cover")).toEqual({ kind: "cover", headline: "한 줄", keywords: ["a", "b"] });
  });
});

describe("AI 요청 (회사별)", () => {
  const r = { system: "S", data: "D", instruction: "I", maxTokens: 100 };
  it("Claude: system과 사주 데이터는 캐시, 항목 요청은 마지막", () => {
    const b = buildBody("anthropic", "claude-sonnet-5-5", r) as { system: { text: string; cache_control?: unknown }[]; messages: { content: { text: string; cache_control?: unknown }[] }[] };
    expect(b.system[0]).toMatchObject({ text: "S", cache_control: { type: "ephemeral" } });
    expect(b.messages[0].content.map((c) => c.text)).toEqual(["D", "I"]);
    expect(b.messages[0].content[1]).not.toHaveProperty("cache_control");
    expect(headers("anthropic", "k", true)).toMatchObject({ "x-api-key": "k", "anthropic-dangerous-direct-browser-access": "true" });
    expect(headers("anthropic", "k", false)).not.toHaveProperty("anthropic-dangerous-direct-browser-access");
  });
  it("ChatGPT: Responses API, JSON 형식, 추론 low", () => {
    const b = buildBody("openai", "gpt-6.2-sol", r) as Record<string, unknown>;
    expect(endpoint("openai", "gpt-6.2-sol")).toBe("https://api.openai.com/v1/responses");
    expect(b).toMatchObject({ model: "gpt-6.2-sol", instructions: "S", reasoning: { effort: "low" }, text: { format: { type: "json_object" } } });
    expect(headers("openai", "k", true).authorization).toBe("Bearer k");
  });
  it("Gemini: 모델이 주소에, JSON 응답, 생각 수준", () => {
    expect(endpoint("gemini", "gemini-3.8-flash")).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(() => endpoint("gemini", "../x")).toThrow();
    const b = buildBody("gemini", "gemini-3.5-flash-lite", r) as { generationConfig: Record<string, unknown>; contents: { parts: { text: string }[] }[] };
    expect(b.generationConfig).toMatchObject({ responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "minimal" } });
    expect(b.contents[0].parts.map((x) => x.text)).toEqual(["D", "I"]);
    expect(headers("gemini", "k", true)["x-goog-api-key"]).toBe("k");
  });
  it("회사별 응답에서 글 꺼내기", () => {
    expect(parseText("anthropic", JSON.stringify({ content: [{ type: "text", text: "가" }, { type: "text", text: "나" }] }))).toBe("가나");
    expect(parseText("openai", JSON.stringify({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "{}" }] }] }))).toBe("{}");
    expect(parseText("gemini", JSON.stringify({ candidates: [{ content: { parts: [{ text: "생각", thought: true }, { text: "{\"a\":1}" }] }, finishReason: "STOP" }] }))).toBe('{"a":1}');
    expect(() => parseText("openai", JSON.stringify({ status: "incomplete", output: [] }))).toThrow(/길이 제한/);
    expect(() => parseText("gemini", JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] }))).toThrow(/SAFETY/);
  });
  it("오류 문구", () => {
    expect(aiErrorMessage("anthropic", 401, "").message).toMatch(/Claude API 키/);
    expect(aiErrorMessage("gemini", 400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}').message).toMatch(/Gemini API 키/);
    expect(aiErrorMessage("openai", 429, '{"error":{"message":"You exceeded your current quota"}}').message).toMatch(/크레딧|한도/);
    expect(aiErrorMessage("anthropic", 429, "").retryable).toBe(true);
    expect(aiErrorMessage("anthropic", 400, '{"error":{"message":"Your credit balance is too low"}}').message).toMatch(/크레딧/);
    expect(keyHint("sk-ant-api03-abcdefgh1234")).toBe("sk-ant-…1234");
  });
  it("동시 실행 제한", async () => {
    let live = 0, peak = 0;
    const tasks = Array.from({ length: 7 }, (_, i) => async () => {
      live++; peak = Math.max(peak, live);
      await new Promise((res) => setTimeout(res, 5));
      live--;
      if (i === 3) throw new Error("x");
      return i;
    });
    const out = await runLimited(tasks, 3);
    expect(peak).toBe(3);
    expect(out.filter((x) => x.status === "rejected")).toHaveLength(1);
  });
  it("비용 추정: 모델이 클수록 비싸고, 가격을 모르면 null", () => {
    const items = PRESETS[2].items;
    const haiku = estimateUsd(items, "detailed", modelInfo("anthropic", "claude-haiku-5-5"))!;
    const sonnet = estimateUsd(items, "detailed", modelInfo("anthropic", "claude-sonnet-5-5"))!;
    expect(haiku).toBeLessThan(sonnet);
    expect(sonnet).toBeLessThan(0.5);
    expect(estimateUsd(items, "detailed", modelInfo("anthropic", "claude-sonnet-5-5"), 4)!).toBeGreaterThan(sonnet);
    expect(estimateUsd(items, "detailed", modelInfo("gemini", "gemini-3.8-flash"))).toBeNull();
  });
  it("파일 이름", () => {
    expect(reportFileName({ ...A, name: "홍 길/동" }, 2026, NOW)).toBe("사주리포트_홍_길_동_2026_20261127.pdf");
    expect(reportFileName([A, D], 2026, NOW, "pair")).toBe("궁합리포트_샘플A-샘플D_2026_20261127.pdf");
  });
});

describe("궁합·가족 리포트", () => {
  const a = analyzeEntry(A)!, d = analyzeEntry(D)!;
  const B: HistoryInput = { name: "샘플B", gender: "F", calendar: "SOLAR", isLeapMonth: false, year: 1977, month: 5, day: 3, time: "16:00" };
  const b = analyzeEntry(B)!;
  const subs = [{ entry: A, analysis: a, label: "A" }, { entry: B, analysis: b, label: "B" }, { entry: D, analysis: d, label: "C" }];

  it("종류별 항목: 궁합은 두 사람 관계, 가족은 가족 관계가 기본", () => {
    expect(itemsFor("pair").map((x) => x.id)).toContain("relation");
    expect(itemsFor("pair").map((x) => x.id)).not.toContain("wealth");
    expect(presetsFor("pair")[0].items).toEqual(["year", "relation"]);
    expect(presetsFor("family")[0].items).toEqual(["year", "family"]);
    expect(normalizeItems(["wealth", "family", "year"], "family")).toEqual(["year", "family"]);
  });

  it("궁합 데이터: 이름은 가리고 칩·교차 관계 포함", () => {
    const rd = reportData("pair", subs.slice(0, 2), { year: 2026, sendRealName: false }, NOW, "KOREAN");
    expect(rd.people.map((p) => p.name)).toEqual(["A", "B"]);
    expect(JSON.stringify(rd)).not.toMatch(/샘플/);
    const rel = rd.relations as { chips: string[]; cross: string[] };
    expect(rel.chips).toContain("일지 寅 ↔ 申 충·형");
    expect(rel.cross).toContain("A 일지 寅 ↔ B 일지 申: 충·형");
    expect(rel.cross.some((x) => /A 연간 乙 ↔ B 일간 庚: 합/.test(x))).toBe(true);
  });

  it("가족 데이터: 쌍별 칩 3쌍, 오행 합계", () => {
    const rd = reportData("family", subs, { year: 2026, sendRealName: false }, NOW, "KOREAN");
    const rel = rd.relations as { pairs: { pair: string }[]; elementsTotal: Record<string, number> };
    expect(rel.pairs.map((p) => p.pair)).toEqual(["A–B", "A–C", "B–C"]);
    expect(Object.values(rel.elementsTotal).reduce((x, y) => x + y, 0)).toBe(8 + 8 + 6);
  });

  it("신강·신약 재료: 득령·통근", () => {
    const p = personData(A, a, { year: 2026, sendRealName: false }, NOW, "KOREAN");
    // 庚金 일간, 월지 寅木 → 득령 아님. 지장간에 金(庚·辛)이 있는 지지 = 辰(시지: 戊乙癸 → 없음)… 엔진 지장간 기준
    expect(p.natal.strength.deukryeong).toBe(false);
    expect(p.natal.strength.helpers + p.natal.strength.drainers).toBe(7);
    expect(p.natal.pillars[0].hidden.length).toBeGreaterThan(0);
  });

  it("여러 사람 프롬프트: 사람별 문단, 다른 항목과 겹치지 않게", () => {
    const t = itemPrompt(itemDef("nature"), "brief", 3, ["nature", "year", "family"]);
    expect(t).toMatch(/문단마다 한 사람씩/);
    expect(t).toMatch(/\[이 리포트의 다른 항목\] 연간 운세, 가족 관계/);
    expect(t).toMatch(/모두 4개/);
    expect(itemPrompt(itemDef("family"), "brief", 3)).not.toMatch(/문단마다 한 사람씩/);
    expect(maxTokensFor(itemDef("nature"), "brief", 3)).toBeGreaterThan(maxTokensFor(itemDef("nature"), "brief", 1));
    expect(coverPrompt("pair")).toMatch(/두 사람/);
  });
});

describe("페이지 나누기", () => {
  it("넘치면 다음 쪽, 제목은 다음 블록과 함께", () => {
    // 한 쪽 100 (간격 14 포함 계산)
    expect(paginate([30, 30, 30], [false, false, false], 100)).toEqual([[0, 1], [2]]);
    expect(paginate([20, 20, 50], [false, true, false], 100)).toEqual([[0], [1, 2]]);
    expect(paginate([200, 10], [false, false], 100)).toEqual([[0], [1]]); // 너무 큰 블록은 혼자 한 쪽
  });
});

describe("이미지 PDF", () => {
  it("PDF 구조와 xref 위치가 맞음", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = imagesToPdf([{ jpeg, width: 10, height: 14 }, { jpeg, width: 10, height: 14 }], "사주 리포트");
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toMatch(/\/Count 2/);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    // 각 객체의 오프셋이 'n 0 obj'를 가리킴
    const offs = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offs.forEach((o, i) => expect(text.slice(o, o + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });
});
