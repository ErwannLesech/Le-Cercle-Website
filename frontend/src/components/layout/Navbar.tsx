import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { BrushUnderline } from "@/components/ink/Ink";
import { AuthControl, LanguageToggle, ThemeToggle } from "./Controls";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { navItems, type NavItem } from "@/nav/navItems";
import { useApp, useI18n } from "@/contexts/AppProviders";

function NavEntry({ item, onSelect }: { item: NavItem; onSelect?: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const active = item.href === pathname;
  const label = t.nav[item.key];
  if (item.disabled)
    return (
      <span aria-disabled="true" className="flex items-center gap-1.5 px-3 py-2 text-sm text-muted-foreground/60">
        {label}
        <span className="rounded-sm border border-border px-1 py-0.5 text-[9px] uppercase">{t.soon}</span>
      </span>
    );
  return (
    <Link
      to={item.href ?? "/"}
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className="nav-link relative rounded-sm px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:text-foreground"
    >
      {label}
      {active && <BrushUnderline className="absolute inset-x-3 -bottom-0.5 h-1.5 text-primary" />}
    </Link>
  );
}

export function Navbar() {
  const { t } = useI18n();
  const { setScrollLocked } = useApp();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(scrollY > 8);
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    setScrollLocked(open);
    return () => setScrollLocked(false);
  }, [open, setScrollLocked]);
  const main = navItems.slice(0, 7);
  const extras = navItems.slice(7);

  return (
    <header className={scrolled ? "site-header is-scrolled" : "site-header"}>
      <div className="site-container flex h-14 items-center gap-2 min-[1200px]:h-[60px]">
        <Logo />
        <nav className="desktop-nav hidden min-w-0 flex-1 items-center justify-start min-[1024px]:flex" aria-label={t.navLabel}>
          {main.map((i) => (
            <NavEntry key={i.key} item={i} />
          ))}
          <div className="hidden min-[1200px]:contents">
            {extras.map((i) => (
              <NavEntry key={i.key} item={i} />
            ))}
          </div>
          <div className="min-[1200px]:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-9 px-3 text-muted-foreground">
                  {t.more}
                  <ChevronDown className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {extras.map((i) => (
                  <DropdownMenuItem key={i.key} disabled>
                    <span className="flex w-full items-center justify-between gap-3">
                      {t.nav[i.key]}
                      <small>{t.soon}</small>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </nav>
        <div className="ml-auto hidden shrink-0 items-center gap-1 min-[1024px]:flex">
          <LanguageToggle />
          <ThemeToggle />
          <AuthControl />
        </div>
        <div className="ml-auto flex items-center gap-1 min-[1024px]:hidden">
          <AuthControl mobile />
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <Button variant="ghost" size="icon" aria-label={t.openMenu}>
                <Menu />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out" />
              <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-[min(88vw,380px)] flex-col border-l border-border bg-background p-5 outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right">
                <div className="flex items-center justify-between">
                  <Dialog.Title className="font-display text-2xl">{t.menuTitle}</Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label={t.closeMenu}>
                      <X />
                    </Button>
                  </Dialog.Close>
                </div>
                <nav className="mt-8 flex flex-col" aria-label={t.navLabel}>
                  {navItems.map((i) => (
                    <NavEntry key={i.key} item={i} onSelect={() => !i.disabled && setOpen(false)} />
                  ))}
                </nav>
                <div className="mt-auto flex items-center justify-between border-t border-border pt-5">
                  <LanguageToggle />
                  <ThemeToggle />
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
