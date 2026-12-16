"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { productImagePublicUrl } from "@/lib/storage";

export function ImageCarouselDialog({
  open,
  onOpenChange,
  storagePaths,
  title,
  startIndex = 0,
  info,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storagePaths: string[];
  title: string;
  startIndex?: number;
  info?: React.ReactNode;
}) {
  const [index, setIndex] = useState(startIndex);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset to the requested slide whenever the dialog reopens
    if (open) setIndex(startIndex);
  }, [open, startIndex]);

  const total = storagePaths.length;
  const current = storagePaths[index];
  const url = productImagePublicUrl(current);

  function prev() {
    setIndex((i) => (i - 1 + total) % total);
  }
  function next() {
    setIndex((i) => (i + 1) % total);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto p-0 sm:max-w-3xl lg:max-w-4xl xl:max-w-5xl">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div className="relative flex aspect-square max-h-[60vh] w-full items-center justify-center bg-muted">
          {url ? (
            <Image
              src={url}
              alt={title}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 768px, (max-width: 1280px) 1024px, 1152px"
              className="object-contain"
            />
          ) : (
            <ImageOff className="size-10 text-muted-foreground" />
          )}
          {total > 1 && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full"
                onClick={prev}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full"
                onClick={next}
              >
                <ChevronRight className="size-4" />
              </Button>
              <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
                {index + 1} / {total}
              </span>
            </>
          )}
        </div>
        <div className="space-y-2 px-4 pb-4 pt-3">
          <p className="text-sm font-medium">{title}</p>
          {info}
        </div>
      </DialogContent>
    </Dialog>
  );
}
