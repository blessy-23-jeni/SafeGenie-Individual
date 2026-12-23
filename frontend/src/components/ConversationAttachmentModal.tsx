import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  LoaderCircle,
  Paperclip,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  ATTACHMENT_CATEGORY_CONFIG,
  formatAttachmentSize,
  validateAttachmentFile,
  type AttachmentCategory,
  type LocalAttachmentEntry,
} from "../services/conversationService";

export function AttachmentCategoryIcon({
  category,
  size = 15,
}: {
  category: AttachmentCategory;
  size?: number;
}) {
  if (category === "audio") return <FileAudio size={size} />;
  if (category === "video") return <FileVideo size={size} />;
  if (category === "image") return <FileImage size={size} />;
  return <FileText size={size} />;
}

interface ConversationAttachmentModalProps {
  open: boolean;
  items: LocalAttachmentEntry[];
  onClose: () => void;
  onUploadFiles: (files: File[], category: AttachmentCategory) => void;
  onRetryItem: (localId: string) => void;
  onRemoveItem: (localId: string) => void;
}

export default function ConversationAttachmentModal({
  open,
  items,
  onClose,
  onUploadFiles,
  onRetryItem,
  onRemoveItem,
}: ConversationAttachmentModalProps) {
  const [activeCategory, setActiveCategory] =
    useState<AttachmentCategory>("audio");
  const [dragActive, setDragActive] = useState(false);
  const [validationError, setValidationError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const categoryConfig = ATTACHMENT_CATEGORY_CONFIG[activeCategory];

  function handleCandidateFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const validFiles: File[] = [];
    const errors: string[] = [];

    for (const file of Array.from(fileList)) {
      const err = validateAttachmentFile(file, activeCategory);
      if (err) {
        errors.push(err);
      } else {
        validFiles.push(file);
      }
    }

    setValidationError(errors.join(" "));
    if (validFiles.length > 0) {
      onUploadFiles(validFiles, activeCategory);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    handleCandidateFiles(event.dataTransfer.files);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-3 backdrop-blur-[2px] sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="attach-media-modal-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E9DCD5] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2
              id="attach-media-modal-title"
              className="flex items-center gap-2 text-base font-bold text-[#2B1D2B] sm:text-lg"
            >
              <Paperclip size={18} className="shrink-0 text-[#935073]" />
              Attach Conversation Media
            </h2>
            <p className="mt-0.5 text-xs text-[#765F76]">
              Upload recordings, screenshots, or documents to transcribe into the
              editable analyzer.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close attachment modal"
            onClick={onClose}
            className="shrink-0 rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Four Attachment Category Tabs */}
          <div
            role="tablist"
            aria-label="Attachment category"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] p-1 sm:grid-cols-4"
          >
            {(["audio", "video", "image", "document"] as AttachmentCategory[]).map(
              (cat) => {
                const selected = activeCategory === cat;
                const cfg = ATTACHMENT_CATEGORY_CONFIG[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveCategory(cat);
                      setValidationError("");
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                      selected
                        ? "bg-[#502D55] text-white shadow-xs"
                        : "text-[#765F76] hover:bg-[#F0E5ED]/75 hover:text-[#2B1D2B]"
                    }`}
                  >
                    <AttachmentCategoryIcon category={cat} size={14} />
                    <span>{cfg.label}</span>
                  </button>
                );
              },
            )}
          </div>

          {/* Drag-and-Drop Upload Area */}
          <div
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDragActive(false);
            }}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
              dragActive
                ? "border-[#935073] bg-[#EADBE7]/55"
                : "border-[#E9DCD5] bg-[#F8F4E9]/65 hover:border-[#935073]/70"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={categoryConfig.accept}
              aria-label={`Choose ${categoryConfig.label.toLowerCase()} files`}
              onChange={(event) => {
                handleCandidateFiles(event.target.files);
                event.target.value = "";
              }}
              className="hidden"
            />
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EADBE7]/80 text-[#502D55]">
              <UploadCloud size={20} />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-[#2B1D2B]">
              Drop {categoryConfig.label.toLowerCase()} file(s) here
            </p>
            <p className="mt-1 text-xs text-[#765F76]">
              Supported: {categoryConfig.formatsText}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#502D55]"
            >
              <Paperclip size={13} />
              Choose {categoryConfig.label} File(s)
            </button>
          </div>

          {validationError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3 py-2 text-xs text-[#502D55]"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-[#935073]" />
              <span>{validationError}</span>
            </p>
          )}

          {/* Selected / Uploaded Attachments List */}
          {items.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#502D55]">
                <span>Attached Files ({items.length})</span>
                <span className="font-normal text-[#765F76]">
                  {items.filter((it) => it.stage === "completed").length} ready
                </span>
              </div>

              <div className="space-y-2">
                {items.map((entry) => {
                  const inProgress =
                    entry.stage === "uploading" || entry.stage === "processing";
                  return (
                    <div
                      key={entry.localId}
                      className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7]/75 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#502D55]">
                              <AttachmentCategoryIcon
                                category={entry.category}
                                size={11}
                              />
                              {entry.category}
                            </span>
                            <span className="truncate text-xs font-semibold text-[#2B1D2B]">
                              {entry.filename}
                            </span>
                            <span className="text-[11px] text-[#765F76]">
                              ({formatAttachmentSize(entry.sizeBytes)})
                            </span>
                          </div>

                          <div className="mt-1.5">
                            {entry.stage === "uploading" && (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-[#765F76]">
                                  <span>Uploading…</span>
                                  <span>{entry.progress}%</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F0E5ED]">
                                  <div
                                    className="h-full rounded-full bg-[#935073] transition-all"
                                    style={{ width: `${entry.progress}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {entry.stage === "processing" && (
                              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#502D55]">
                                <LoaderCircle
                                  size={12}
                                  className="animate-spin text-[#935073]"
                                />
                                Extracting text &amp; transcribing media…
                              </p>
                            )}

                            {entry.stage === "completed" && (
                              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                                <CheckCircle2 size={12} />
                                Extracted into transcript editor
                              </p>
                            )}

                            {entry.stage === "failed" && (
                              <div className="space-y-1.5">
                                <p className="flex items-start gap-1 text-[11px] text-[#935073]">
                                  <AlertCircle
                                    size={12}
                                    className="mt-0.5 shrink-0"
                                  />
                                  <span>
                                    {entry.errorMessage ||
                                      "AI processing failed."}
                                    {entry.serverAttachment
                                      ? " Uploaded file is safely preserved."
                                      : ""}
                                  </span>
                                </p>
                                {entry.serverAttachment && (
                                  <button
                                    type="button"
                                    onClick={() => onRetryItem(entry.localId)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-1 text-[11px] font-semibold text-[#502D55] transition hover:bg-[#F0E5ED]"
                                  >
                                    <RefreshCw size={11} />
                                    Retry Processing
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={`Remove ${entry.filename}`}
                          title={inProgress ? "Cancel & remove" : "Remove file"}
                          onClick={() => onRemoveItem(entry.localId)}
                          className="shrink-0 rounded-lg p-1.5 text-[#765F76] transition hover:bg-[#F6DBC0]/65 hover:text-[#502D55]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[#E9DCD5] bg-[#F8F4E9]/55 px-4 py-3 sm:px-5">
          <p className="text-[11px] text-[#765F76]">
            Uploads run in the background so you can keep editing.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center rounded-xl bg-[#502D55] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#935073]"
          >
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
