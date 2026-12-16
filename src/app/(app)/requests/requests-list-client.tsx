"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Archive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { RequestListTable } from "./request-list-table";
import { archiveRequests, deleteRequest } from "./actions";
import type { RequestOverviewRow, RequestTracking, Warehouse } from "@/lib/supabase/types";

export function RequestsListClient({
  initialRows,
  profilesMap,
  isAdmin,
  trackingsByRequest,
  warehouses,
}: {
  initialRows: RequestOverviewRow[];
  profilesMap: Record<string, string>;
  isAdmin: boolean;
  trackingsByRequest: Record<string, RequestTracking[]>;
  warehouses: Warehouse[];
}) {
  const [rows, setRows] = useState(initialRows);
  const [deleting, setDeleting] = useState<RequestOverviewRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);
  const [isBulkArchiving, setIsBulkArchiving] = useState(false);
  const [isPending, startTransition] = useTransition();

  function confirmDelete() {
    if (!deleting) return;
    startTransition(async () => {
      const result = await deleteRequest(deleting.request_id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Заявката е преместена в кошчето.");
        setRows((rs) => rs.filter((r) => r.request_id !== deleting.request_id));
      }
      setDeleting(null);
    });
  }

  function toggleSelect(id: string, checked: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((s) => (s.size === rows.length ? new Set() : new Set(rows.map((r) => r.request_id))));
  }

  async function confirmBulkArchive() {
    setIsBulkArchiving(true);
    const ids = Array.from(selected);
    const result = await archiveRequests(ids);
    if (result.error) {
      toast.error(result.error);
    } else {
      toast.success(`Архивирани ${ids.length} заявки.`);
      setRows((rs) => rs.filter((r) => !selected.has(r.request_id)));
      setSelected(new Set());
    }
    setIsBulkArchiving(false);
    setBulkArchiveOpen(false);
  }

  return (
    <>
      {isAdmin && selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
          <span className="font-medium">Избрани: {selected.size}</span>
          <Button variant="outline" size="sm" onClick={toggleSelectAll}>
            {selected.size === rows.length ? "Размаркирай всички" : "Маркирай всички"}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setBulkArchiveOpen(true)}>
            <Archive className="size-3.5" />
            Архивирай избраните
          </Button>
          <Button variant="ghost" size="icon" className="ml-auto" onClick={() => setSelected(new Set())}>
            <X className="size-4" />
          </Button>
        </div>
      )}

      <RequestListTable
        rows={rows}
        profilesMap={profilesMap}
        onDelete={isAdmin ? setDeleting : undefined}
        selected={isAdmin ? selected : undefined}
        onToggleSelect={isAdmin ? toggleSelect : undefined}
        trackingsByRequest={trackingsByRequest}
        warehouses={warehouses}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Преместване в кошчето</AlertDialogTitle>
            <AlertDialogDescription>
              Заявка „{deleting?.name}“ ще бъде преместена в кошчето. Можеш да я възстановиш
              оттам, или да я изтриеш окончателно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} disabled={isPending}>
              Премести в кошчето
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkArchiveOpen} onOpenChange={setBulkArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивиране на {selected.size} заявки</AlertDialogTitle>
            <AlertDialogDescription>
              Архивираните заявки изчезват от основния списък (и не се виждат от потребители),
              но остават достъпни от Архив, откъдето могат да се възстановят.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={confirmBulkArchive} disabled={isBulkArchiving}>
              Архивирай
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
