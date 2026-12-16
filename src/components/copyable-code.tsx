"use client";

import { toast } from "sonner";
import { Copy } from "lucide-react";

export function CopyableCode({ label, value }: { label: string; value: string }) {
  function copy(e: React.MouseEvent) {
    e.stopPropagation();
    navigator.clipboard
      .writeText(value)
      .then(() => toast.success(`${label} копиран: ${value}`))
      .catch(() => toast.error("Копирането не бе възможно."));
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={`Копирай ${label}`}
      className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-tight hover:bg-accent"
    >
      {value}
      <Copy className="size-2.5 shrink-0 opacity-60" />
    </button>
  );
}
