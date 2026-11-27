// Electron main 프로세스: 창 관리, 화면 캡처 저장, AI 호출, 리포트 PDF
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from "electron";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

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
ipcMain.handle("capture:save", async (event, suggestedName: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { saved: false, error: "창을 찾을 수 없습니다" };
  const image = await win.webContents.capturePage();
  const name = safeName(suggestedName, "사주").slice(0, 80);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "이미지로 저장",
    defaultPath: path.join(app.getPath("pictures"), `${name}.png`),
    filters: [{ name: "PNG 이미지", extensions: ["png"] }],
  });
  if (canceled || !filePath) return { saved: false };
  await writeFile(filePath, image.toPNG());
  return { saved: true, path: filePath };
});

const safeName = (v: unknown, fallback: string) =>
  String(v ?? fallback).replace(/[\\/:*?"<>|\r\n]/g, "_").slice(0, 100) || fallback;

// ---------------- AI 연결 ----------------
// API 키는 OS 암호화 저장소(safeStorage, Windows는 DPAPI)로 암호화해 사용자 데이터 폴더에 저장.
// 화면(렌더러)에는 키를 돌려주지 않고, 요청은 이 메인 프로세스가 대신 보낸다.
const keyFile = () => path.join(app.getPath("userData"), "ai-key.bin");
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

async function readKey(): Promise<string | null> {
  try {
    const buf = await readFile(keyFile());
    if (buf[0] === 0x45 && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf.subarray(1)); // 'E' + 암호문
    if (buf[0] === 0x50) return buf.subarray(1).toString("utf8"); // 'P' + 평문 (암호화를 쓸 수 없는 환경)
  } catch { /* 없음 */ }
  return null;
}

const hint = (k: string) => (k.length > 10 ? `${k.slice(0, 7)}…${k.slice(-4)}` : "저장됨");

async function keyInfo() {
  const k = await readKey();
  return { hasKey: !!k, hint: k ? hint(k) : "", secure: safeStorage.isEncryptionAvailable() };
}

ipcMain.handle("ai:keyInfo", () => keyInfo());

ipcMain.handle("ai:setKey", async (_e, key: unknown) => {
  const k = typeof key === "string" ? key.trim() : "";
  if (!k) await rm(keyFile(), { force: true });
  else if (safeStorage.isEncryptionAvailable()) await writeFile(keyFile(), Buffer.concat([Buffer.from("E"), safeStorage.encryptString(k)]));
  else await writeFile(keyFile(), Buffer.concat([Buffer.from("P"), Buffer.from(k, "utf8")]));
  return keyInfo();
});

const inflight = new Map<string, AbortController>();

ipcMain.handle("ai:messages", async (_e, id: unknown, body: unknown) => {
  const key = await readKey();
  if (!key) return { status: 0, body: "", error: "AI 연결이 설정되지 않았습니다. 설정 > AI 연결에서 API 키를 입력하세요" };
  const ctl = new AbortController();
  const rid = String(id);
  inflight.set(rid, ctl);
  try {
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal: ctl.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body),
    });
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
