"use client";

import { useEffect, useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

export function BrandCombobox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("products")
      .select("brand")
      .then(({ data }) => {
        const set = new Set(
          (data ?? []).map((r) => r.brand as string | null).filter((b): b is string => !!b)
        );
        setBrands(Array.from(set).sort());
      });
  }, []);

  const trimmedQuery = query.trim();
  const filtered = trimmedQuery
    ? brands.filter((b) => b.toLowerCase().includes(trimmedQuery.toLowerCase()))
    : brands;
  const exactMatch = brands.some((b) => b.toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || "Избери бранд..."}
          </span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Търси бранд..." value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>Няма намерен бранд.</CommandEmpty>
            <CommandGroup>
              {filtered.map((b) => (
                <CommandItem
                  key={b}
                  value={b}
                  onSelect={() => {
                    onChange(b);
                    setQuery("");
                    setOpen(false);
                  }}
                >
                  <Check className={cn("size-4", value === b ? "opacity-100" : "opacity-0")} />
                  {b}
                </CommandItem>
              ))}
              {trimmedQuery && !exactMatch && (
                <CommandItem
                  value={`__new__${trimmedQuery}`}
                  onSelect={() => {
                    onChange(trimmedQuery);
                    setQuery("");
                    setOpen(false);
                  }}
                >
                  <Plus className="size-4" />
                  Нов бранд: „{trimmedQuery}“
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
