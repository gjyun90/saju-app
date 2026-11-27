// AI 연결: Claude(Anthropic), ChatGPT(OpenAI), Gemini(Google)
// - Windows(Electron): 키는 OS 암호화 저장소에, 호출은 메인 프로세스에서 (화면 코드에 키가 남지 않음)
// - iPad/브라우저: 키는 이 기기 브라우저 저장소에, 호출은 브라우저에서 직접 (세 회사 모두 브라우저 호출 허용)

export type Provider = "anthropic" | "openai" | "gemini";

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

/** 2026-11 기준 각 회사 문서의 모델과 가격 */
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
  {
    id: "openai", label: "ChatGPT", keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…",
    defaultModel: "gpt-6.2-sol",
    models: [
      { id: "gpt-6-luna", label: "빠름", name: "GPT-6 Luna", inUsd: 0.1, outUsd: 0.5 },
      { id: "gpt-6.2-sol", label: "균형", name: "GPT-6.2 Sol", inUsd: 2, outUsd: 10 },
      { id: "gpt-6.2-astra", label: "고품질", name: "GPT-6.2 Astra", inUsd: 8, outUsd: 40 },
    ],
  },
  {
    id: "gemini", label: "Gemini", keyUrl: "https://aistudio.google.com/apikey", keyHint: "AIza…",
    defaultModel: "gemini-3.8-flash",
    models: [
      { id: "gemini-3.5-flash-lite", label: "빠름", name: "3.5 Flash-Lite", inUsd: null, outUsd: null },
      { id: "gemini-3.8-flash", label: "균형", name: "3.8 Flash", inUsd: null, outUsd: null },
      { id: "gemini-4-argon", label: "고품질", name: "4 Argon", inUsd: null, outUsd: null },
    ],
  },
];

export const providerInfo = (p: Provider) => PROVIDERS.find((x) => x.id === p)!;
export const modelInfo = (p: Provider, id: string) => {
  const pi = providerInfo(p);
  return pi.models.find((m) => m.id === id) ?? pi.models.find((m) => m.id === pi.defaultModel)!;
};
export const modelText = (p: Provider, id: string) => `${providerInfo(p).label} ${modelInfo(p, id).name}`;
export const isProvider = (v: unknown): v is Provider => v === "anthropic" || v === "openai" || v === "gemini";

export interface KeyInfo { hasKey: boolean; hint: string; secure: boolean }

export interface AiRequest {
  system: string;
  data: string;        // 항목마다 같은 사주 데이터 (앞부분 고정 → 캐시)
  instruction: string; // 항목별 요청
  maxTokens: number;   // 보이는 답의 상한
}

export const keyHint = (k: string) => (k.length > 10 ? `${k.slice(0, 7)}…${k.slice(-4)}` : "저장됨");

// ---------------- 선택 저장 ----------------
const PROVIDER_STORE = "saju.ai.provider";
const modelStore = (p: Provider) => `saju.ai.model.${p}`;
const keyStore = (p: Provider) => `saju.ai.key.${p}`;
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } },
};

export function loadProvider(): Provider {
  const v = ls.get(PROVIDER_STORE);
  return isProvider(v) ? v : "anthropic";
}
export const saveProvider = (p: Provider) => { ls.set(PROVIDER_STORE, p); };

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
const GEMINI_THINKING: Record<string, string> = { "gemini-3.5-flash-lite": "minimal" };

/** 회사별 요청 주소 (Gemini는 모델이 주소에 들어감) */
export function endpoint(p: Provider, model: string): string {
  if (p === "anthropic") return "https://api.anthropic.com/v1/messages";
  if (p === "openai") return "https://api.openai.com/v1/responses";
  if (!/^[a-z0-9][a-z0-9.\-]*$/.test(model)) throw new Error("모델 이름이 올바르지 않습니다");
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

/** 회사별 요청 본문. 사주 데이터를 앞에 두어 항목별 호출에서 캐시되게 함 */
export function buildBody(p: Provider, model: string, r: AiRequest): unknown {
  if (p === "anthropic") {
    return {
      model, max_tokens: r.maxTokens,
      system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: [
        { type: "text", text: r.data, cache_control: { type: "ephemeral" } },
        { type: "text", text: r.instruction },
      ] }],
    };
  }
  if (p === "openai") {
    return {
      model,
      instructions: r.system,
      input: [{ role: "user", content: [{ type: "input_text", text: r.data }, { type: "input_text", text: r.instruction }] }],
      reasoning: { effort: "low" },
      max_output_tokens: r.maxTokens * 2 + 2000, // 생각(추론) 토큰 포함 상한
      text: { format: { type: "json_object" } },
    };
  }
  return {
    systemInstruction: { parts: [{ text: r.system }] },
    contents: [{ role: "user", parts: [{ text: r.data }, { text: r.instruction }] }],
    generationConfig: {
      maxOutputTokens: r.maxTokens * 2 + 2000, // 생각 토큰 포함 상한
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: GEMINI_THINKING[model] ?? "low" },
    },
  };
}

