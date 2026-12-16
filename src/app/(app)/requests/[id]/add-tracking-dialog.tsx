"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addTrackings } from "../actions";
import type { RequestTracking, Warehouse } from "@/lib/supabase/types";

export function AddTrackingDialog({
  open,
  onOpenChange,
  requestId,
  warehouses,
  defaultWarehouseId,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  warehouses: Warehouse[];
  defaultWarehouseId?: string;
  onAdded: (trackings: RequestTracking[]) => void;
}) {
  const [numbers, setNumbers] = useState("");
  const [packages, setPackages] = useState("1");
  const [warehouseId, setWarehouseId] = useState("");
  const [isPending, startTransition] = useTransition();

  const selectedWarehouseId = warehouseId || defaultWarehouseId || warehouses[0]?.id || "";

  function submit() {
    if (!selectedWarehouseId) {
      toast.error("Избери склад.");
      return;
    }
    if (!numbers.trim()) {
      toast.error("Въведи тракинг номер.");
      return;
    }
    const packagesNum = parseInt(packages, 10);
    if (!packagesNum || packagesNum < 1) {
      toast.error("Въведи брой пакети (число над 0).");
      return;
    }
    startTransition(async () => {
      const result = await addTrackings(requestId, selectedWarehouseId, numbers, packagesNum);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      const added = result.trackings ?? [];
      onAdded(added);
      toast.success(added.length > 1 ? `Добавени са ${added.length} тракинга.` : "Тракингът е добавен.");
      setNumbers("");
      setPackages("1");
      onOpenChange(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setNumbers("");
          setPackages("1");
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Добави тракинг</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Склад</Label>
            <Select value={selectedWarehouseId} onValueChange={setWarehouseId}>
              <SelectTrigger>
                <SelectValue placeholder="Избери склад" />
              </SelectTrigger>
              <SelectContent>
                {warehouses.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tracking-numbers">Тракинг номер</Label>
            <Textarea
              id="tracking-numbers"
              value={numbers}
              onChange={(e) => setNumbers(e.target.value)}
              rows={3}
              autoFocus
              placeholder="Тракинг номер. За няколко — всеки на нов ред или със запетая"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tracking-packages">Брой пакети</Label>
            <Input
              id="tracking-packages"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              className="w-28"
              value={packages}
              onChange={(e) => setPackages(e.target.value.replace(/\D/g, ""))}
            />
            <p className="text-xs text-muted-foreground">
              Само цифри. Ако въведеш няколко номера, бройката важи за всеки от тях.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Отказ
          </Button>
          <Button onClick={submit} disabled={isPending}>
            Добави
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
