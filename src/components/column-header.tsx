import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpDown, FilterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ColumnHeaderProps {
  title: string;
  column: any;
  placeholder?: string;
  /** Split the title onto two lines (last word on line 2) so numeric columns can be narrower. */
  wrap?: boolean;
  /** Smaller sort/filter icons, used by dense tables like Order Book. */
  compact?: boolean;
}

function twoLineTitle(title: string) {
  const parts = title.trim().split(/\s+/);
  if (parts.length < 2) return title;
  const last = parts.pop()!;
  return `${parts.join(" ")}\n${last}`;
}

// Survives a header remount when the table re-renders after each keystroke.
const openFilterKeys = new Set<string>();

export function ColumnHeader({ title, column, placeholder, wrap, compact }: ColumnHeaderProps) {
  const label = wrap ? twoLineTitle(title) : title;
  const iconClass = compact ? "size-2.5" : "size-3.5";
  const btnClass = compact
    ? "h-3.5 w-3.5 min-h-0 min-w-0 p-0 [&_svg]:size-2.5"
    : "h-4 w-4 min-h-0 min-w-0 p-0 [&_svg]:size-3.5";
  const filterKey = String(column?.id ?? title);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(() => openFilterKeys.has(filterKey));
  const [position, setPosition] = useState({ top: 0, left: 0 });

  const setFilterOpen = (next: boolean) => {
    if (next) openFilterKeys.add(filterKey);
    else openFilterKeys.delete(filterKey);
    setOpen(next);
  };

  useEffect(() => {
    if (!open) return;

    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 176;
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      setPosition({ top: rect.bottom + 4, left });
    };

    place();
    const focusId = window.requestAnimationFrame(() => inputRef.current?.focus());
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setFilterOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.cancelAnimationFrame(focusId);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, filterKey]);

  const filterValue = (column.getFilterValue() as string) ?? "";

  return (
    <div className={`flex justify-between gap-1 ${wrap ? "items-start w-min" : "items-center w-full"}`}>
      <span
        data-wrap-header={wrap ? "" : undefined}
        className={`text-black dark:text-zinc-300 font-bold ${wrap ? "whitespace-pre-line leading-tight" : ""}`}
      >
        {label}
      </span>
      <div className={`flex flex-col -mr-2 ${compact ? "gap-0" : "gap-0.5"}`}>
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          className={`flex items-center ${btnClass} text-zinc-300 dark:text-zinc-600 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-transparent dark:hover:bg-transparent focus:outline-none focus:ring-0 focus-visible:ring-0`}
        >
          <ArrowUpDown className={iconClass} />
        </Button>
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          aria-expanded={open}
          aria-label={`Filter ${title}`}
          onClick={() => setFilterOpen(!open)}
          className={`${btnClass} hover:bg-transparent dark:hover:bg-transparent focus:outline-none focus:ring-0 focus-visible:ring-0 ${
            filterValue ? "text-black dark:text-zinc-300" : "text-zinc-300 dark:text-zinc-600"
          } hover:text-zinc-900 dark:hover:text-zinc-100`}
        >
          <FilterIcon className={iconClass} />
        </Button>
        {open && createPortal(
          <div
            ref={panelRef}
            style={{ position: "fixed", top: position.top, left: position.left, zIndex: 80, width: 176 }}
            className="rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
          >
            <FilterIcon className="mb-1 h-3.5 w-3.5 text-muted-foreground" />
            <input
              ref={inputRef}
              placeholder={placeholder || `Filter ${title.toLowerCase()}...`}
              value={filterValue}
              onChange={(event) => column.setFilterValue(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") setFilterOpen(false);
              }}
              className="w-full rounded border bg-background p-1 text-xs text-foreground"
            />
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}
