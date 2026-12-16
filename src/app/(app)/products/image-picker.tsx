"use client";

import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";

export function ImagePicker({
  files,
  onChange,
  multiple = true,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  multiple?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<string[]>([]);

  function handleFiles(list: FileList | null) {
    if (!list) return;
    const arr = Array.from(list);
    const next = multiple ? [...files, ...arr] : arr.slice(0, 1);
    onChange(next);
    setPreviews(next.map((f) => URL.createObjectURL(f)));
  }

  function removeAt(index: number) {
    const next = files.filter((_, i) => i !== index);
    onChange(next);
    setPreviews(next.map((f) => URL.createObjectURL(f)));
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {files.map((file, i) => (
          <div key={i} className="relative size-20 overflow-hidden rounded-md border">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, next/image can't optimize it */}
            <img
              src={previews[i] ?? URL.createObjectURL(file)}
              alt={file.name}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={() => removeAt(i)}
              className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"
            >
              <X className="size-3" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex size-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-muted-foreground hover:bg-accent"
        >
          <ImagePlus className="size-5" />
          <span className="text-[10px]">Снимка</span>
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple={multiple}
        capture="environment"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
    </div>
  );
}
