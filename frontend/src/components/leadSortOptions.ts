import type { Lead } from "../services/leadService";

export type LeadSort =
  | "company_asc"
  | "company_desc"
  | "lead_asc"
  | "lead_desc"
  | "newest"
  | "oldest"
  | "name_asc"
  | "name_desc"
  | "lead_name_asc"
  | "lead_name_desc"
  | "recent";

export const DEFAULT_LEAD_SORT: LeadSort = "company_asc";

export interface LeadSortOption {
  value: LeadSort;
  label: string;
  text: string;
}

export const leadSortOptions: LeadSortOption[] = [
  { value: "company_asc", label: "Company Name A–Z", text: "Company Name: A–Z" },
  { value: "company_desc", label: "Company Name Z–A", text: "Company Name: Z–A" },
  { value: "lead_asc", label: "Lead Name A–Z", text: "Lead Name: A–Z" },
  { value: "lead_desc", label: "Lead Name Z–A", text: "Lead Name: Z–A" },
  { value: "newest", label: "Newest First", text: "Newest First" },
  { value: "oldest", label: "Oldest First", text: "Oldest First" },
];

const leadCollator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

export function getLeadFullName(lead: Lead): string {
  const firstName = lead.first_name?.trim() ?? "";
  const lastName = lead.last_name?.trim() ?? "";
  return [firstName, lastName].filter(Boolean).join(" ");
}

export function compareText(
  left: string | null | undefined,
  right: string | null | undefined,
  direction = 1,
): number {
  const leftValue = left?.trim() ?? "";
  const rightValue = right?.trim() ?? "";
  if (!leftValue && !rightValue) return 0;
  if (!leftValue && rightValue) return 1 * direction;
  if (leftValue && !rightValue) return -1 * direction;
  return leadCollator.compare(leftValue, rightValue) * direction;
}

export function timestampValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function compareTimestamps(
  left: string | null | undefined,
  right: string | null | undefined,
  direction = 1,
): number {
  const leftTime = timestampValue(left);
  const rightTime = timestampValue(right);
  if (leftTime === null && rightTime === null) return 0;
  if (leftTime === null && rightTime !== null) return 1 * direction;
  if (leftTime !== null && rightTime === null) return -1 * direction;
  return ((leftTime ?? 0) - (rightTime ?? 0)) * direction;
}

export function compareLeadNames(left: Lead, right: Lead, direction = 1): number {
  const leftName = getLeadFullName(left);
  const rightName = getLeadFullName(right);
  return (
    compareText(leftName, rightName, direction) ||
    compareText(left.company_name, right.company_name, direction) ||
    compareText(left.id, right.id, direction)
  );
}

export function compareLeadsByCompany(left: Lead, right: Lead, direction = 1): number {
  return (
    compareText(left.company_name, right.company_name, direction) ||
    compareLeadNames(left, right, direction) ||
    compareText(left.id, right.id, direction)
  );
}

export function compareLeadsByDate(left: Lead, right: Lead, direction = 1): number {
  return (
    compareTimestamps(left.created_at, right.created_at, direction) ||
    compareLeadsByCompany(left, right, direction)
  );
}

export function sortLeads(leads: Lead[], sort: LeadSort): Lead[] {
  return [...leads].sort((left, right) => {
    switch (sort) {
      case "company_asc":
      case "name_asc":
        return compareLeadsByCompany(left, right, 1);
      case "company_desc":
      case "name_desc":
        return compareLeadsByCompany(left, right, -1);
      case "lead_asc":
      case "lead_name_asc":
        return compareLeadNames(left, right, 1);
      case "lead_desc":
      case "lead_name_desc":
        return compareLeadNames(left, right, -1);
      case "oldest":
        return compareLeadsByDate(left, right, 1);
      case "newest":
      case "recent":
      default:
        return compareLeadsByDate(left, right, -1);
    }
  });
}
