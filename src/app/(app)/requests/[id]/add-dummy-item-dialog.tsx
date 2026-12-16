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
import { addDummyItem } from "../actions";
import type { Warehouse } from "@/lib/supabase/types";

export function AddDummyItemDialog({
  open,
  onOpenChange,
  requestId,
  versionId,
  warehouses,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  versionId: string;
  warehouses: Warehouse[];
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [warehouseId, setWarehouseId] = useState("");
  const [isPending, startTransition] = useTransition();

  function reset() {
    setName("");
    setPrice("");
    setQuantity("1");
    setWarehouseId("");
  }

  function submit() {
    if (!name.trim()) {
      toast.error("Името е задължително.");
      return;
    }
    const wh = warehouseId || warehouses[0]?.id;
    if (!wh) {
      toast.error("Няма настроени складове.");
      return;
    }
    const qty = Math.max(1, parseInt(quantity, 10) || 1);
    const priceNum = Math.max(0, Number(price) || 0);

    startTransition(async () => {
      const result = await addDummyItem(versionId, requestId, {
        name: name.trim(),
        price: priceNum,
        quantity: qty,
        warehouseId: wh,
      });
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Dummy продуктът е добавен.");
        reset();
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Добави Dummy продукт</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Заместител без SKU, баркод и снимка — можеш да го замениш с истински продукт по-късно.
          </p>
          <div className="space-y-2">
            <Label htmlFor="dummy-name">Име</Label>
            <Input id="dummy-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="dummy-price">Цена</Label>
              <Input
                id="dummy-price"
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dummy-qty">Бройки</Label>
              <Input
                id="dummy-qty"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
          </div>
          {warehouses.length > 1 && (
            <div className="space-y-2">
              <Label>Склад</Label>
              <Select value={warehouseId || warehouses[0]?.id} onValueChange={setWarehouseId}>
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
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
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
