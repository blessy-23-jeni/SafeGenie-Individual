import {
  Building2,
  CalendarClock,
  Eye,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserRoundPlus,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Lead, LeadInput } from "../services/leadService";
import type { Company } from "../services/platformService";
import CompanyImportModal from "./CompanyImportModal";
import CompanySelector from "./CompanySelector";
import { DEFAULT_COMPANY_SORT } from "./companySelectorOptions";
import type { CompanySort } from "./companySelectorOptions";
import LeadImportModal from "./LeadImportModal";
import {
  DEFAULT_LEAD_SORT,
  leadSortOptions,
  sortLeads,
} from "./leadSortOptions";
import type { LeadSort } from "./leadSortOptions";

const emptyLead: LeadInput = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  company_name: "",
  job_title: "",
  status: "NEW",
  deal_value: null,
  notes: "",
};

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

const statusBadgeClasses: Record<string, string> = {
  NEW: "bg-[#EADBE7]/80 text-[#502D55]",
  CONTACTED: "bg-[#EADBE7] text-[#935073]",
  QUALIFIED: "bg-[#F6DBC0]/80 text-[#502D55]",
  PROPOSAL: "bg-[#E6DCF2] text-[#4C2A6A]",
  NEGOTIATION: "bg-[#FCE6D2] text-[#7D441B]",
  CONVERTED: "bg-[#935073] text-[#FFFCF7]",
};

interface LeadManagementPageProps {
  leads: Lead[];
  companies?: Company[];
  selectedCompanyId?: string;
  companySort?: CompanySort;
  onCompanySortChange?: (sort: CompanySort) => void;
  leadSort?: LeadSort;
  onLeadSortChange?: (sort: LeadSort) => void;
  initialStatusFilter?: string;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onImportComplete: () => void;
  onCompanyImportComplete?: () => void;
  onCompanyChange?: (companyId: string) => void;
  onSave: (lead: LeadInput, id?: string) => Promise<Lead | void>;
  onDelete: (lead: Lead) => Promise<void>;
  onView: (lead: Lead) => void;
  onScheduleFollowUp?: (lead: Lead) => void;
}

interface LeadFormProps {
  lead: Lead | null;
  onSave: (lead: LeadInput, id?: string) => Promise<Lead | void>;
  onClose: () => void;
}

