"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Badge } from "@/components/ui/badge";
import { createCategory, deleteCategory, updateCategory, updateCategoryDimension } from "./actions";
import type { Category } from "@/lib/supabase/types";

type DimensionField = "length_cm" | "width_cm" | "height_cm" | "weight_kg" | "min_sale_price_eur";

export function CategoriesClient({
  categories,
  productCounts,
  isAdmin,
}: {
  categories: Category[];
  productCounts: Record<string, number>;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [tagRules, setTagRules] = useState("");
  const [isPending, startTransition] = useTransition();

  function openCreate() {
    setName("");
    setTagRules("");
    setCreating(true);
  }

  function openEdit(cat: Category) {
    setName(cat.name);
    setTagRules(cat.tag_rules.join(", "));
    setEditing(cat);
  }

  function submitCreate() {
    startTransition(async () => {
      const result = await createCategory(name, tagRules);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Категорията е добавена.");
        setCreating(false);
      }
    });
  }

  function submitEdit() {
    if (!editing) return;
    startTransition(async () => {
      const result = await updateCategory(editing.id, name, tagRules);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Категорията е обновена.");
        setEditing(null);
      }
    });
  }

  function saveDimension(cat: Category, field: DimensionField, raw: string) {
    const value = raw.trim() === "" ? null : Number(raw);
    if (value !== null && Number.isNaN(value)) {
      toast.error("Невалидна стойност.");
      return;
    }
    if (value === (cat[field] ?? null)) return;
    startTransition(async () => {
      const result = await updateCategoryDimension(cat.id, field, value);
      if (result.error) toast.error(result.error);
    });
  }

  function submitDelete() {
    if (!deleting) return;
    startTransition(async () => {
      const result = await deleteCategory(deleting.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Категорията е изтрита.");
        setDeleting(null);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Категории</h1>
          <p className="text-sm text-muted-foreground">
            Категория продукта се определя автоматично по неговите тагове.
          </p>
        </div>
        {isAdmin && (
          <Button onClick={openCreate}>
            <Plus className="size-4" />
            Нова категория
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Име</TableHead>
                {isAdmin && <TableHead>Тагове</TableHead>}
                <TableHead>Продукти</TableHead>
                {isAdmin && <TableHead>Размери (см) / Тегло (кг)</TableHead>}
                {isAdmin && <TableHead>Мин. продажна цена (€)</TableHead>}
                {isAdmin && <TableHead className="w-24 text-right">Действия</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={isAdmin ? 6 : 2}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    Няма категории с продукти.
                  </TableCell>
                </TableRow>
              )}
              {categories.map((cat) => (
                <TableRow
                  key={cat.id}
                  className="cursor-pointer"
                  onClick={() => router.push(`/products?category=${cat.id}`)}
                >
                  <TableCell className="font-medium">{cat.name}</TableCell>
                  {isAdmin && (
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {cat.tag_rules.map((t) => (
                          <Badge key={t} variant="outline" className="font-mono text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                  )}
                  <TableCell>
                    <Badge variant="secondary">{productCounts[cat.id] ?? 0}</Badge>
                  </TableCell>
                  {isAdmin && (
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1">
                        <Input
                          className="h-7 w-14 px-1 text-xs"
                          type="number"
                          placeholder="Д"
                          title="Дължина (см)"
                          defaultValue={cat.length_cm ?? ""}
                          onBlur={(e) => saveDimension(cat, "length_cm", e.target.value)}
                        />
                        <Input
                          className="h-7 w-14 px-1 text-xs"
                          type="number"
                          placeholder="Ш"
                          title="Ширина (см)"
                          defaultValue={cat.width_cm ?? ""}
                          onBlur={(e) => saveDimension(cat, "width_cm", e.target.value)}
                        />
                        <Input
                          className="h-7 w-14 px-1 text-xs"
                          type="number"
                          placeholder="В"
                          title="Височина (см)"
                          defaultValue={cat.height_cm ?? ""}
                          onBlur={(e) => saveDimension(cat, "height_cm", e.target.value)}
                        />
                        <Input
                          className="h-7 w-16 px-1 text-xs"
                          type="number"
                          placeholder="кг"
                          title="Тегло (кг)"
                          defaultValue={cat.weight_kg ?? ""}
                          onBlur={(e) => saveDimension(cat, "weight_kg", e.target.value)}
                        />
                      </div>
                    </TableCell>
                  )}
                  {isAdmin && (
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Input
                        className="h-7 w-24 px-1 text-xs"
                        type="number"
                        placeholder="€"
                        title="Препоръчителна минимална продажна цена (€)"
                        defaultValue={cat.min_sale_price_eur ?? ""}
                        onBlur={(e) => saveDimension(cat, "min_sale_price_eur", e.target.value)}
                      />
                    </TableCell>
                  )}
                  {isAdmin && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(cat)}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setDeleting(cat)}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Нова категория</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="cat-name">Име</Label>
              <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cat-tags">Тагове (напр. c_tshirts, c_shirts)</Label>
              <Input id="cat-tags" value={tagRules} onChange={(e) => setTagRules(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                Продукт с поне един от тези тагове попада автоматично в тази категория.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>
              Отказ
            </Button>
            <Button onClick={submitCreate} disabled={isPending}>
              Запази
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Редактиране на категория</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="cat-edit-name">Име</Label>
              <Input id="cat-edit-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cat-edit-tags">Тагове</Label>
              <Input id="cat-edit-tags" value={tagRules} onChange={(e) => setTagRules(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Отказ
            </Button>
            <Button onClick={submitEdit} disabled={isPending}>
              Запази
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Изтриване на категория</AlertDialogTitle>
            <AlertDialogDescription>
              Сигурни ли сте, че искате да изтриете „{deleting?.name}“?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={submitDelete} disabled={isPending}>
              Изтрий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
