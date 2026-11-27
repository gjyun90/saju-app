import { useEffect, useRef, type ReactNode } from "react";
import { IconClose } from "./Icons";

interface Props {
  title: string;
  onClose(): void;
  children: ReactNode;
  wide?: boolean;
  full?: boolean;
}

/** 가운데 대화상자. 바깥 탭 또는 Esc로 닫힘. 화면 캡처에서는 제외 */
export function Modal({ title, onClose, children, wide, full }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // 열릴 때 한 번만 포커스 이동 (부모가 다시 그려져도 입력 중인 칸의 포커스를 빼앗지 않음)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, []);

  return (
    <div className="backdrop" data-no-capture onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`dialog${wide ? " wide" : ""}${full ? " full" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><IconClose /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
