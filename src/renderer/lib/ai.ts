// AI 연결: Claude(Anthropic) 전용 (개인용 앱이라 하나로 고정, 2026-11-28)
// - Windows(Electron): 키는 OS 암호화 저장소에, 호출은 메인 프로세스에서 (화면 코드에 키가 남지 않음)
// - iPad/브라우저: 키는 이 기기 브라우저 저장소에, 호출은 브라우저에서 직접 (Anthropic CORS 허용 헤더 사용)

export type Provider = "anthropic";

export interface ModelInfo {
  id: string;
  label: string;          // 빠름 / 균형 / 고품질
  name: string;           // 모델 이름
  inUsd: number | null;   // 100만 토큰당 가격(USD), 모르면 null
  outUsd: number | null;
}

export interface ProviderInfo {
  id: Provider;
  label: string;
  keyUrl: string;
  keyHint: string;
  models: ModelInfo[];
  defaultModel: string;
}

/** 2026-11 기준 Claude 가격 페이지의 모델과 가격 */
export const PROVIDERS: ProviderInfo[] = [
  {
    id: "anthropic", label: "Claude", keyUrl: "https://platform.claude.com/settings/keys", keyHint: "sk-ant-…",
    defaultModel: "claude-sonnet-5-5",
    models: [
      { id: "claude-haiku-5-5", label: "빠름", name: "Haiku 5.5", inUsd: 0.1, outUsd: 0.5 },
      { id: "claude-sonnet-5-5", label: "균형", name: "Sonnet 5.5", inUsd: 2, outUsd: 10 },
      { id: "claude-opus-5-5", label: "고품질", name: "Opus 5.5", inUsd: 4, outUsd: 20 },
    ],
  },
];

export const providerInfo = (p: Provider) => PROVIDERS.find((x) => x.id === p)!;
export const modelInfo = (p: Provider, id: string) => {
  const pi = providerInfo(p);
  return pi.models.find((m) => m.id === id) ?? pi.models.find((m) => m.id === pi.defaultModel)!;
};
export const modelText = (p: Provider, id: string) => `${providerInfo(p).label} ${modelInfo(p, id).name}`;
export const isProvider = (v: unknown): v is Provider => v === "anthropic";

export interface KeyInfo { hasKey: boolean; hint: string; secure: boolean }

export interface AiRequest {
  system: string;
  data: string;        // 항목마다 같은 사주 데이터 (앞부분 고정 → 캐시)
  instruction: string; // 항목별 요청
  maxTokens: number;   // 보이는 답의 상한
  /** 응답 JSON 스키마: 회사별 '형식 강제(structured output)' 기능으로 전달 */
  schema?: Record<string, unknown>;
  schemaName?: string;
}

export const keyHint = (k: string) => (k.length > 10 ? `${k.slice(0, 7)}…${k.slice(-4)}` : "저장됨");

// ---------------- 선택 저장 ----------------
const modelStore = (p: Provider) => `saju.ai.model.${p}`;
const keyStore = (p: Provider) => `saju.ai.key.${p}`;
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } },
};

export const loadProvider = (): Provider => "anthropic";

export function loadModel(p: Provider): string {
  // 1단계에서 쓰던 저장 이름(saju.ai.model)은 Claude 모델로 이어받음
  const v = ls.get(modelStore(p)) ?? (p === "anthropic" ? ls.get("saju.ai.model") : null);
  return modelInfo(p, v ?? "").id;
}
export const saveModel = (p: Provider, id: string) => { ls.set(modelStore(p), id); };

// ---------------- 키 보관 ----------------
function webKey(p: Provider): string | null {
  const k = ls.get(keyStore(p));
  if (k) return k;
  if (p === "anthropic") { // 1단계 저장 이름에서 옮김
    const old = ls.get("saju.ai.key");
    if (old && ls.set(keyStore(p), old)) ls.set("saju.ai.key", null);
    return old;
  }
  return null;
}

export async function getKeyInfo(p: Provider): Promise<KeyInfo> {
  const d = window.sajuDesktop;
  if (d) return d.aiKeyInfo(p);
  const k = webKey(p);
  return { hasKey: !!k, hint: k ? keyHint(k) : "", secure: false };
}