export function headers(p: Provider, key: string, browser: boolean): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (p === "anthropic") {
    h["x-api-key"] = key;
    h["anthropic-version"] = "2023-06-01";
    if (browser) h["anthropic-dangerous-direct-browser-access"] = "true";
  } else if (p === "openai") {
    h.authorization = `Bearer ${key}`;
  } else {
    h["x-goog-api-key"] = key;
  }
  return h;
}

export class AiError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

/** 회사별 응답 → 글 */
export function parseText(p: Provider, json: string): string {
  const r = JSON.parse(json) as Record<string, unknown>;
  let text = "";
  let cut = false;
  if (p === "anthropic") {
    const c = (r.content ?? []) as { type: string; text?: string }[];
    text = c.filter((x) => x.type === "text").map((x) => x.text ?? "").join("");
    cut = r.stop_reason === "max_tokens";
  } else if (p === "openai") {
    if (typeof r.output_text === "string") text = r.output_text;
    else {
      const out = (r.output ?? []) as { type: string; content?: { type: string; text?: string }[] }[];
      text = out.filter((o) => o.type === "message").flatMap((o) => o.content ?? []).filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
    }
    cut = r.status === "incomplete";
  } else {
    const cands = (r.candidates ?? []) as { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    const c0 = cands[0];
    text = (c0?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? "").join("");
    cut = c0?.finishReason === "MAX_TOKENS";
    if (!text && c0?.finishReason && c0.finishReason !== "STOP") throw new AiError(`AI가 답을 멈췄습니다 (${c0.finishReason})`, true);
  }
  if (!text) throw new AiError(cut ? "답이 길이 제한에 걸려 잘렸습니다. 다시 시도하세요" : "AI 응답이 비어 있습니다", true);
  return text;
}

/** HTTP 상태 → 사용자에게 보일 문구 */
export function aiErrorMessage(p: Provider, status: number, body: string): AiError {
  let detail = "";
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string };
    detail = typeof j.error === "string" ? j.error : j.error?.message ?? "";
  } catch { /* 무시 */ }
  const who = providerInfo(p).label;
  if (status === 401 || (status === 400 && /api key|api_key/i.test(detail)) || (status === 403 && /key/i.test(detail))) {
    return new AiError(`${who} API 키가 올바르지 않습니다. 설정 > AI 연결에서 키를 확인하세요`, false);
  }
  if (status === 403) return new AiError(`이 키로는 요청할 권한이 없습니다 (${who})`, false);
  if (status === 404) return new AiError(`선택한 모델을 찾을 수 없습니다 (${who}). 설정에서 다른 모델을 고르세요`, false);
  if (/credit|balance|billing|quota/i.test(detail) && (status === 400 || status === 402 || status === 429)) {
    return new AiError(`${who} 크레딧(잔액) 또는 사용 한도가 부족합니다. 콘솔에서 결제 상태를 확인하세요`, false);
  }
  if (status === 400) return new AiError(`요청 오류 (${who}): ${detail || "형식이 올바르지 않습니다"}`, false);
  if (status === 429) return new AiError("요청이 너무 많거나 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요", true);
  if (status === 529 || status >= 500) return new AiError(`${who} 서버가 바쁩니다. 잠시 후 다시 시도하세요`, true);
  return new AiError(`AI 요청 실패 (${who} ${status})`, true);
}

// ---------------- 호출 ----------------
let seq = 0;

export async function callAi(p: Provider, model: string, r: AiRequest, signal?: AbortSignal): Promise<string> {
  const body = buildBody(p, model, r);
  const d = window.sajuDesktop;
  if (d) {
    const id = `r${Date.now()}-${++seq}`;
    const onAbort = () => { void d.aiAbort(id); };
    signal?.addEventListener("abort", onAbort);
    try {
      const res = await d.aiRequest(id, p, model, body);
      if (signal?.aborted) throw new DOMException("취소됨", "AbortError");
      if (res.error) throw new AiError(res.error, true);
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
    throw new AiError("AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요", true);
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
