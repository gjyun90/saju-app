// 리포트 항목 하나를 AI로 만들기: 재시도·잘림 대응·형식 오류 되묻기
import { AiError, FATAL_CODES, type AiRequest } from "./ai";
import { SCHEMAS, parseSection, type Section, type Shape } from "./report";

export interface GenAttempt { attempt: number; code: string; message: string; detail: string }

export class GenError extends Error {
  constructor(message: string, readonly fatal: boolean, readonly attempts: GenAttempt[]) { super(message); }
}

export interface GenOptions {
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (a: GenAttempt) => void;
}

const BACKOFF = [1500, 4000, 8000];
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const isAbort = (e: unknown) => (e as DOMException)?.name === "AbortError";

/**
 * 한 항목을 요청하고 검사한다.
 * - 잘림(truncated): 상한을 1.6배로 늘려 다시
 * - 형식 오류: 오류 내용을 알려 주며 다시 (같은 요청을 그대로 되풀이하지 않음)
 * - 서버 바쁨·요청 많음·연결 오류·빈 응답·거절: 잠시 쉬었다 다시
 * - 키·권한·모델·잔액·요청 형식 오류: 바로 멈춤 (fatal)
 */
export async function generateSection(
  call: (r: AiRequest, signal?: AbortSignal) => Promise<string>,
  base: AiRequest,
  shape: Shape,
  signal?: AbortSignal,
  opts: GenOptions = {},
): Promise<Section> {
  const max = opts.maxAttempts ?? 3;
  const sleep = opts.sleep ?? defaultSleep;
  const attempts: GenAttempt[] = [];
  let req: AiRequest = { ...base, schema: SCHEMAS[shape] as unknown as Record<string, unknown>, schemaName: shape };
  for (let i = 0; i < max; i++) {
    if (signal?.aborted) throw new DOMException("취소됨", "AbortError");
    let text: string;
    try {
      text = await call(req, signal);
    } catch (e) {
      if (isAbort(e)) throw e;
      const ae = e instanceof AiError ? e : new AiError((e as Error).message ?? String(e), true, "other");
      const a = { attempt: i + 1, code: ae.code, message: ae.message, detail: ae.detail };
      attempts.push(a);
      if (FATAL_CODES.includes(ae.code) || !ae.retryable) throw new GenError(ae.message, true, attempts);
      if (ae.code === "truncated") req = { ...req, maxTokens: Math.ceil(req.maxTokens * 1.6) };
      if (i < max - 1) { opts.onRetry?.(a); await sleep(ae.code === "truncated" ? 0 : BACKOFF[i] ?? 8000); }
      continue;
    }
    try {
      return parseSection(text, shape);
    } catch (pe) {
      const a = { attempt: i + 1, code: "format", message: (pe as Error).message, detail: text.slice(0, 400) };
      attempts.push(a);
      // 같은 요청을 되풀이하지 않고 무엇이 틀렸는지 알려 줌
      req = {
        ...req,
        instruction: `${base.instruction}\n\n[다시 요청] 앞선 답은 형식 오류(${a.message})로 읽을 수 없었습니다. 위 [출력 형식]의 키 이름을 정확히 지켜 JSON 객체 하나만 다시 쓰세요.`,
      };
      if (i < max - 1) opts.onRetry?.(a);
    }
  }
  const last = attempts[attempts.length - 1];
  const why = last?.code === "format" ? `응답 형식이 올바르지 않습니다 (${last.message})` : last?.message ?? "알 수 없는 오류";
  throw new GenError(`${why} · ${attempts.length}번 시도`, false, attempts);
}

/** 오류 내용 복사용 요약 (API 키·사주 데이터는 넣지 않음) */
export function diagnosticText(info: { provider: string; model: string; item: string; prompt: string; attempts: GenAttempt[] }): string {
  return [
    `[사주 리포트 오류] ${info.item}`,
    `AI: ${info.provider} / ${info.model} · 프롬프트 ${info.prompt}`,
    ...info.attempts.map((a) => `- ${a.attempt}회차 ${a.code}: ${a.message}${a.detail ? `\n  ${a.detail.replace(/\s+/g, " ")}` : ""}`),
  ].join("\n");
}
