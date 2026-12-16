"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";
import type { Profile } from "@/lib/supabase/types";

export function AppShell({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-screen w-full">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r bg-background md:flex md:flex-col">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <Package className="size-5" />
          <span className="text-sm font-semibold">Зареждания</span>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <SidebarNav role={profile.role} />
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background px-3 md:px-6">
          <div className="flex items-center gap-2 md:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon">
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-64 p-0">
                <SheetHeader className="h-14 justify-center border-b px-4">
                  <SheetTitle asChild>
                    <Link href="/dashboard" className="flex items-center gap-2 text-sm font-semibold">
                      <Package className="size-5" />
                      Зареждания
                    </Link>
                  </SheetTitle>
                </SheetHeader>
                <div className="p-3">
                  <SidebarNav role={profile.role} onNavigate={() => setOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>
            <span className="text-sm font-semibold">Зареждания</span>
          </div>
          <div className="ml-auto">
            <UserMenu profile={profile} />
          </div>
        </header>

        <main className="min-w-0 flex-1 p-3 md:p-6">{children}</main>
      </div>
    </div>
  );
}
