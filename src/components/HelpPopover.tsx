"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

interface HelpPopoverProps {
  title: string;
  content: string;
}

const WIDTH = 256;
const MARGIN = 8;

export function HelpPopover({ title, content }: HelpPopoverProps) {
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const noteId = useId();
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => setPosition(null);
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (open) return setPosition(null);
    const button = e.currentTarget.getBoundingClientRect();
    const left = Math.max(MARGIN, Math.min(button.right - WIDTH, window.innerWidth - WIDTH - MARGIN));
    const below = button.bottom < window.innerHeight * 0.65;
    setPosition({
      width: WIDTH,
      left,
      ...(below ? { top: button.bottom + 6 } : { bottom: window.innerHeight - button.top + 6 }),
    });
  };

  return (
    <span ref={ref} className="inline-flex items-center">
      <button
        type="button"
        onClick={toggle}
        aria-label={`Help: ${title}`}
        aria-expanded={open}
        aria-describedby={open ? noteId : undefined}
        className="-my-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-text-muted transition hover:bg-surface-3 hover:text-text"
      >
        <HelpCircle className="h-4 w-4" />
      </button>
      {open && (
        <span
          id={noteId}
          role="note"
          style={position}
          className="fixed z-40 block rounded-lg border border-border bg-surface p-3 text-left normal-case tracking-normal shadow-xl"
        >
          <span className="block text-xs font-semibold text-text">{title}</span>
          <span className="mt-1 block text-xs font-normal leading-relaxed text-text-muted">{content}</span>
        </span>
      )}
    </span>
  );
}
