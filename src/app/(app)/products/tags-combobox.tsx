"use client";

import { useEffect, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

export function TagsCombobox({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("products")
      .select("tags")
      .then(({ data }) => {
        const set = new Set<string>();
        for (const row of data ?? []) {
          for (const t of (row.tags as string[] | null) ?? []) set.add(t);
        }
        setAllTags(Array.from(set).sort());
      });
  }, []);

  const selectedSet = new Set(value);
  const trimmedQuery = query.trim();
  const filtered = trimmedQuery
    ? allTags.filter((t) => t.toLowerCase().includes(trimmedQuery.toLowerCase()))
    : allTags;
  const exactMatch = allTags.some((t) => t.toLowerCase() === trimmedQuery.toLowerCase());

  function toggle(tag: string) {
    if (selectedSet.has(tag)) {
      onChange(value.filter((t) => t !== tag));
    } else {
      onChange([...value, tag]);
    }
    setQuery("");
  }

  function addNew() {
    if (!trimmedQuery || selectedSet.has(trimmedQuery)) return;
    onChange([...value, trimmedQuery]);
    setQuery("");
  }

  function remove(tag: string) {
    onChange(value.filter((t) => t !== tag));
  }

  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {value.map((tag) => (
            <Badge key={tag} variant="secondary" className="gap-1 pr-1">
              {tag}
              <button
                type="button"
                onClick={() => remove(tag)}
                className="rounded-full hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-start font-normal text-muted-foreground">
            <Plus className="size-4" />
            Добави таг...
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Търси или добави таг..." value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>Няма намерен таг.</CommandEmpty>
              <CommandGroup>
                {filtered.map((tag) => (
                  <CommandItem key={tag} value={tag} onSelect={() => toggle(tag)}>
                    <Check className={cn("size-4", selectedSet.has(tag) ? "opacity-100" : "opacity-0")} />
                    {tag}
                  </CommandItem>
                ))}
                {trimmedQuery && !exactMatch && (
                  <CommandItem value={`__new__${trimmedQuery}`} onSelect={addNew}>
                    <Plus className="size-4" />
                    Нов таг: „{trimmedQuery}“
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