export async function saveKey(p: Provider, key: string | null): Promise<KeyInfo> {
  const v = key?.trim() || null;
  const d = window.sajuDesktop;
  if (d) return d.aiSetKey(p, v);
  if (!ls.set(keyStore(p), v)) throw new Error("이 브라우저에서는 키를 저장할 수 없습니다 (개인정보 보호 모드 등)");
  if (!v && p === "anthropic") ls.set("saju.ai.key", null);
  return getKeyInfo(p);
}

// ---------------- 요청 형식 ----------------
/** 요청 주소 */
export function endpoint(_p: Provider, model: string): string {
  if (!/^claude-[a-z0-9.\-]+$/.test(model)) throw new Error("모델 이름이 올바르지 않습니다");
  return "https://api.anthropic.com/v1/messages";
}

/** 요청 본문. system과 사주 데이터는 캐시해 항목별 호출 비용을 줄임.
 *  structured=true면 스키마로 응답 형식을 강제 (output_config.format json_schema) */
export function buildBody(_p: Provider, model: string, r: AiRequest, structured = true): unknown {
  const schema = structured ? r.schema : undefined;
  return {
    model, max_tokens: r.maxTokens,
    system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [
      { type: "text", text: r.data, cache_control: { type: "ephemeral" } },
      { type: "text", text: r.instruction },
    ] }],
    ...(schema ? { output_config: { format: { type: "json_schema", schema } } } : {}),
  };
}

export function headers(_p: Provider, key: string, browser: boolean): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" };
  if (browser) h["anthropic-dangerous-direct-browser-access"] = "true";
  return h;
}

export type AiErrorCode =
  | "auth" | "permission" | "model" | "quota" | "badRequest" | "rate" | "server" | "network"
  | "truncated" | "refusal" | "empty" | "format" | "other";

/** 계속해 봐야 소용없는 오류 (키·권한·모델·잔액·요청 형식) → 남은 항목도 멈춤 */
export const FATAL_CODES: AiErrorCode[] = ["auth", "permission", "model", "quota", "badRequest"];

export class AiError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly code: AiErrorCode = "other", readonly detail = "") { super(message); }
}

