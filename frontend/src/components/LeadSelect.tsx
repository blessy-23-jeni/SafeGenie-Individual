import type { Lead } from "../services/leadService";

interface LeadSelectProps {
  leads: Lead[];
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  labelClassName?: string;
  selectClassName?: string;
  emptyHintClassName?: string;
}

export default function LeadSelect({
  leads,
  value,
  onChange,
  required = true,
  labelClassName,
  selectClassName,
  emptyHintClassName,
}: LeadSelectProps) {
  return (
    <label
      className={
        labelClassName ??
        "block space-y-1.5 text-sm font-medium text-[#2B1D2B]"
      }
    >
      Lead
      <select
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={
          selectClassName ??
          "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
        }
      >
        <option value="">Select a lead</option>
        {leads.map((lead) => (
          <option key={lead.id} value={lead.id}>
            {lead.first_name} {lead.last_name} — {lead.company_name}
          </option>
        ))}
      </select>
      {leads.length === 0 && (
        <span
          className={
            emptyHintClassName ??
            "block text-xs font-normal text-[#935073]"
          }
        >
          Add a lead before using this feature.
        </span>
      )}
    </label>
  );
}
