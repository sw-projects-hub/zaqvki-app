"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDateTime, formatMoney } from "@/lib/format";
import { permanentlyDeleteRequest, restoreRequest } from "../actions";
import type { TrashedRequestRow } from "./page";

export function TrashClient({
  rows: initialRows,
  profilesMap,
}: {
  rows: TrashedRequestRow[];
  profilesMap: Record<string, string>;
}) {
  const [rows, setRows] = useState(initialRows);
  const [permanentTarget, setPermanentTarget] = useState<TrashedRequestRow | null>(null);
  const [isPending, startTransition] = useTransition();

  function restore(row: TrashedRequestRow) {
    startTransition(async () => {
      const result = await restoreRequest(row.request.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Заявката е възстановена.");
        setRows((rs) => rs.filter((r) => r.request.id !== row.request.id));
      }
    });
  }

  function confirmPermanentDelete() {
    if (!permanentTarget) return;
    startTransition(async () => {
      const result = await permanentlyDeleteRequest(permanentTarget.request.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Заявката е изтрита окончателно.");
        setRows((rs) => rs.filter((r) => r.request.id !== permanentTarget.request.id));
      }
      setPermanentTarget(null);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/requests">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-xl font-semibold">Кошче на заявките</h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} изтрити заявки. Възстанови ги или ги изтрий окончателно.
          </p>
        </div>
      </div>

      {rows.length === 0 && (
        <p className="py-12 text-center text-sm text-muted-foreground">Кошчето е празно.</p>
      )}

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.request.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <div>
              <p className="font-medium">
                №{row.request.request_number} · {row.latestVersion?.name ?? "—"}
                {row.latestVersion && (
                  <Badge variant="outline" className="ml-2">
                    {formatMoney(row.latestVersion.budget)}
                  </Badge>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                Изтрита от {profilesMap[row.request.deleted_by ?? ""] ?? "—"} ·{" "}
                {formatDateTime(row.request.deleted_at)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => restore(row)} disabled={isPending}>
                <RotateCcw className="size-3.5" />
                Възстанови
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setPermanentTarget(row)}
                disabled={isPending}
              >
                <Trash2 className="size-3.5" />
                Изтрий окончателно
              </Button>
            </div>
          </div>
        ))}
      </div>

      <AlertDialog open={!!permanentTarget} onOpenChange={(o) => !o && setPermanentTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Окончателно изтриване</AlertDialogTitle>
            <AlertDialogDescription>
              Заявка „{permanentTarget?.latestVersion?.name}“ ще бъде изтрита завинаги. Това
              действие не може да се отмени.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={confirmPermanentDelete} disabled={isPending}>
              Изтрий завинаги
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
