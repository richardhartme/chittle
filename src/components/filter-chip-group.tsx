import Link from "next/link";

export type FilterChipOption = {
  key?: string;
  label: string;
  href: string;
  current: boolean;
};

/** A horizontal group of filter links styled as chips, preserving scroll position on switch. */
export function FilterChipGroup({ label, options }: { label: string; options: readonly FilterChipOption[] }) {
  return (
    <div role="group" aria-label={label} className="filter-group">
      {options.map((option) => (
        <Link
          key={option.key ?? option.href}
          href={option.href}
          scroll={false}
          className="filter-chip"
          aria-current={option.current ? "true" : undefined}
        >
          {option.label}
        </Link>
      ))}
    </div>
  );
}
