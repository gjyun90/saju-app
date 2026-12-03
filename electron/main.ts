// Electron main 프로세스: 창 관리, 화면 캡처 저장, AI 호출, 리포트 PDF
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from "electron";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { endpoint, headers, isProvider, type Provider } from "../src/renderer/lib/ai";

const DEV_URL = process.env.VITE_DEV_SERVER_URL;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1194,
    height: 834,
    minWidth: 1024,
    minHeight: 700,
    useContentSize: true,
    backgroundColor: "#F4EFE5",
    title: "사주 분석 지도",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once("ready-to-show", () => win.show());

  // 외부 링크는 기본 브라우저로, 앱 안에서는 다른 페이지로 이동하지 않음
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return;
    e.preventDefault();
  });

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, "../dist/index.html"));
  return win;
}

/** 현재 창을 PNG로 저장. 렌더러가 넘긴 파일명 제안을 기본값으로 사용 */
ipcMain.handle("capture:save", async (event, suggestedName: unknown, png: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { saved: false, error: "창을 찾을 수 없습니다" };
  // 세로로 긴 화면(궁합 등)은 렌더러가 전체를 PNG로 만들어 넘김. 그 외에는 보이는 창을 캡처
  const given = png instanceof Uint8Array && png.length > 8 && png[0] === 0x89 && png[1] === 0x50 ? Buffer.from(png) : null;
  const data = given ?? (await win.webContents.capturePage()).toPNG();
  const name = safeName(suggestedName, "사주").slice(0, 80);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "이미지로 저장",
    defaultPath: path.join(app.getPath("pictures"), `${name}.png`),
    filters: [{ name: "PNG 이미지", extensions: ["png"] }],
  });
  if (canceled || !filePath) return { saved: false };
  await writeFile(filePath, data);
  return { saved: true, path: filePath };
});

const safeName = (v: unknown, fallback: string) =>
  String(v ?? fallback).replace(/[\\/:*?"<>|\r\n]/g, "_").slice(0, 100) || fallback;

// ---------------- AI 연결 ----------------
// API 키는 OS 암호화 저장소(safeStorage, Windows는 DPAPI)로 암호화해 사용자 데이터 폴더에 회사별로 저장.
// 화면(렌더러)에는 키를 돌려주지 않고, 요청은 이 메인 프로세스가 대신 보낸다.
const keyFile = (p: Provider) => path.join(app.getPath("userData"), `ai-key-${p}.bin`);
const legacyKeyFile = () => path.join(app.getPath("userData"), "ai-key.bin"); // 1단계(Claude 전용)

async function readKeyFile(file: string): Promise<string | null> {
  try {
    const buf = await readFile(file);
    if (buf[0] === 0x45 && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf.subarray(1)); // 'E' + 암호문
    if (buf[0] === 0x50) return buf.subarray(1).toString("utf8"); // 'P' + 평문 (암호화를 쓸 수 없는 환경)
  } catch { /* 없음 */ }
  return null;
}

async function writeKey(p: Provider, k: string | null): Promise<void> {
  if (!k) {
    await rm(keyFile(p), { force: true });
    if (p === "anthropic") await rm(legacyKeyFile(), { force: true });
  } else if (safeStorage.isEncryptionAvailable()) {
    await writeFile(keyFile(p), Buffer.concat([Buffer.from("E"), safeStorage.encryptString(k)]));
  } else {
    await writeFile(keyFile(p), Buffer.concat([Buffer.from("P"), Buffer.from(k, "utf8")]));
  }
}

async function readKey(p: Provider): Promise<string | null> {
  const k = await readKeyFile(keyFile(p));
  if (k || p !== "anthropic") return k;
  const old = await readKeyFile(legacyKeyFile());
  if (old) { await writeKey(p, old); await rm(legacyKeyFile(), { force: true }); }
  return old;
}

const hint = (k: string) => (k.length > 10 ? `${k.slice(0, 7)}…${k.slice(-4)}` : "저장됨");

async function keyInfo(p: Provider) {
  const k = await readKey(p);
  return { hasKey: !!k, hint: k ? hint(k) : "", secure: safeStorage.isEncryptionAvailable() };
}

const providerOf = (v: unknown): Provider => {
  if (!isProvider(v)) throw new Error("알 수 없는 AI 제공사");
  return v;
};

ipcMain.handle("ai:keyInfo", (_e, p: unknown) => keyInfo(providerOf(p)));

ipcMain.handle("ai:setKey", async (_e, p: unknown, key: unknown) => {
  const prov = providerOf(p);
  await writeKey(prov, typeof key === "string" && key.trim() ? key.trim() : null);
  return keyInfo(prov);
});

const inflight = new Map<string, AbortController>();

ipcMain.handle("ai:request", async (_e, id: unknown, p: unknown, model: unknown, body: unknown) => {
  let prov: Provider, url: string;
  try {
    prov = providerOf(p);
    url = endpoint(prov, String(model));
  } catch (err) {
    return { status: 0, body: "", error: (err as Error).message };
  }
  const key = await readKey(prov);
  if (!key) return { status: 0, body: "", error: "AI 연결이 설정되지 않았습니다. 설정 > AI 연결에서 API 키를 입력하세요" };
  const ctl = new AbortController();
  const rid = String(id);
  inflight.set(rid, ctl);
  try {
    const res = await fetch(url, { method: "POST", signal: ctl.signal, headers: headers(prov, key, false), body: JSON.stringify(body) });
    return { status: res.status, body: await res.text() };
  } catch (err) {
    if (ctl.signal.aborted) return { status: 0, body: "", error: "취소됨" };
    return { status: 0, body: "", error: `AI 서버에 연결하지 못했습니다 (${(err as Error).message})` };
  } finally {
    inflight.delete(rid);
  }
});

ipcMain.handle("ai:abort", (_e, id: unknown) => { inflight.get(String(id))?.abort(); });

// ---------------- 리포트 PDF ----------------
// 화면이 인쇄용 레이아웃(A4 페이지만 보이는 @media print)을 준비한 뒤 호출. 글자가 살아 있는 PDF를 만든다.
ipcMain.handle("report:pdf", async (event, suggestedName: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { saved: false, error: "창을 찾을 수 없습니다" };
  try {
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: "A4",
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    const name = safeName(suggestedName, "사주리포트.pdf").replace(/(\.pdf)?$/i, ".pdf");
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: "사주 리포트 저장",
      defaultPath: path.join(app.getPath("documents"), name),
      filters: [{ name: "PDF 문서", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { saved: false };
    await writeFile(filePath, pdf);
    return { saved: true, path: filePath };
  } catch (err) {
    return { saved: false, error: (err as Error).message };
  }
});

ipcMain.handle("shell:showItem", (_e, p: unknown) => { if (typeof p === "string" && p) shell.showItemInFolder(p); });

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
