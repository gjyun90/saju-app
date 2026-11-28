import { describe, expect, it } from "vitest";
import { AiError, buildBody, isSchemaRejection, aiErrorMessage, parseText, type AiRequest } from "../src/renderer/lib/ai";
import { SCHEMAS, coverPrompt, extractJson, itemDef, itemPrompt, maxTokensFor, parseSection, systemPrompt } from "../src/renderer/lib/report";
import { GenError, diagnosticText, generateSection } from "../src/renderer/lib/reportGen";

const base: AiRequest = { system: "S", data: "D", instruction: "I", maxTokens: 1000 };
const noSleep = { sleep: async () => {} };
const TEXT_OK = JSON.stringify({ summary: "요약", paragraphs: ["문단"], points: ["가"] });

describe("프롬프트 p3: 표지와 본문 형식이 섞이지 않음", () => {
  it("시스템 프롬프트에는 항목별 키 규칙이 없고, JSON 깨짐 방지 규칙이 있음", () => {
    const s = systemPrompt("friendly");
    expect(s).not.toMatch(/summary는|points는/);
    expect(s).toMatch(/\[출력 형식\]에 적힌 키만/);
    expect(s).toMatch(/큰따옴표/);
  });
  it("표지 요청은 headline·keywords만, 다른 키를 쓰지 말라고 명시", () => {
    const c = coverPrompt("person");
    expect(c).toMatch(/"headline"/);
    expect(c).toMatch(/summary, paragraphs, points 키를 쓰지 않습니다/);
  });
  it("본문 요청 끝에 [출력 형식]", () => {
    const t = itemPrompt(itemDef("year"), "detailed");
    expect(t.lastIndexOf("[출력 형식]")).toBeGreaterThan(t.indexOf("[요청 항목]"));
    expect(t).toMatch(/키 이름과 개수를 정확히/);
  });
  it("상한을 넉넉히 (표지 1024, 자세히 3600, 사람 수에 비례)", () => {
    expect(maxTokensFor("cover", "detailed")).toBe(1024);
    expect(maxTokensFor(itemDef("nature"), "detailed")).toBe(3600);
    expect(maxTokensFor(itemDef("nature"), "brief", 3)).toBe(Math.round(1800 * 2.4));
  });
});

describe("형식 강제(스키마)", () => {
  const r = { ...base, schema: SCHEMAS.text as unknown as Record<string, unknown>, schemaName: "text" };
  it("Claude output_config.format json_schema", () => {
    expect(buildBody("anthropic", "claude-sonnet-5-5", r)).toMatchObject({ output_config: { format: { type: "json_schema", schema: SCHEMAS.text } } });
  });
  it("끄면 형식 강제 없이 (프롬프트만으로 JSON)", () => {
    expect(buildBody("anthropic", "claude-sonnet-5-5", r, false)).not.toHaveProperty("output_config");
  });
  it("모든 객체가 strict 규칙을 지킴 (required = 모든 키, additionalProperties false)", () => {
    const check = (o: Record<string, unknown>) => {
      if (o.type === "object") {
        expect(o.additionalProperties).toBe(false);
        expect(o.required).toEqual(Object.keys(o.properties as object));
        Object.values(o.properties as object).forEach((v) => check(v as Record<string, unknown>));
      }
      if (o.type === "array") check(o.items as Record<string, unknown>);
    };
    Object.values(SCHEMAS).forEach((x) => check(x as unknown as Record<string, unknown>));
  });
  it("스키마를 거부한 400은 알아봄", () => {
    expect(isSchemaRejection(aiErrorMessage("anthropic", 400, '{"error":{"message":"output_config.format: not supported for this model"}}'))).toBe(true);
    expect(isSchemaRejection(aiErrorMessage("anthropic", 401, ""))).toBe(false);
  });
});

describe("응답에서 글 꺼내기: 잘림·거절은 오류", () => {
  it("Claude max_tokens로 잘리면 truncated (잘린 글을 넘기지 않음)", () => {
    const e = (() => { try { parseText("anthropic", JSON.stringify({ content: [{ type: "text", text: '{"headline":"한' }], stop_reason: "max_tokens" })); } catch (x) { return x as AiError; } })();
    expect(e?.code).toBe("truncated");
  });
  it("거절(refusal)도 오류로", () => {
    expect(() => parseText("anthropic", JSON.stringify({ content: [{ type: "text", text: "{}" }], stop_reason: "refusal" }))).toThrow(/멈췄/);
  });
});