function LeadForm({ lead, onSave, onClose }: LeadFormProps) {
  const [formData, setFormData] = useState<LeadInput>(
    lead
      ? {
          first_name: lead.first_name,
          last_name: lead.last_name,
          email: lead.email,
          phone: lead.phone ?? "",
          company_name: lead.company_name,
          job_title: lead.job_title ?? "",
          status: lead.status,
          deal_value: lead.deal_value ?? null,
          notes: lead.notes ?? "",
        }
      : { ...emptyLead },
  );
  const [dealValueInput, setDealValueInput] = useState<string>(
    lead?.deal_value !== null && lead?.deal_value !== undefined
      ? String(lead.deal_value)
      : "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedDeal = dealValueInput.trim();
    let parsedDealValue: number | null = null;
    if (trimmedDeal) {
      const numericDeal = Number(trimmedDeal);
      if (Number.isNaN(numericDeal) || numericDeal < 0) {
        setError("Deal value must be zero or a positive number.");
        return;
      }
      parsedDealValue = numericDeal;
    }
    const data = {
      ...formData,
      first_name: formData.first_name.trim(),
      last_name: formData.last_name.trim(),
      email: formData.email.trim(),
      phone: formData.phone.trim(),
      company_name: formData.company_name.trim(),
      job_title: formData.job_title.trim(),
      deal_value: parsedDealValue,
      notes: formData.notes.trim(),
    };
    if (
      !data.first_name ||
      !data.last_name ||
      !data.email ||
      !data.company_name
    ) {
      setError("First name, last name, email, and company are required.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSave(data, lead?.id);
      onClose();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to save lead.",
      );
    } finally {
      setSaving(false);
    }
  }

  function updateField<K extends keyof LeadInput>(key: K, value: LeadInput[K]) {
    setFormData((previous) => ({ ...previous, [key]: value }));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-form-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#E9DCD5]/80 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="lead-form-title"
              className="text-lg font-semibold text-[#2B1D2B]"
            >
              {lead ? "Edit lead" : "Add lead"}
            </h2>
            <p className="mt-1 text-sm text-[#765F76]">
              Required fields are marked with an asterisk.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close lead form"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl p-2 text-[#765F76] hover:bg-[#F0E5ED] hover:text-[#502D55]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto px-5 py-4 md:grid-cols-2 sm:px-6">
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              First name *
              <input
                required
                maxLength={100}
                autoComplete="given-name"
                value={formData.first_name}
                onChange={(event) =>
                  updateField("first_name", event.target.value)
                }
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Last name *
              <input
                required
                maxLength={100}
                autoComplete="family-name"
                value={formData.last_name}
                onChange={(event) =>
                  updateField("last_name", event.target.value)
                }
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Email *
              <input
                required
                type="email"
                maxLength={255}
                autoComplete="email"
                value={formData.email}
                onChange={(event) => updateField("email", event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Company *
              <input
                required
                maxLength={255}
                autoComplete="organization"
                value={formData.company_name}
                onChange={(event) =>
                  updateField("company_name", event.target.value)
                }
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Phone
              <input
                type="tel"
                maxLength={50}
                autoComplete="tel"
                value={formData.phone}
                onChange={(event) => updateField("phone", event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Job title
              <input
                maxLength={150}
                autoComplete="organization-title"
                value={formData.job_title}
                onChange={(event) =>
                  updateField("job_title", event.target.value)
                }
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Status
              <select
                value={formData.status}
                onChange={(event) => updateField("status", event.target.value)}
                className={fieldClasses}
              >
                <option value="NEW">New</option>
                <option value="CONTACTED">Contacted</option>
                <option value="QUALIFIED">Qualified</option>
                <option value="PROPOSAL">Proposal</option>
                <option value="NEGOTIATION">Negotiation</option>
                <option value="CONVERTED">Converted</option>
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Deal value ($)
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Optional, e.g. 15000"
                value={dealValueInput}
                onChange={(event) => setDealValueInput(event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B] md:col-span-2">
              Notes
              <textarea
                rows={3}
                value={formData.notes}
                onChange={(event) => updateField("notes", event.target.value)}
                className={fieldClasses}
              />
            </label>
          </div>

          <div className="shrink-0 border-t border-[#E9DCD5]/80 bg-[#FFFCF7] px-5 py-3.5 sm:px-6">
            {error && (
              <p role="alert" className="mb-3 text-sm text-[#935073]">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-sm font-medium text-[#765F76] hover:bg-[#F0E5ED] hover:text-[#2B1D2B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
              >
                {saving && <LoaderCircle size={16} className="animate-spin" />}
                {saving ? "Saving..." : lead ? "Save changes" : "Save lead"}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

export default function LeadManagementPage({
  leads,
  companies = [],
  selectedCompanyId = "",
  companySort: controlledCompanySort,
  onCompanySortChange,
  leadSort: controlledLeadSort,
  onLeadSortChange,
  initialStatusFilter = "ALL",
  searchQuery: controlledSearch,
  onSearchQueryChange,
  loading,
  error,
  onRefresh,
  onImportComplete,
  onCompanyImportComplete = () => {},
  onCompanyChange = () => {},
  onSave,
  onDelete,
  onView,
  onScheduleFollowUp,
}: LeadManagementPageProps) {
  const [formLead, setFormLead] = useState<Lead | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [companyImportOpen, setCompanyImportOpen] = useState(false);
  const [internalSearch, setInternalSearch] = useState("");
  const search = controlledSearch ?? internalSearch;
  const changeSearch = onSearchQueryChange ?? setInternalSearch;
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [internalCompanySort, setInternalCompanySort] =
    useState<CompanySort>(DEFAULT_COMPANY_SORT);
  const companySort = controlledCompanySort ?? internalCompanySort;
  const changeCompanySort = onCompanySortChange ?? setInternalCompanySort;
  const [internalLeadSort, setInternalLeadSort] =
    useState<LeadSort>(DEFAULT_LEAD_SORT);
  const leadSort = controlledLeadSort ?? internalLeadSort;

  function changeLeadSort(newSort: LeadSort) {
    setInternalLeadSort(newSort);
    onLeadSortChange?.(newSort);
    if (newSort === "company_asc") changeCompanySort("name_asc");
    else if (newSort === "company_desc") changeCompanySort("name_desc");
    else if (newSort === "newest") changeCompanySort("recent");
    else if (newSort === "oldest") changeCompanySort("oldest");
  }

  const [actionError, setActionError] = useState("");
  const [syncWarning, setSyncWarning] = useState("");
  const [success, setSuccess] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const companiesById = useMemo(
    () => new Map(companies.map((company) => [company.id, company])),
    [companies],
  );

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matching = leads.filter((lead) => {
      const matchesStatus =
        statusFilter === "ALL" || lead.status.toUpperCase() === statusFilter;
      const matchesCompany =
        !selectedCompanyId || lead.company_id === selectedCompanyId;
      const company =
        (lead.company_id && companiesById.get(lead.company_id)) ||
        companies.find(
          (item) =>
            item.company_name.toLowerCase() === lead.company_name.toLowerCase(),
        );
      const matchesQuery =
        !query ||
        [
          lead.first_name,
          lead.last_name,
          lead.email,
          lead.phone ?? "",
          lead.company_name,
          lead.job_title ?? "",
          company?.industry ?? "",
          company?.location ?? "",
          company?.contact_person ?? "",
          company?.email ?? "",
        ].some((value) => value.toLowerCase().includes(query));
      return matchesCompany && matchesStatus && matchesQuery;
    });

    return sortLeads(matching, leadSort);
  }, [
    companies,
    companiesById,
    leadSort,
    leads,
    search,
    selectedCompanyId,
    statusFilter,
  ]);

  function openCreateForm() {
    setFormLead(null);
    setFormOpen(true);
    setActionError("");
    setSyncWarning("");
    setSuccess("");
  }

  function closeForm() {
    setFormOpen(false);
    setFormLead(null);
  }

  async function saveLead(data: LeadInput, id?: string) {
    const saved = await onSave(data, id);
    if (id) {
      setSuccess("Lead updated.");
      setActionError("");
      setSyncWarning("");
      return;
    }

    if (saved?.hubspot_synced === true) {
      const hsNote =
        saved.hubspot_sync_status === "linked"
          ? `Lead created and linked to existing HubSpot contact${
              saved.hubspot_id ? ` (ID: ${saved.hubspot_id})` : ""
            }.`
          : `Lead created and synced to HubSpot${
              saved.hubspot_id ? ` (Contact ID: ${saved.hubspot_id})` : ""
            }.`;
      setSuccess(hsNote);
      setActionError("");
      setSyncWarning(saved.hubspot_sync_warning ?? "");
    } else if (saved?.hubspot_sync_status === "failed") {
      setSuccess("Lead saved in SalesGenie.");
      setSyncWarning("");
      setActionError(
        `HubSpot sync failed (local lead preserved): ${
          saved.hubspot_sync_error || "Unable to create HubSpot contact."
        }`,
      );
    } else if (saved?.hubspot_sync_status === "skipped") {
      setSuccess("Lead created (HubSpot integration is not configured).");
      setActionError("");
      setSyncWarning("");
    } else {
      setSuccess("Lead created.");
      setActionError("");
      setSyncWarning("");
    }
  }

  async function deleteLead(lead: Lead) {
    if (
      !window.confirm(
        `Delete ${lead.first_name} ${lead.last_name}'s lead record? This cannot be undone.`,
      )
    ) {
      return;
    }

    setDeletingId(lead.id);
    setActionError("");
    setSyncWarning("");
    setSuccess("");
    try {
      await onDelete(lead);
      setSuccess("Lead deleted.");
    } catch (deleteError) {
      setActionError(
        deleteError instanceof Error
          ? deleteError.message
          : "Unable to delete lead.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {formOpen && (
        <LeadForm
          key={formLead?.id ?? "new-lead"}
          lead={formLead}
          onSave={saveLead}
          onClose={closeForm}
        />
      )}
      {importOpen && (
        <LeadImportModal
          onClose={() => setImportOpen(false)}
          onImportComplete={onImportComplete}
        />
      )}
      {companyImportOpen && (
        <CompanyImportModal
          onClose={() => setCompanyImportOpen(false)}
          onImportComplete={onCompanyImportComplete}
        />
      )}

      {/* Page Heading & Top Company Selector matching Violet Dusk reference */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Lead Management
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Manage leads and company relationships
          </p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[11.5rem]">
          <CompanySelector
            companies={companies}
            value={selectedCompanyId}
            onChange={onCompanyChange}
            label="Select company workspace"
            sort={companySort}
            onSortChange={changeCompanySort}
            buttonClassName="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] outline-none hover:border-[#935073] focus:border-[#502D55]"
          />
        </div>
      </div>

      {/* Main Rounded All Leads Panel */}
      <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] sm:p-6">
        <div className="mb-4">
          <div className="mb-3.5">
            <h3 className="text-base font-semibold text-[#2B1D2B]">All Leads</h3>
            <p className="mt-0.5 text-xs font-medium text-[#765F76]">
              Showing {filteredLeads.length} of {leads.length} leads
            </p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <label className="relative block min-w-[12.5rem] flex-1 basis-full sm:basis-auto">
              <span className="sr-only">Search leads</span>
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#765F76]"
              />
              <input
                type="search"
                aria-label="Search leads and companies by name, industry, location, contact, or email"
                placeholder="Search leads or company data"
                value={search}
                onChange={(event) => changeSearch(event.target.value)}
                className="violet-dusk-input h-10 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] py-2 pl-9 pr-3 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
              />
            </label>

            <label className="block w-full sm:w-auto sm:min-w-[8.5rem]">
              <span className="sr-only">Filter by status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="violet-dusk-input h-10 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-sm text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
              >
                <option value="ALL">All statuses</option>
                <option value="NEW">New</option>
                <option value="CONTACTED">Contacted</option>
                <option value="QUALIFIED">Qualified</option>
                <option value="PROPOSAL">Proposal</option>
                <option value="NEGOTIATION">Negotiation</option>
                <option value="CONVERTED">Converted</option>
              </select>
            </label>

            <div className="w-full sm:w-auto sm:min-w-[11rem]">
              <CompanySelector
                companies={companies}
                value={selectedCompanyId}
                onChange={onCompanyChange}
                label="Filter by company"
                sort={companySort}
                onSortChange={changeCompanySort}
                buttonClassName="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-sm text-[#2B1D2B] outline-none hover:border-[#935073] focus:border-[#502D55] focus:ring-2 focus:ring-[#EADBE7]"
              />
            </div>

            <label className="flex w-full min-w-0 items-center gap-2 text-xs font-medium text-[#765F76] sm:w-auto">
              <span className="shrink-0">Sort:</span>
              <select
                aria-label="Sort leads"
                value={leadSort}
                onChange={(event) =>
                  changeLeadSort(event.target.value as LeadSort)
                }
                className="violet-dusk-input h-10 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs font-medium text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7] sm:w-48"
              >
                {leadSortOptions.map((option) => (
                  <option
                    key={option.value}
                    value={option.value}
                    label={option.label}
                  >
                    {option.text}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={openCreateForm}
              className="flex h-10 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#935073] px-4 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] sm:w-auto"
            >
              <UserRoundPlus size={16} className="shrink-0" />
              <span>Manual Entry</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportOpen(true);
                setActionError("");
                setSyncWarning("");
                setSuccess("");
              }}
              className="flex h-10 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#E9DCD5] bg-[#EADBE7]/70 px-4 text-sm font-medium text-[#502D55] transition hover:bg-[#EADBE7] sm:w-auto"
            >
              <Upload size={16} className="shrink-0" />
              <span>Upload Dataset</span>
            </button>

            <button
              type="button"
              onClick={() => setCompanyImportOpen(true)}
              className="flex h-10 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#502D55] px-4 text-sm font-medium text-white shadow-xs transition hover:bg-[#935073] sm:w-auto"
            >
              <Building2 size={16} className="shrink-0" />
              <span>Import Companies</span>
            </button>

            <button
              type="button"
              aria-label="Refresh leads"
              onClick={onRefresh}
              disabled={loading}
              className="flex h-10 w-full shrink-0 items-center justify-center rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2 text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50 sm:w-10"
            >
              <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {(error || actionError) && (
          <p
            role="alert"
            className="mb-3 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/50 px-3.5 py-2.5 text-sm text-[#502D55]"
          >
            {actionError || error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="mb-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3.5 py-2.5 text-sm font-medium text-[#502D55]"
          >
            {success}
          </p>
        )}
        {syncWarning && (
          <p
            role="status"
            className="mb-3 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/60 px-3.5 py-2.5 text-sm text-[#502D55]"
          >
            {syncWarning}
          </p>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#765F76]">
            <LoaderCircle size={18} className="animate-spin text-[#935073]" />
            Loading leads...
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/50 py-12 text-center">
            <p className="font-medium text-[#2B1D2B]">
              {leads.length === 0 ? "No leads yet" : "No matching leads"}
            </p>
            <p className="mt-1 text-sm text-[#765F76]">
              {leads.length === 0
                ? "Add a lead to start building your pipeline."
                : "Change the search or status filter and try again."}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile & Small Screen Lead Cards */}
            <div className="space-y-3 md:hidden">
              {filteredLeads.map((lead) => (
                <article
                  key={`mobile-${lead.id}`}
                  className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 p-3.5 shadow-[0_2px_10px_-8px_rgba(80,45,85,0.2)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#2B1D2B]">
                        {lead.first_name} {lead.last_name}
                      </p>
                      <p className="mt-0.5 break-all text-xs text-[#765F76]">
                        {lead.email}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        statusBadgeClasses[lead.status.toUpperCase()] ??
                        "bg-[#EADBE7] text-[#502D55]"
                      }`}
                    >
                      {lead.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#2B1D2B]">
                    <span className="font-medium">{lead.company_name}</span>
                    {lead.job_title && (
                      <span className="text-[#765F76]">• {lead.job_title}</span>
                    )}
                    {typeof lead.deal_value === "number" && (
                      <span className="font-medium text-[#935073]">
                        • ${lead.deal_value.toLocaleString()}
                      </span>
                    )}
                    {lead.hubspot_id && (
                      <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[10px] font-medium text-[#502D55]">
                        HubSpot synced
                      </span>
                    )}
                  </div>
                  {lead.phone && (
                    <p className="mt-1 text-xs text-[#765F76]">{lead.phone}</p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-[#E9DCD5]/75 pt-2.5">
                    {onScheduleFollowUp && (
                      <button
                        type="button"
                        aria-label={`Schedule follow-up for ${lead.first_name} ${lead.last_name}`}
                        onClick={() => onScheduleFollowUp(lead)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#EADBE7]/60 px-2.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#502D55] hover:text-white"
                      >
                        <CalendarClock size={14} />
                        <span>Follow-up</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`View ${lead.first_name} ${lead.last_name}`}
                      onClick={() => onView(lead)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                    >
                      <Eye size={14} />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${lead.first_name} ${lead.last_name}`}
                      onClick={() => {
                        setFormLead(lead);
                        setFormOpen(true);
                        setActionError("");
                        setSyncWarning("");
                        setSuccess("");
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                    >
                      <Pencil size={14} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${lead.first_name} ${lead.last_name}`}
                      onClick={() => void deleteLead(lead)}
                      disabled={deletingId === lead.id}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#935073] transition hover:bg-[#F6DBC0]/70 disabled:opacity-50"
                    >
                      {deletingId === lead.id ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* Tablet & Desktop Lead Table */}
            <div className="hidden overflow-hidden rounded-xl border border-[#E9DCD5] md:block">
              <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-[#E9DCD5] bg-[#EADBE7]/45 text-xs font-semibold text-[#502D55]">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Lead
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Company
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Job title
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right font-semibold"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9DCD5]/80 bg-[#FFFCF7]">
                  {filteredLeads.map((lead) => (
                    <tr
                      key={lead.id}
                      className="transition-colors hover:bg-[#F0E5ED]/65"
                    >
                      <td className="max-w-[270px] px-4 py-3">
                        <p className="font-semibold text-[#2B1D2B]">
                          {lead.first_name} {lead.last_name}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 break-all text-xs text-[#765F76]">
                          <span>{lead.email}</span>
                          {lead.hubspot_id && (
                            <span
                              title={`HubSpot Contact ID: ${lead.hubspot_id}`}
                              className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[10px] font-medium text-[#502D55]"
                            >
                              HubSpot synced
                            </span>
                          )}
                        </p>
                        {lead.phone && (
                          <p className="mt-0.5 text-xs text-[#765F76]">
                            {lead.phone}
                          </p>
                        )}
                      </td>
                      <td className="max-w-[190px] break-words px-4 py-3 text-[#2B1D2B]">
                        <p>{lead.company_name}</p>
                        {typeof lead.deal_value === "number" && (
                          <p className="mt-0.5 text-xs font-medium text-[#935073]">
                            Deal: ${lead.deal_value.toLocaleString()}
                          </p>
                        )}
                      </td>
                      <td className="max-w-[220px] break-words px-4 py-3 text-[#765F76]">
                        {lead.job_title || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                            statusBadgeClasses[lead.status.toUpperCase()] ??
                            "bg-[#EADBE7] text-[#502D55]"
                          }`}
                        >
                          {lead.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          {onScheduleFollowUp && (
                            <button
                              type="button"
                              title="Schedule follow-up"
                              aria-label={`Schedule follow-up for ${lead.first_name} ${lead.last_name}`}
                              onClick={() => onScheduleFollowUp(lead)}
                              className="rounded-lg p-2 text-[#935073] transition hover:bg-[#EADBE7]/75 hover:text-[#502D55]"
                            >
                              <CalendarClock size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`View ${lead.first_name} ${lead.last_name}`}
                            onClick={() => onView(lead)}
                            className="rounded-lg p-2 text-[#502D55]/80 transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${lead.first_name} ${lead.last_name}`}
                            onClick={() => {
                              setFormLead(lead);
                              setFormOpen(true);
                              setActionError("");
                              setSyncWarning("");
                              setSuccess("");
                            }}
                            className="rounded-lg p-2 text-[#502D55]/80 transition hover:bg-[#F0E5ED] hover:text-[#935073]"
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${lead.first_name} ${lead.last_name}`}
                            onClick={() => void deleteLead(lead)}
                            disabled={deletingId === lead.id}
                            className="rounded-lg p-2 text-[#502D55]/80 transition hover:bg-[#F6DBC0]/70 hover:text-[#935073] disabled:opacity-50"
                          >
                            {deletingId === lead.id ? (
                              <LoaderCircle
                                size={16}
                                className="animate-spin"
                              />
                            ) : (
                              <Trash2 size={16} />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
