"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Warehouse as WarehouseIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { createWarehouse, deleteWarehouse, updateWarehouse } from "./actions";
import type { Warehouse } from "@/lib/supabase/types";
import { WAREHOUSE_COLORS, warehouseColorFallback } from "@/lib/warehouse-colors";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

export function SettingsClient({ warehouses: initialWarehouses }: { warehouses: Warehouse[] }) {
  const [warehouses, setWarehouses] = useState(initialWarehouses);
  const [drafts, setDrafts] = useState<Record<string, { name?: string; sku_prefix?: string; barcode_prefix?: string }>>(
    {}
  );
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<Warehouse | null>(null);
  const [isPending, startTransition] = useTransition();

  function setDraft(id: string, field: "name" | "sku_prefix" | "barcode_prefix", value: string) {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));
  }

  function commit(warehouse: Warehouse, field: "name" | "sku_prefix" | "barcode_prefix", value: string) {
    setDrafts((d) => {
      const next = { ...d };
      if (next[warehouse.id]) {
        const rest = { ...next[warehouse.id] };
        delete rest[field];
        next[warehouse.id] = rest;
      }
      return next;
    });
    const current = warehouse[field] ?? "";
    if (value === current) return;

    setWarehouses((prev) => prev.map((w) => (w.id === warehouse.id ? { ...w, [field]: value || null } : w)));
    startTransition(async () => {
      const result = await updateWarehouse(warehouse.id, { [field]: value });
      if (result.error) toast.error(result.error);
    });
  }

  function setColor(warehouse: Warehouse, key: string) {
    if (warehouse.color === key) return;
    setWarehouses((prev) => prev.map((w) => (w.id === warehouse.id ? { ...w, color: key } : w)));
    startTransition(async () => {
      const result = await updateWarehouse(warehouse.id, { color: key });
      if (result.error) toast.error(result.error);
    });
  }

  function addWarehouse() {
    if (!newName.trim()) {
      toast.error("Въведете име на склада.");
      return;
    }
    startTransition(async () => {
      const result = await createWarehouse(newName);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Складът е добавен.");
        setAddOpen(false);
        setNewName("");
        if (result.id) {
          setWarehouses((prev) => [
            ...prev,
            {
              id: result.id!,
              name: newName.trim(),
              sku_prefix: null,
              barcode_prefix: null,
              color: null,
              sort_order: prev.length,
              created_at: new Date().toISOString(),
            },
          ]);
        }
      }
    });
  }

  function confirmDelete() {
    if (!deleting) return;
    const warehouse = deleting;
    setDeleting(null);
    setWarehouses((prev) => prev.filter((w) => w.id !== warehouse.id));
    startTransition(async () => {
      const result = await deleteWarehouse(warehouse.id);
      if (result.error) toast.error(result.error);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Настройки</h1>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <WarehouseIcon className="size-4" />
            Складове
          </CardTitle>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" />
            Нов склад
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Префиксите се добавят автоматично пред SKU и Barcode на продукта, когато го поръчваш за
            съответния склад в заявка.
          </p>
          {warehouses.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Няма добавени складове.</p>
          ) : (
            <div className="space-y-2">
              {warehouses.map((w) => {
                const activeColorKey = w.color ?? warehouseColorFallback(w.name)?.key ?? null;
                return (
                <div key={w.id} className="space-y-3 rounded-md border p-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Име на склада</Label>
                      <Input
                        value={drafts[w.id]?.name ?? w.name}
                        onChange={(e) => setDraft(w.id, "name", e.target.value)}
                        onBlur={(e) => commit(w, "name", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">SKU префикс</Label>
                      <Input
                        placeholder="напр. SK-"
                        value={drafts[w.id]?.sku_prefix ?? w.sku_prefix ?? ""}
                        onChange={(e) => setDraft(w.id, "sku_prefix", e.target.value)}
                        onBlur={(e) => commit(w, "sku_prefix", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Barcode префикс</Label>
                      <Input
                        placeholder="напр. SK-"
                        value={drafts[w.id]?.barcode_prefix ?? w.barcode_prefix ?? ""}
                        onChange={(e) => setDraft(w.id, "barcode_prefix", e.target.value)}
                        onBlur={(e) => commit(w, "barcode_prefix", e.target.value)}
                      />
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setDeleting(w)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Цвят на склада в заявките</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {WAREHOUSE_COLORS.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          title={c.label}
                          onClick={() => setColor(w, c.key)}
                          className={cn(
                            "flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition",
                            c.swatch,
                            activeColorKey === c.key ? "ring-2 ring-foreground" : "hover:opacity-80"
                          )}
                        >
                          {activeColorKey === c.key && <Check className="size-4 text-white" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Нов склад</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Име на склада</Label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="напр. Полша"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Отказ
            </Button>
            <Button onClick={addWarehouse} disabled={isPending}>
              Добави
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Изтриване на склад</AlertDialogTitle>
            <AlertDialogDescription>
              Сигурни ли сте, че искате да изтриете склад „{deleting?.name}“? Вече създадени заявки с
              този склад ще запазят данните си, но няма да можете да поръчвате занапред за него.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete} disabled={isPending}>
              Изтрий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
