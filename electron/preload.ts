// preload: 렌더러에 최소한의 기능만 노출 (API 키는 렌더러로 돌려주지 않음)
import { contextBridge, ipcRenderer } from "electron";

export interface AiKeyInfo { hasKey: boolean; hint: string; secure: boolean }
export interface AiRawResponse { status: number; body: string; error?: string }

export interface SajuDesktopApi {
  platform: "electron";
  /** png를 넘기면 그 이미지를 저장(세로로 긴 화면), 없으면 현재 창을 캡처 */
  saveScreenshot(suggestedName: string, png?: Uint8Array): Promise<{ saved: boolean; path?: string; error?: string }>;
  aiKeyInfo(provider: string): Promise<AiKeyInfo>;
  aiSetKey(provider: string, key: string | null): Promise<AiKeyInfo>;
  aiRequest(id: string, provider: string, model: string, body: unknown): Promise<AiRawResponse>;
  aiAbort(id: string): Promise<void>;
  saveReportPdf(suggestedName: string): Promise<{ saved: boolean; path?: string; error?: string }>;
  showItemInFolder(path: string): Promise<void>;
}

const api: SajuDesktopApi = {
  platform: "electron",
  saveScreenshot: (suggestedName, png) => ipcRenderer.invoke("capture:save", suggestedName, png),
  aiKeyInfo: (provider) => ipcRenderer.invoke("ai:keyInfo", provider),
  aiSetKey: (provider, key) => ipcRenderer.invoke("ai:setKey", provider, key),
  aiRequest: (id, provider, model, body) => ipcRenderer.invoke("ai:request", id, provider, model, body),
  aiAbort: (id) => ipcRenderer.invoke("ai:abort", id),
  saveReportPdf: (suggestedName) => ipcRenderer.invoke("report:pdf", suggestedName),
  showItemInFolder: (path) => ipcRenderer.invoke("shell:showItem", path),
};

contextBridge.exposeInMainWorld("sajuDesktop", api);
