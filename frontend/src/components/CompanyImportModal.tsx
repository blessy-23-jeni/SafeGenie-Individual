import { AlertCircle, Building2, CheckCircle2, LoaderCircle, Upload, X } from "lucide-react";
import { useState } from "react";
import type { ChangeEvent } from "react";
import {
  importCompanies,
  previewCompanyImport,
} from "../services/platformService";
import type {
  CompanyImportPreview,
  CompanyImportResult,
} from "../services/platformService";

interface CompanyImportModalProps {
  onClose: () => void;
  onImportComplete: () => void;
}

export default function CompanyImportModal({
  onClose,
  onImportComplete,
}: CompanyImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CompanyImportPreview | null>(null);
  const [result, setResult] = useState<CompanyImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0];
    event.target.value = "";
    if (!nextFile) return;
    if (!nextFile.name.toLowerCase().endsWith(".csv")) {
      setError("Choose a company CSV file.");
      return;
    }
    if (nextFile.size > 5 * 1024 * 1024) {
      setError("Files may not exceed 5 MB.");
      return;
    }
    setFile(nextFile);
    setResult(null);
    setPreview(null);
    setError("");
    setBusy(true);
    try {
      setPreview(await previewCompanyImport(nextFile));
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "Unable to preview companies.");
    } finally {
      setBusy(false);
    }
  }

  async function submitImport() {
    if (!file || !preview || preview.valid_count === 0) return;
    setBusy(true);
    setError("");
    try {
      const imported = await importCompanies(file);
      setResult(imported);
      if (imported.successful_count || imported.updated_count) onImportComplete();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Unable to import companies.");
    } finally {
      setBusy(false);
    }
  }

  const activeIssues = result?.issues ?? preview?.issues ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-3 sm:p-5">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="company-import-title"
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E9DCD5] bg-[#FFFCF7] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <Building2 size={20} />
            </span>
            <div>
              <h2
                id="company-import-title"
                className="font-semibold text-[#2B1D2B]"
              >
                Import company dataset
              </h2>
              <p className="text-sm text-[#765F76]">
                Preview and validate company profiles before saving.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close company import"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-[#E9DCD5] bg-[#F8F4E9]/70 px-4 py-6 text-center transition hover:border-[#935073] hover:bg-[#F0E5ED]/55">
            <Upload size={21} className="mb-2 text-[#935073]" />
            <span className="text-sm font-medium text-[#2B1D2B]">
              {file?.name ?? "Choose a company CSV file"}
            </span>
            <span className="mt-1 text-xs text-[#765F76]">
              Up to 5 MB and 10,000 rows
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => void selectFile(event)}
              className="sr-only"
            />
          </label>

          {busy && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-[#765F76]"
            >
              <LoaderCircle size={16} className="animate-spin text-[#935073]" />
              {result ? "Importing profiles…" : "Validating dataset…"}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-sm text-[#502D55]"
            >
              <AlertCircle
                size={16}
                className="mt-0.5 shrink-0 text-[#935073]"
              />
              {error}
            </p>
          )}

          {preview && (
            <section className="space-y-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/45 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-[#2B1D2B]">
                    {result ? "Import complete" : "Dataset preview"}
                  </h3>
                  <p className="text-xs text-[#765F76]">
                    {preview.filename} · {preview.columns.join(", ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="rounded-full bg-[#EADBE7] px-2.5 py-1 text-[#502D55]">
                    Ready {preview.valid_count}
                  </span>
                  <span className="rounded-full bg-[#F6DBC0] px-2.5 py-1 text-[#502D55]">
                    Skipped {preview.skipped_count}
                  </span>
                  <span className="rounded-full bg-[#935073]/15 px-2.5 py-1 text-[#935073]">
                    Invalid {preview.failed_count}
                  </span>
                  <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1 text-[#765F76]">
                    Duplicates {preview.duplicate_count}
                  </span>
                </div>
              </div>
              {result && (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3.5 py-2.5 text-sm text-[#502D55]"
                >
                  <CheckCircle2 size={16} className="shrink-0 text-[#935073]" />{" "}
                  {result.successful_count} added · {result.updated_count} updated ·{" "}
                  {result.contacts_created} contacts created ·{" "}
                  {result.contacts_updated} contacts updated ·{" "}
                  {result.skipped_count} skipped · {result.failed_count} failed
                </p>
              )}
              {preview.sample_rows.length > 0 && (
                <div className="max-h-44 overflow-auto rounded-xl border border-[#E9DCD5] bg-[#FFFCF7]">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="sticky top-0 bg-[#EADBE7]/55 text-[#502D55]">
                      <tr>
                        {preview.columns.map((column) => (
                          <th key={column} className="px-3 py-2 font-semibold">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample_rows.slice(0, 5).map((row, index) => (
                        <tr
                          key={index}
                          className="border-t border-[#E9DCD5]/70 text-[#2B1D2B] transition hover:bg-[#F0E5ED]/55"
                        >
                          {preview.columns.map((column) => (
                            <td
                              key={column}
                              className="max-w-48 truncate px-3 py-2"
                            >
                              {row[column] || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {activeIssues.length > 0 && (
                <div className="max-h-36 overflow-auto rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/35 p-3 text-xs text-[#502D55]">
                  {activeIssues.map((issue, index) => (
                    <p key={`${issue.row_number}-${index}`} className="py-1">
                      Row {issue.row_number} · {issue.company_name || "Company"} ·{" "}
                      {issue.reasons.join(" ")}
                    </p>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-[#E9DCD5] bg-[#FFFCF7] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-sm font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
          >
            Close
          </button>
          {!result && (
            <button
              type="button"
              onClick={() => void submitImport()}
              disabled={busy || !preview || preview.valid_count === 0}
              className="rounded-xl bg-[#935073] px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-50"
            >
              Import {preview?.valid_count ?? 0} companies
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
