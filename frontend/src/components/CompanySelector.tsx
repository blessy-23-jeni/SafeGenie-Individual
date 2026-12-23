import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ,
  Building2,
  Check,
  ChevronDown,
  Search,
  X,
} from "lucide-react";
import type { Company } from "../services/platformService";
import {
  companySortOptions,
  DEFAULT_COMPANY_SORT,
  sortCompanies,
} from "./companySelectorOptions";
import type { CompanySort } from "./companySelectorOptions";

interface CompanySelectorProps {
  companies: Company[];
  value: string;
  onChange: (companyId: string) => void;
  label: string;
  sort?: CompanySort;
  onSortChange?: (sort: CompanySort) => void;
  buttonClassName?: string;
}

const selectClassName =
  "violet-dusk-input h-9 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

function companySize(company: Company): string {
  if (company.company_size) return company.company_size;
  const count = company.employee_count;
  if (typeof count !== "number" || !Number.isFinite(count)) return "";
  if (count <= 10) return "1-10";
  if (count <= 50) return "11-50";
  if (count <= 200) return "51-200";
  if (count <= 500) return "201-500";
  if (count <= 1000) return "501-1000";
  return "1001+";
}

export default function CompanySelector({
  companies,
  value,
  onChange,
  label,
  sort: controlledSort,
  onSortChange,
  buttonClassName,
}: CompanySelectorProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [internalSort, setInternalSort] =
    useState<CompanySort>(DEFAULT_COMPANY_SORT);
  const sort = controlledSort ?? internalSort;
  const [industryFilter, setIndustryFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sizeFilter, setSizeFilter] = useState("");
  const [position, setPosition] = useState({
    left: 12,
    top: 72,
    width: 480,
    maxHeight: 560,
  });
  const selectorId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedCompany = companies.find((company) => company.id === value);
  const collator = useMemo(
    () => new Intl.Collator(undefined, { sensitivity: "base", numeric: true }),
    [],
  );

  const options = useMemo(() => {
    const industryOptions = new Set<string>();
    const locationOptions = new Set<string>();
    const statusOptions = new Set<string>();
    const sizeOptions = new Set<string>();
    for (const company of companies) {
      if (company.industry) industryOptions.add(company.industry);
      if (company.location) locationOptions.add(company.location);
      if (company.status) statusOptions.add(company.status);
      const size = companySize(company);
      if (size) sizeOptions.add(size);
    }

    return {
      industries: [...industryOptions].sort(collator.compare),
      locations: [...locationOptions].sort(collator.compare),
      statuses: [...statusOptions].sort(collator.compare),
      sizes: [...sizeOptions].sort((left, right) => {
        const leftMinimum = Number(left.match(/^\d+/)?.[0] ?? Number.MAX_SAFE_INTEGER);
        const rightMinimum = Number(right.match(/^\d+/)?.[0] ?? Number.MAX_SAFE_INTEGER);
        return leftMinimum - rightMinimum || collator.compare(left, right);
      }),
    };
  }, [companies, collator]);

  const filteredCompanies = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matching = companies.filter((company) => {
      const matchesSearch =
        !query ||
        [
          company.company_name,
          company.industry,
          company.location,
          company.contact_person,
          company.email,
        ].some((field) => field?.toLocaleLowerCase().includes(query));
      return (
        matchesSearch &&
        (!industryFilter || company.industry === industryFilter) &&
        (!locationFilter || company.location === locationFilter) &&
        (!statusFilter || company.status === statusFilter) &&
        (!sizeFilter || companySize(company) === sizeFilter)
      );
    });

    return sortCompanies(matching, sort);
  }, [
    companies,
    industryFilter,
    locationFilter,
    search,
    sizeFilter,
    sort,
    statusFilter,
  ]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const anchor = buttonRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const width = Math.min(512, window.innerWidth - 24);
      const maxHeight = Math.min(560, window.innerHeight - 24);
      const left = Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12));
      const below = anchor.bottom + maxHeight + 8 <= window.innerHeight - 12;
      const top = below
        ? anchor.bottom + 8
        : Math.max(12, anchor.top - maxHeight - 8);
      setPosition({ left, top, width, maxHeight });
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !buttonRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    updatePosition();
    searchRef.current?.focus();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function clearFilters() {
    setSearch("");
    setIndustryFilter("");
    setLocationFilter("");
    setStatusFilter("");
    setSizeFilter("");
    setSortValue(DEFAULT_COMPANY_SORT);
  }

  function setSortValue(newSort: CompanySort) {
    setInternalSort(newSort);
    onSortChange?.(newSort);
  }

  function chooseCompany(companyId: string) {
    onChange(companyId);
    setOpen(false);
  }

  const pinnedSelection =
    selectedCompany && !filteredCompanies.some((company) => company.id === value)
      ? selectedCompany
      : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={selectorId}
        onClick={() => setOpen((current) => !current)}
        className={
          buttonClassName ??
          "flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-sm text-[#2B1D2B] outline-none transition hover:border-[#935073] focus:border-[#502D55] focus:ring-2 focus:ring-[#EADBE7]"
        }
      >
        <span className="flex min-w-0 items-center gap-2">
          <Building2 size={15} className="shrink-0 text-[#765F76]" />
          <span className="truncate">
            {selectedCompany?.company_name ?? "All companies"}
          </span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-[#765F76]" />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={selectorId}
          role="dialog"
          aria-label="Search, sort, and filter companies"
          className="fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_18px_40px_-14px_rgba(80,45,85,0.28)]"
          style={{
            left: position.left,
            top: position.top,
            width: position.width,
            maxHeight: position.maxHeight,
          }}
        >
          <div className="space-y-3 border-b border-[#E9DCD5] bg-[#FFFCF7] p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_13rem]">
              <label className="relative block min-w-0">
                <span className="sr-only">Search companies</span>
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#765F76]"
                />
                <input
                  ref={searchRef}
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name, industry, location, contact, email"
                  className="violet-dusk-input h-9 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] pl-9 pr-3 text-xs text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
                />
              </label>
              <label className="flex min-w-0 items-center gap-2 text-xs font-medium text-[#765F76]">
                <ArrowDownAZ size={15} className="shrink-0 text-[#502D55]" />
                <span className="sr-only">Sort companies</span>
                <select
                  aria-label="Sort companies"
                  value={sort}
                  onChange={(event) => setSortValue(event.target.value as CompanySort)}
                  className={selectClassName}
                >
                  {companySortOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-[#765F76]">
                Industry
                <select
                  aria-label="Filter companies by industry"
                  value={industryFilter}
                  onChange={(event) => setIndustryFilter(event.target.value)}
                  className={selectClassName}
                >
                  <option value="">All industries</option>
                  {options.industries.map((industry) => (
                    <option key={industry} value={industry}>{industry}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#765F76]">
                Location
                <select
                  aria-label="Filter companies by location"
                  value={locationFilter}
                  onChange={(event) => setLocationFilter(event.target.value)}
                  className={selectClassName}
                >
                  <option value="">All locations</option>
                  {options.locations.map((location) => (
                    <option key={location} value={location}>{location}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#765F76]">
                Company status
                <select
                  aria-label="Filter companies by status"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  className={selectClassName}
                >
                  <option value="">All statuses</option>
                  {options.statuses.map((status) => (
                    <option key={status} value={status}>{status}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#765F76]">
                Employee count / size
                <select
                  aria-label="Filter companies by employee count or size"
                  value={sizeFilter}
                  onChange={(event) => setSizeFilter(event.target.value)}
                  className={selectClassName}
                >
                  <option value="">All company sizes</option>
                  {options.sizes.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-[#765F76]">
              <span>{filteredCompanies.length} matching companies</span>
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg px-2 py-1 font-medium text-[#935073] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
              >
                Clear search and filters
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <button
              type="button"
              aria-pressed={!value}
              onClick={() => chooseCompany("")}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
                !value
                  ? "bg-[#EADBE7]/65 font-medium text-[#502D55]"
                  : "text-[#2B1D2B] hover:bg-[#F0E5ED]/70"
              }`}
            >
              <span>All companies</span>
              {!value && <Check size={15} className="text-[#935073]" />}
            </button>
            {pinnedSelection && (
              <button
                type="button"
                aria-pressed="true"
                onClick={() => chooseCompany(pinnedSelection.id)}
                className="mt-1 flex w-full items-center justify-between rounded-xl bg-[#EADBE7]/65 px-3 py-2 text-left text-sm text-[#502D55]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{pinnedSelection.company_name}</span>
                  <span className="block text-xs text-[#935073]">Current selection (outside active filters)</span>
                </span>
                <Check size={15} className="shrink-0 text-[#935073]" />
              </button>
            )}
            {filteredCompanies.map((company) => (
              <button
                key={company.id}
                type="button"
                aria-pressed={company.id === value}
                onClick={() => chooseCompany(company.id)}
                className={`mt-1 flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                  company.id === value
                    ? "bg-[#EADBE7]/65 text-[#502D55]"
                    : "text-[#2B1D2B] hover:bg-[#F0E5ED]/70"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{company.company_name}</span>
                  <span className="mt-0.5 block truncate text-xs text-[#765F76]">
                    {[company.industry, company.location].filter(Boolean).join(" · ") || "Company details not provided"}
                  </span>
                  <span className="block truncate text-xs text-[#765F76]">
                    {[company.contact_person, company.email].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {company.id === value && <Check size={15} className="shrink-0 text-[#935073]" />}
              </button>
            ))}
            {filteredCompanies.length === 0 && !pinnedSelection && (
              <p className="px-3 py-6 text-center text-sm text-[#765F76]">
                No companies match these search and filter options.
              </p>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-[#E9DCD5] bg-[#F8F4E9]/55 px-3 py-2 text-xs text-[#765F76]">
            <span>Company records</span>
            <button
              type="button"
              aria-label="Close company selector"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
