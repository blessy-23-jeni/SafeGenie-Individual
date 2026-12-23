import type { Company } from "../services/platformService";

export type CompanySort =
  | "name_asc"
  | "name_desc"
  | "industry_asc"
  | "employees_asc"
  | "employees_desc"
  | "recent"
  | "oldest";

export const DEFAULT_COMPANY_SORT: CompanySort = "recent";

export const companySortOptions: { value: CompanySort; label: string }[] = [
  { value: "name_asc", label: "Company Name: A–Z" },
  { value: "name_desc", label: "Company Name: Z–A" },
  { value: "industry_asc", label: "Industry: A–Z" },
  { value: "employees_asc", label: "Employee Count: Low to High" },
  { value: "employees_desc", label: "Employee Count: High to Low" },
  { value: "recent", label: "Recently Added" },
  { value: "oldest", label: "Oldest Added" },
];

const companyNameCollator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

function compareText(
  left: string | null | undefined,
  right: string | null | undefined,
  direction = 1,
): number {
  const leftValue = left?.trim() ?? "";
  const rightValue = right?.trim() ?? "";
  if (!leftValue && rightValue) return 1;
  if (leftValue && !rightValue) return -1;
  return companyNameCollator.compare(leftValue, rightValue) * direction;
}

function compareCompanyNames(left: Company, right: Company): number {
  return compareText(left.company_name, right.company_name);
}

function numericValue(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function timestampValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function sortCompanies(
  companies: Company[],
  sort: CompanySort,
): Company[] {
  return [...companies].sort((left, right) => {
    if (sort === "name_asc") {
      return compareCompanyNames(left, right);
    }
    if (sort === "name_desc") {
      return compareText(left.company_name, right.company_name, -1);
    }
    if (sort === "industry_asc") {
      return (
        compareText(left.industry, right.industry) ||
        compareCompanyNames(left, right)
      );
    }
    if (sort === "employees_asc" || sort === "employees_desc") {
      const leftCount = numericValue(left.employee_count);
      const rightCount = numericValue(right.employee_count);
      if (leftCount === null && rightCount !== null) return 1;
      if (leftCount !== null && rightCount === null) return -1;
      const direction = sort === "employees_asc" ? 1 : -1;
      const comparison = (leftCount ?? 0) - (rightCount ?? 0);
      return comparison * direction || compareCompanyNames(left, right);
    }

    const leftCreated = timestampValue(left.created_at);
    const rightCreated = timestampValue(right.created_at);
    if (leftCreated === null && rightCreated !== null) return 1;
    if (leftCreated !== null && rightCreated === null) return -1;
    const direction = sort === "recent" ? -1 : 1;
    const comparison = (leftCreated ?? 0) - (rightCreated ?? 0);
    return comparison * direction || compareCompanyNames(left, right);
  });
}

export type { LeadSort } from "./leadSortOptions";
export {
  DEFAULT_LEAD_SORT,
  leadSortOptions,
  sortLeads,
} from "./leadSortOptions";

