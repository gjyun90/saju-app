// 이미지(JPEG) 페이지들로 PDF 만들기 — iPad/브라우저용. 외부 라이브러리 없이 PDF 1.4 구조를 직접 씀
export interface JpegPage { jpeg: Uint8Array; width: number; height: number } // 픽셀 크기

const A4 = { w: 595.28, h: 841.89 }; // pt

export function imagesToPdf(pages: JpegPage[], title = "사주 리포트"): Uint8Array<ArrayBuffer> {
  if (!pages.length) throw new Error("페이지가 없습니다");
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (c: Uint8Array | string) => {
    const b = typeof c === "string" ? enc.encode(c) : c;
    chunks.push(b);
    size += b.length;
  };
  const obj = (n: number, body: string | (() => void)) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    if (typeof body === "string") push(body); else body();
    push("\nendobj\n");
  };
  // 제목은 UTF-16BE 16진 문자열로 (한글)
  const utf16hex = (s: string) => "FEFF" + Array.from(s).map((ch) => {
    const cp = ch.codePointAt(0)!;
    const units = cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp];
    return units.map((u) => u.toString(16).padStart(4, "0").toUpperCase()).join("");
  }).join("");

  push("%PDF-1.4\n%âãÏÓ\n");
  // 1 카탈로그, 2 페이지 목록, 3 정보, 이후 페이지마다 (페이지, 내용, 이미지) 3개
  const pageObj = (i: number) => 4 + i * 3;
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] >>`);
  obj(3, `<< /Title <${utf16hex(title)}> /Producer (saju-map) >>`);
  pages.forEach((p, i) => {
    const n = pageObj(i);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    const content = `q ${A4.w} 0 0 ${A4.h} 0 0 cm /Im0 Do Q`;
    obj(n + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(n + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
  });
  const count = 4 + pages.length * 3;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(new ArrayBuffer(size));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