const clip = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n)}…(${s.length}자)` : s);

/** 응답 → 글. 잘림·거절·빈 응답은 오류로 (잘린 글을 그대로 넘기면 JSON 오류로 보이기 때문) */
export function parseText(_p: Provider, json: string): string {
  const r = JSON.parse(json) as { content?: { type: string; text?: string }[]; stop_reason?: string };
  const text = (r.content ?? []).filter((x) => x.type === "text").map((x) => x.text ?? "").join("");
  const stop = String(r.stop_reason ?? "");
  const detail = `stop=${stop || "?"}; text=${clip(text)}`;
  if (stop === "refusal") throw new AiError("AI가 이 항목의 답을 멈췄습니다 (refusal). [다시]로 한 번 더 시도해 보세요", true, "refusal", detail);
  if (stop === "max_tokens") throw new AiError("답이 길이 제한에 걸려 잘렸습니다", true, "truncated", detail);
  if (!text.trim()) throw new AiError("AI 응답이 비어 있습니다", true, "empty", detail);
  return text;
}

/** HTTP 상태 → 사용자에게 보일 문구 */
export function aiErrorMessage(p: Provider, status: number, body: string): AiError {
  let detail = "";
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string };
    detail = typeof j.error === "string" ? j.error : j.error?.message ?? "";
  } catch { detail = clip(body, 200); }
  const who = providerInfo(p).label;
  const d = `HTTP ${status}: ${clip(detail, 300)}`;
  if (status === 401 || (status === 400 && /api key|api_key/i.test(detail)) || (status === 403 && /key/i.test(detail))) {
    return new AiError(`${who} API 키가 올바르지 않습니다. 설정 > AI 연결에서 키를 확인하세요`, false, "auth", d);
  }
  if (status === 403) return new AiError(`이 키로는 요청할 권한이 없습니다 (${who})`, false, "permission", d);
  if (status === 404) return new AiError(`선택한 모델을 찾을 수 없습니다 (${who}). 설정에서 다른 모델을 고르세요`, false, "model", d);
  if (/credit|balance|billing|quota/i.test(detail) && (status === 400 || status === 402 || status === 429)) {
    return new AiError(`${who} 크레딧(잔액) 또는 사용 한도가 부족합니다. 콘솔에서 결제 상태를 확인하세요`, false, "quota", d);
  }
  if (status === 400) return new AiError(`요청 오류 (${who}): ${detail || "형식이 올바르지 않습니다"}`, false, "badRequest", d);
  if (status === 429) return new AiError("요청이 너무 많거나 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요", true, "rate", d);
  if (status === 529 || status >= 500) return new AiError(`${who} 서버가 바쁩니다. 잠시 후 다시 시도하세요`, true, "server", d);
  return new AiError(`AI 요청 실패 (${who} ${status})`, true, "other", d);
}

/** 형식 강제(스키마) 기능을 거부한 400 오류인지 — 그러면 스키마 없이 다시 보냄 */
export const isSchemaRejection = (e: unknown) =>
  e instanceof AiError && e.code === "badRequest" && /output_config|json_schema|responseJsonSchema|schema|text\.format|Unknown name|structured/i.test(e.detail + e.message);

const schemaOff: Partial<Record<Provider, boolean>> = {}; // 이번 실행 동안 형식 강제를 끈 회사

// ---------------- 호출 ----------------
let seq = 0;

export async function callAi(p: Provider, model: string, r: AiRequest, signal?: AbortSignal): Promise<string> {
  const structured = !!r.schema && !schemaOff[p];
  try {
    return await callOnce(p, model, buildBody(p, model, r, structured), signal);
  } catch (e) {
    if (structured && isSchemaRejection(e)) { // 형식 강제를 지원하지 않는 모델·계정: 끄고 한 번 더
      schemaOff[p] = true;
      return callOnce(p, model, buildBody(p, model, r, false), signal);
    }
    throw e;
  }
}

async function callOnce(p: Provider, model: string, body: unknown, signal?: AbortSignal): Promise<string> {
  const d = window.sajuDesktop;
  if (d) {
    const id = `r${Date.now()}-${++seq}`;
    const onAbort = () => { void d.aiAbort(id); };
    signal?.addEventListener("abort", onAbort);
    try {
      const res = await d.aiRequest(id, p, model, body);
      if (signal?.aborted) throw new DOMException("취소됨", "AbortError");
      if (res.error) throw new AiError(res.error, true, "network", res.error);
      if (res.status !== 200) throw aiErrorMessage(p, res.status, res.body);
      return parseText(p, res.body);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }
  const key = webKey(p);
  if (!key) throw new AiError(`${providerInfo(p).label} 연결이 설정되지 않았습니다. 설정 > AI 연결에서 API 키를 입력하세요`, false);
  let res: Response;
  try {
    res = await fetch(endpoint(p, model), { method: "POST", signal, headers: headers(p, key, true), body: JSON.stringify(body) });
  } catch (e) {
    if ((e as DOMException).name === "AbortError") throw e;
    throw new AiError("AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요", true, "network", String((e as Error).message ?? e));
  }
  const text = await res.text();
  if (!res.ok) throw aiErrorMessage(p, res.status, text);
  return parseText(p, text);
}

/** 연결 테스트: 짧은 요청 하나 */
export async function testConnection(p: Provider, model: string): Promise<void> {
  await callAi(p, model, { system: "짧게 JSON으로 답하세요.", data: "연결 테스트", instruction: '{"ok": true} 를 JSON으로 그대로 답하세요.', maxTokens: 20 });
}

/** 작업 목록을 동시에 limit개씩 실행 */
export async function runLimited<T>(tasks: (() => Promise<T>)[], limit: number): Promise<PromiseSettledResult<T>[]> {
  const out: PromiseSettledResult<T>[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try { out[i] = { status: "fulfilled", value: await tasks[i]() }; } catch (e) { out[i] = { status: "rejected", reason: e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}
