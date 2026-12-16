"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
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
import { createRequest } from "../actions";

export function NewRequestForm({ suggestedNumber }: { suggestedNumber: number }) {
  const [name, setName] = useState("");
  const [budget, setBudget] = useState("");
  const [requestNumber, setRequestNumber] = useState(String(suggestedNumber));
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function submit(force = false) {
    if (!name.trim()) {
      toast.error("Въведете име на заявката.");
      return;
    }
    const num = parseInt(requestNumber, 10);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error("Въведете валиден номер на заявка.");
      return;
    }
    startTransition(async () => {
      const result = await createRequest(name, Number(budget) || 0, num, force);
      if (result?.duplicateNumber) {
        setDuplicateOpen(true);
      } else if (result?.error) {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="mx-auto max-w-md">
      <Card>
        <CardHeader>
          <CardTitle>Нова заявка</CardTitle>
          <CardDescription>Задайте номер, име и бюджет, после добавете продукти.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="r-number">Номер на заявката</Label>
            <Input
              id="r-number"
              type="number"
              min={1}
              value={requestNumber}
              onChange={(e) => setRequestNumber(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Предложен следващ номер: {suggestedNumber}. Можете да го промените.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="r-name">Име на заявката</Label>
            <Input
              id="r-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="напр. Зареждане Outlet - Август"
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="r-budget">Общ бюджет ($)</Label>
            <Input
              id="r-budget"
              type="number"
              step="0.01"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <Button className="w-full" onClick={() => submit(false)} disabled={isPending}>
            {isPending ? "Създаване..." : "Създай заявка"}
          </Button>
        </CardContent>
      </Card>

      <AlertDialog open={duplicateOpen} onOpenChange={setDuplicateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Номерът вече се използва</AlertDialogTitle>
            <AlertDialogDescription>
              Вече има заявка с номер {requestNumber}. Искате ли да продължите и да създадете нова
              заявка със същия номер?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDuplicateOpen(false);
                submit(true);
              }}
              disabled={isPending}
            >
              Продължи със същия номер
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
