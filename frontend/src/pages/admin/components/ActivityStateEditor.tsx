import { FiArrowDown, FiArrowUp, FiEdit3, FiFileText, FiRefreshCw, FiSliders, FiTarget, FiTrash2 } from "react-icons/fi";
import type { ActivityBinding, RAGInstructions, StateDefinition } from "@/api/models";
import { StateSpecificationEditor, VariableValuesEditor } from "@/components/modals/StateSpecificationEditor";

const fieldStyle = "w-full min-w-0 rounded-md border border-admin-border bg-white px-3 py-2 text-sm";
const buttonStyle = "inline-flex items-center justify-center gap-2 rounded-md border border-admin-border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40";

/** Keep one state's values and activity-specific goals together for researcher review. */
export function ActivityStateEditor({ binding, index, total, instructions, placeholderPattern, onChange, onMove, onRemove, onEditState, onGenerate }: {
  binding: ActivityBinding;
  index: number;
  total: number;
  instructions: RAGInstructions[];
  placeholderPattern?: string;
  onChange: (values: Partial<ActivityBinding>) => void;
  onMove: (direction: number) => void;
  onRemove: () => void;
  onEditState: (source: RAGInstructions) => void;
  onGenerate: () => void;
}) {
  const source = instructions.find((item) => item.id === binding.instruction_id);
  const publication = source?.published_definition;
  const values = { ...publication?.variable_values, ...binding.variable_values };
  const baseSpec = publication?.source_spec ? structuredClone(publication.source_spec) : null;
  if (baseSpec && placeholderPattern) {
    const pattern = new RegExp("\\{\\{\\s*(" + placeholderPattern + ")\\s*\\}\\}", "g");
    baseSpec.goals = baseSpec.goals.map((goal) => ({ ...goal,
      description: goal.description.replace(pattern, (match, name: string) => Object.prototype.hasOwnProperty.call(values, name) ? values[name] : match) }));
  }
  const customized = binding.custom_spec !== null && (!!binding.custom_spec || !!binding.draft_spec && "goals" in binding.draft_spec);
  const spec: StateDefinition | null = binding.custom_spec === null ? baseSpec
    : binding.custom_spec ?? (binding.draft_spec && "goals" in binding.draft_spec ? binding.draft_spec as StateDefinition : baseSpec);
  const generating = ["queued", "running"].includes(binding.compilation_status ?? "");
  const outdated = customized && binding.spec_current === false && !binding.custom_spec;

  return <article className={`min-w-0 overflow-hidden rounded-xl border bg-white ${binding.enabled ? "border-admin-border shadow-sm" : "border-dashed border-admin-border opacity-70"}`}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-admin-border bg-admin-muted2 px-[1rem] py-[0.75rem]">
      <label className="min-w-0 max-w-full text-sm font-semibold">
        <span className="inline-flex max-w-full items-center gap-3">
          <input className="shrink-0" type="checkbox" checked={binding.enabled} onChange={(event) => onChange({ enabled: event.target.checked })} />
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-admin-accentSoft text-admin-accent2">{index + 1}</span>
          <span className="min-w-0 break-words">{source?.name || "Choose state instructions"}</span>
        </span>
      </label>
      <div className="flex gap-2">
        <button type="button" className={buttonStyle} aria-label={`Move state ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)}><FiArrowUp aria-hidden="true" /></button>
        <button type="button" className={buttonStyle} aria-label={`Move state ${index + 1} down`} disabled={index === total - 1} onClick={() => onMove(1)}><FiArrowDown aria-hidden="true" /></button>
        <button type="button" className={`${buttonStyle} text-red-700`} aria-label={`Remove state ${index + 1}`} onClick={onRemove}><FiTrash2 aria-hidden="true" /><span>Remove</span></button>
      </div>
    </div>
    <div className="min-w-0 space-y-4 p-[1rem]">
      <label className="block w-full text-sm font-medium"><span className="mb-1 flex items-center gap-2 text-blue-800"><FiFileText aria-hidden="true" />State instructions</span>
        <select className={fieldStyle} value={binding.instruction_id} onChange={(event) => onChange({ instruction_id: Number(event.target.value), variable_values: {}, custom_spec: null, copy_from: undefined, draft_spec: {}, spec_current: true, compilation_status: "not_requested", compilation_error: "" })}>
          {!source && <option value={binding.instruction_id}>Unavailable instructions</option>}
          {instructions.map((item) => <option key={item.id} value={item.id} disabled={!item.published_revision}>{item.name}</option>)}
        </select>
      </label>
      {source && <button type="button" className="inline-flex items-center gap-2 text-xs text-blue-800 underline" onClick={() => onEditState(source)}><FiEdit3 aria-hidden="true" />View or edit reusable instructions</button>}

      <details className="rounded-lg border border-teal-200 bg-teal-50/40 p-[0.75rem]">
        <summary className="cursor-pointer text-sm font-semibold text-teal-900"><FiSliders className="mr-2 inline-block" aria-hidden="true" />Values for this state only</summary>
        <div className="mt-4">
          {Object.keys(publication?.variable_values ?? {}).length
            ? <VariableValuesEditor variables={publication!.variable_values!} values={binding.variable_values} onChange={(variable_values) => onChange({ variable_values, spec_current: customized ? false : true, compilation_status: customized || generating ? "superseded" : "not_requested", compilation_error: "" })} />
            : <p className="text-sm text-admin-subtext">These instructions have no variable placeholders.</p>}
        </div>
      </details>

      <details className="rounded-lg border border-violet-200 bg-violet-50/40 p-[0.75rem]">
        <summary className="cursor-pointer text-sm font-semibold text-violet-900"><FiTarget className="mr-2 inline-block" aria-hidden="true" />Goals for this activity{generating ? " · Generating…" : outdated ? " · Needs updating" : customized ? " · Customized" : ""}</summary>
        <div className="mt-4 space-y-4">
          <p className="text-sm text-admin-subtext">Generate goals from this state's values, or edit them below. Your changes apply only to this state in this activity.</p>
          {outdated && <p role="status" className="rounded-md bg-amber-50 p-[0.75rem] text-sm text-amber-900">The values or reusable instructions changed. Generate updated goals, edit them, or return to the shared goals before publishing.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${buttonStyle} border-violet-300 text-violet-900`} disabled={generating || !publication?.source_spec} onClick={onGenerate}><FiRefreshCw className={generating ? "animate-spin" : ""} aria-hidden="true" />{generating ? "Generating goals…" : "Generate goals from these values"}</button>
            {(customized || generating) && <button type="button" className={buttonStyle} onClick={() => onChange({ custom_spec: null, draft_spec: {}, spec_current: true, compilation_status: "not_requested", compilation_error: "" })}>Use shared goals</button>}
          </div>
          {binding.compilation_error && <p role="alert" className="text-sm text-red-700">{binding.compilation_error}</p>}
          {spec && <StateSpecificationEditor spec={spec} onChange={(custom_spec) => onChange({ custom_spec, spec_current: true, compilation_status: "ready", compilation_error: "" })} />}
        </div>
      </details>
    </div>
  </article>;
}
