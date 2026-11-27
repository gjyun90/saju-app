// preload: 렌더러에 최소한의 기능만 노출 (API 키는 렌더러로 돌려주지 않음)
import { contextBridge, ipcRenderer } from "electron";

export interface AiKeyInfo { hasKey: boolean; hint: string; secure: boolean }
export interface AiRawResponse { status: number; body: string; error?: string }

export interface SajuDesktopApi {
  platform: "electron";
  saveScreenshot(suggestedName: string): Promise<{ saved: boolean; path?: string; error?: string }>;
  aiKeyInfo(): Promise<AiKeyInfo>;
  aiSetKey(key: string | null): Promise<AiKeyInfo>;
  aiMessages(id: string, body: unknown): Promise<AiRawResponse>;
  aiAbort(id: string): Promise<void>;
  saveReportPdf(suggestedName: string): Promise<{ saved: boolean; path?: string; error?: string }>;
  showItemInFolder(path: string): Promise<void>;
}

const api: SajuDesktopApi = {
  platform: "electron",
  saveScreenshot: (suggestedName) => ipcRenderer.invoke("capture:save", suggestedName),
  aiKeyInfo: () => ipcRenderer.invoke("ai:keyInfo"),
  aiSetKey: (key) => ipcRenderer.invoke("ai:setKey", key),
  aiMessages: (id, body) => ipcRenderer.invoke("ai:messages", id, body),
  aiAbort: (id) => ipcRenderer.invoke("ai:abort", id),
  saveReportPdf: (suggestedName) => ipcRenderer.invoke("report:pdf", suggestedName),
  showItemInFolder: (path) => ipcRenderer.invoke("shell:showItem", path),
};

contextBridge.exposeInMainWorld("sajuDesktop", api);