describe("너그러운 응답 검사", () => {
  it("코드 블록, 앞뒤 설명, 문자열 안 줄바꿈, 끝 쉼표", () => {
    expect(extractJson('여기 있어요:\n```json\n{"summary": "첫 줄\n둘째 줄", "paragraphs": ["a",],}\n```\n끝')).toEqual({ summary: "첫 줄\n둘째 줄", paragraphs: ["a"] });
    expect(extractJson('{"a": "괄호 } 포함"} 그리고 {"b":1}')).toEqual({ a: "괄호 } 포함" });
  });
  it("표지가 summary/points 키로 와도 받아 줌", () => {
    expect(parseSection('{"summary":"한 줄","points":["가","나"]}', "cover")).toEqual({ kind: "cover", headline: "한 줄", keywords: ["가", "나"] });
  });
  it("한 겹 감싼 객체, 문자열 본문, summary 없음", () => {
    const s = parseSection('{"result":{"paragraphs":"첫 문단입니다. 이어서.\\n둘째 문단이에요."}}', "text");
    expect(s).toMatchObject({ kind: "text", paragraphs: ["첫 문단입니다. 이어서.", "둘째 문단이에요."], points: [] });
    expect((s as { summary: string }).summary).toBe("첫 문단입니다.");
  });
  it("months가 객체 형태여도 받아 줌", () => {
    const m = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i + 1}월`, "흐름"]));
    expect(parseSection(JSON.stringify({ summary: "s", months: m }), "months")).toMatchObject({ kind: "months" });
  });
});

describe("항목 만들기 재시도", () => {
  it("형식 오류면 오류 내용을 알려 주며 다시 요청", async () => {
    const seen: AiRequest[] = [];
    const out = await generateSection(async (r) => { seen.push(r); return seen.length === 1 ? "죄송합니다" : TEXT_OK; }, base, "text", undefined, noSleep);
    expect(out.kind).toBe("text");
    expect(seen).toHaveLength(2);
    expect(seen[0].schema).toBe(SCHEMAS.text);
    expect(seen[1].instruction).toMatch(/\[다시 요청\] 앞선 답은 형식 오류/);
  });
  it("잘리면 상한을 늘려 다시", async () => {
    const seen: number[] = [];
    await generateSection(async (r) => {
      seen.push(r.maxTokens);
      if (seen.length === 1) throw new AiError("잘림", true, "truncated");
      return TEXT_OK;
    }, base, "text", undefined, noSleep);
    expect(seen).toEqual([1000, 1600]);
  });
  it("서버 바쁨은 쉬었다 다시, 3번 다 실패하면 시도 기록과 함께 실패", async () => {
    const waits: number[] = [];
    const p = generateSection(async () => { throw new AiError("바쁨", true, "server", "HTTP 529"); }, base, "text", undefined, { sleep: async (ms) => { waits.push(ms); } });
    await expect(p).rejects.toBeInstanceOf(GenError);
    const e = (await p.catch((x) => x)) as GenError;
    expect(e.fatal).toBe(false);
    expect(e.attempts).toHaveLength(3);
    expect(waits).toEqual([1500, 4000]);
    expect(e.message).toMatch(/3번 시도/);
  });
  it("키 오류는 바로 멈춤 (fatal)", async () => {
    let n = 0;
    const e = (await generateSection(async () => { n++; throw new AiError("키", false, "auth"); }, base, "cover", undefined, noSleep).catch((x) => x)) as GenError;
    expect(n).toBe(1);
    expect(e.fatal).toBe(true);
  });
  it("오류 복사 내용에 키·데이터가 없음", () => {
    const t = diagnosticText({ provider: "anthropic", model: "claude-sonnet-5-5", item: "표지 요약", prompt: "p3", attempts: [{ attempt: 1, code: "format", message: "headline이 없습니다", detail: '{"summary":"x"}' }] });
    expect(t).toMatch(/표지 요약/);
    expect(t).toMatch(/1회차 format/);
    expect(t).not.toMatch(/x-api-key|sk-/);
  });
});
