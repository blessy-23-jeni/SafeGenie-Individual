import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import {
  importLeads,
  previewLeadImport,
} from "../services/leadService";
import type {
  LeadImportField,
  LeadImportIssue,
  LeadImportMapping,
  LeadImportPreview,
  LeadImportResult,
} from "../services/leadService";

interface LeadImportModalProps {
  onClose: () => void;
  onImportComplete: () => void;
}

const fields: {
  key: LeadImportField;
  label: string;
  required: boolean;
}[] = [
  { key: "first_name", label: "First name", required: true },
  { key: "last_name", label: "Last name", required: true },
  { key: "email", label: "Email", required: true },
  { key: "phone", label: "Phone", required: false },
  { key: "company_name", label: "Company", required: true },
  { key: "job_title", label: "Job title", required: false },
  { key: "status", label: "Status", required: false },
  { key: "deal_value", label: "Deal value", required: false },
  { key: "notes", label: "Notes", required: false },
];

const initialMapping: LeadImportMapping = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  company_name: "",
  job_title: "",
  status: "",
  deal_value: "",
  notes: "",
};

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-sm text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

function ImportIssues({ issues }: { issues: LeadImportIssue[] }) {
  if (!issues.length) {
    return (
      <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-sm text-[#502D55]">
        No invalid or duplicate rows found.
      </p>
    );
  }

  return (
    <div className="max-h-44 overflow-y-auto rounded-xl border border-[#E9DCD5] bg-[#FFFCF7]">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-[#EADBE7]/55 text-[#502D55]">
          <tr>
            <th className="px-3 py-2 font-semibold">Row</th>
            <th className="px-3 py-2 font-semibold">Email</th>
            <th className="px-3 py-2 font-semibold">Issue</th>
            <th className="px-3 py-2 font-semibold">Reason</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue, index) => (
            <tr
              key={`${issue.row_number}-${issue.kind}-${index}`}
              className="border-t border-[#E9DCD5]/70 align-top text-[#2B1D2B] transition hover:bg-[#F0E5ED]/55"
            >
              <td className="whitespace-nowrap px-3 py-2 font-medium">
                {issue.row_number}
              </td>
              <td className="max-w-40 break-all px-3 py-2 text-[#765F76]">
                {issue.email || "—"}
              </td>
              <td className="whitespace-nowrap px-3 py-2 capitalize text-[#502D55]">
                {issue.kind}
              </td>
              <td className="px-3 py-2">{issue.reasons.join(" ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CountCard({
  label,
  count,
  tone,
}: {
  label: string;
  count: number;
  tone: "blue" | "green" | "amber" | "red";
}) {
  const tones = {
    blue: "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]",
    green: "border border-[#EADBE7] bg-[#EADBE7]/75 text-[#502D55]",
    amber: "border border-[#F6DBC0] bg-[#F6DBC0]/65 text-[#502D55]",
    red: "border border-[#935073]/25 bg-[#935073]/15 text-[#935073]",
  };

  return (
    <div className={`rounded-xl px-3 py-2.5 ${tones[tone]}`}>
      <p className="text-xl font-semibold">{count}</p>
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

export default function LeadImportModal({
  onClose,
  onImportComplete,
}: LeadImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<LeadImportPreview | null>(null);
  const [mapping, setMapping] = useState<LeadImportMapping>(initialMapping);
  const [mappingNeedsValidation, setMappingNeedsValidation] = useState(false);
  const [result, setResult] = useState<LeadImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  async function loadPreview(selectedFile: File, selectedMapping?: LeadImportMapping) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const nextPreview = await previewLeadImport(selectedFile, selectedMapping);
      setPreview(nextPreview);
      setMapping(nextPreview.mapping);
      setMappingNeedsValidation(false);
    } catch (previewError) {
      setPreview(null);
      setError(
        previewError instanceof Error
          ? previewError.message
          : "Unable to preview this dataset.",
      );
    } finally {
      setBusy(false);
    }
  }

  function selectFile(selectedFile?: File) {
    if (!selectedFile) return;
    const extension = selectedFile.name.split(".").pop()?.toLowerCase();
    if (!["csv", "xlsx"].includes(extension ?? "")) {
      setError("Choose a CSV or .xlsx file.");
      return;
    }
    if (selectedFile.size > 5 * 1024 * 1024) {
      setError("Files may not exceed 5 MB.");
      return;
    }

    setFile(selectedFile);
    setPreview(null);
    setMapping(initialMapping);
    setMappingNeedsValidation(false);
    setError("");
    void loadPreview(selectedFile);
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    selectFile(event.dataTransfer.files[0]);
  }

  async function validateMapping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file) await loadPreview(file, mapping);
  }

  async function confirmImport() {
    if (!file || !preview || mappingNeedsValidation || preview.valid_count === 0) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const importResult = await importLeads(file, mapping);
      setResult(importResult);
      if (importResult.successful_count > 0) onImportComplete();
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "Unable to import this dataset.",
      );
    } finally {
      setBusy(false);
    }
  }

  function updateMapping(field: LeadImportField, column: string) {
    setMapping((current) => ({ ...current, [field]: column }));
    setMappingNeedsValidation(true);
    setResult(null);
  }

  const displayedIssues = result?.issues ?? preview?.issues ?? [];
  const sampleFields = fields.filter((field) => mapping[field.key]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-3 sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-import-title"
        className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E9DCD5] bg-[#FFFCF7] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <FileSpreadsheet size={20} />
            </span>
            <div>
              <h2
                id="lead-import-title"
                className="text-lg font-semibold text-[#2B1D2B]"
              >
                Upload lead dataset
              </h2>
              <p className="text-sm text-[#765F76]">
                Preview, map, and validate records before saving them.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close dataset import"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-50"
          >
            <X size={19} />
          </button>
        </header>

        <div className="space-y-5 p-4 sm:p-5">
          <input
            id="lead-import-file"
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={onFileChange}
            className="sr-only"
          />
          <label
            htmlFor="lead-import-file"
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDragging(false);
              }
            }}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
              dragging
                ? "border-[#935073] bg-[#EADBE7]/45"
                : "border-[#E9DCD5] bg-[#F8F4E9]/70 hover:border-[#935073] hover:bg-[#F0E5ED]/55"
            }`}
          >
            {file ? (
              <>
                <span className="mb-2 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] p-2.5 text-[#935073] shadow-xs">
                  {file.name.toLowerCase().endsWith(".csv") ? (
                    <FileText size={22} />
                  ) : (
                    <FileSpreadsheet size={22} />
                  )}
                </span>
                <span className="font-medium text-[#2B1D2B]">{file.name}</span>
                <span className="mt-1 text-xs text-[#765F76]">
                  {(file.size / 1024).toFixed(1)} KB · Choose a different file or drop
                  another here
                </span>
              </>
            ) : (
              <>
                <span className="mb-2 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] p-2.5 text-[#935073] shadow-xs">
                  <Upload size={22} />
                </span>
                <span className="font-medium text-[#2B1D2B]">
                  Drop your dataset here or choose a file
                </span>
                <span className="mt-1 text-xs text-[#765F76]">
                  CSV or Excel (.xlsx), up to 5 MB and 10,000 rows
                </span>
              </>
            )}
          </label>

          {error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-sm text-[#502D55]"
            >
              <AlertCircle
                size={17}
                className="mt-0.5 shrink-0 text-[#935073]"
              />
              {error}
            </p>
          )}

          {busy && (
            <div
              role="status"
              className="flex items-center gap-2 text-sm text-[#765F76]"
            >
              <LoaderCircle size={17} className="animate-spin text-[#935073]" />
              {result ? "Importing leads..." : "Validating dataset..."}
            </div>
          )}

          {preview && (
            <>
              <form
                onSubmit={validateMapping}
                className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/45 p-4"
              >
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[#2B1D2B]">Map your columns</h3>
                    <p className="mt-1 text-xs text-[#765F76]">
                      Required fields must be mapped. Optional fields can be left
                      unmapped.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
                  >
                    <RefreshCw size={14} />
                    Validate preview
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {fields.map((field) => (
                    <label
                      key={field.key}
                      className="space-y-1 text-xs font-medium text-[#765F76]"
                    >
                      {field.label}
                      {field.required ? " *" : ""}
                      <select
                        aria-label={`Map ${field.label}`}
                        value={mapping[field.key]}
                        onChange={(event) =>
                          updateMapping(field.key, event.target.value)
                        }
                        className={fieldClasses}
                      >
                        <option value="">Not mapped</option>
                        {preview.columns.map((column) => (
                          <option key={column} value={column}>
                            {column}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                {mappingNeedsValidation && (
                  <p className="mt-3 text-xs font-medium text-[#935073]">
                    Validate the updated mapping before importing.
                  </p>
                )}
              </form>

              {result ? (
                <section
                  role="status"
                  aria-label="Import summary"
                  className="space-y-3 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/35 p-4"
                >
                  <div>
                    <h3 className="font-semibold text-[#2B1D2B]">Import complete</h3>
                    <p className="mt-1 text-xs text-[#765F76]">
                      {result.filename} · {result.company_count} companies associated · {result.companies_created} new profiles
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <CountCard
                      label="Successful"
                      count={result.successful_count}
                      tone="green"
                    />
                    <CountCard
                      label="Failed"
                      count={result.failed_count}
                      tone="red"
                    />
                    <CountCard
                      label="Duplicates"
                      count={result.duplicate_count}
                      tone="amber"
                    />
                    <CountCard
                      label="Blank rows"
                      count={result.ignored_blank_rows}
                      tone="blue"
                    />
                  </div>
                  <ImportIssues issues={result.issues} />
                </section>
              ) : (
                <>
                  <section className="space-y-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/45 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-[#2B1D2B]">
                          Preview records
                        </h3>
                        <p className="mt-1 text-xs text-[#765F76]">
                          Showing {Math.min(preview.sample_rows.length, 10)} of{" "}
                          {preview.total_rows} data rows
                          {preview.sheet_name ? ` · Sheet: ${preview.sheet_name}` : ""}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <CountCard
                          label="Ready"
                          count={preview.valid_count}
                          tone="green"
                        />
                        <CountCard
                          label="Invalid"
                          count={preview.failed_count}
                          tone="red"
                        />
                        <CountCard
                          label="Duplicates"
                          count={preview.duplicate_count}
                          tone="amber"
                        />
                        <CountCard
                          label="Blank rows"
                          count={preview.ignored_blank_rows}
                          tone="blue"
                        />
                      </div>
                    </div>

                    {preview.sample_rows.length > 0 && sampleFields.length > 0 ? (
                      <div className="overflow-x-auto rounded-xl border border-[#E9DCD5] bg-[#FFFCF7]">
                        <table className="w-full min-w-[560px] text-left text-xs">
                          <thead className="bg-[#EADBE7]/55 text-[#502D55]">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Source row</th>
                              {sampleFields.map((field) => (
                                <th
                                  key={field.key}
                                  className="px-3 py-2 font-semibold"
                                >
                                  {field.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {preview.sample_rows.map((row) => (
                              <tr
                                key={row.row_number}
                                className="border-t border-[#E9DCD5]/70 text-[#2B1D2B] transition hover:bg-[#F0E5ED]/55"
                              >
                                <td className="px-3 py-2 font-medium">{row.row_number}</td>
                                {sampleFields.map((field) => (
                                  <td
                                    key={field.key}
                                    className="max-w-52 truncate px-3 py-2"
                                  >
                                    {row.values[mapping[field.key]] || "—"}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-sm text-[#502D55]">
                        Map at least the required fields to preview lead values.
                      </p>
                    )}
                  </section>
                  <section className="space-y-2">
                    <div className="flex items-center gap-2">
                      {displayedIssues.length ? (
                        <AlertCircle size={16} className="text-[#935073]" />
                      ) : (
                        <CheckCircle2 size={16} className="text-[#502D55]" />
                      )}
                      <h3 className="text-sm font-semibold text-[#2B1D2B]">
                        {displayedIssues.length
                          ? `Rows needing attention (${displayedIssues.length})`
                          : "Validation"}
                      </h3>
                    </div>
                    <ImportIssues issues={displayedIssues} />
                  </section>
                </>
              )}
            </>
          )}
        </div>

        <footer className="sticky bottom-0 flex flex-col-reverse justify-end gap-2 border-t border-[#E9DCD5] bg-[#FFFCF7] px-5 py-4 sm:flex-row">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-sm font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
          >
            {result ? "Close" : "Cancel"}
          </button>
          {!result && (
            <button
              type="button"
              onClick={() => void confirmImport()}
              disabled={
                busy ||
                !file ||
                !preview ||
                mappingNeedsValidation ||
                preview.valid_count === 0
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy && <LoaderCircle size={16} className="animate-spin" />}
              Import {preview?.valid_count ?? 0} valid leads
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
