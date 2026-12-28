"use client";

import React, { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

interface HelpPopoverProps {
  title: string;
  content: string;
}

export function HelpPopover({ title, content }: HelpPopoverProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  return (
    <div ref={ref} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Help: ${title}`}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-text-muted transition hover:bg-surface-3 hover:text-text"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute right-0 top-7 z-40 w-64 rounded-lg border border-border bg-surface p-3 text-left shadow-xl"
        >
          <p className="text-xs font-semibold text-text">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">{content}</p>
        </div>
      )}
    </div>
  );
}
