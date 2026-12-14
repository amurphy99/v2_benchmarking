import type { StateDefinition, StateVariable, VariableType, VariableValue } from "@/api/models";

const fieldStyle = "w-full rounded-md border border-admin-border bg-white px-3 py-2 text-sm";

/** Edit a typed variable through ordinary form controls rather than raw JSON. */
function VariableInput({ variable, value, onChange }: {
  variable: StateVariable;
  value: VariableValue | undefined;
  onChange: (value: VariableValue) => void;
}) {
  if (variable.type === "boolean") {
    return <select aria-label={variable.label} className={fieldStyle} value={value == null ? "" : String(value)} onChange={(event) => onChange(event.target.value === "" ? null : event.target.value === "true")}>
      <option value="">No value</option><option value="true">Yes</option><option value="false">No</option>
    </select>;
  }
  if (variable.type === "text_list") {
    return <textarea aria-label={variable.label} className={fieldStyle} rows={3} placeholder="One item per line" value={Array.isArray(value) ? value.join("\n") : ""} onChange={(event) => onChange(event.target.value === "" ? null : event.target.value.split("\n"))} />;
  }
  return <input aria-label={variable.label} className={fieldStyle} type={variable.type === "integer" ? "number" : "text"} step={variable.type === "integer" ? 1 : undefined} value={typeof value === "string" || typeof value === "number" ? value : ""} onChange={(event) => onChange(event.target.value === "" ? null : variable.type === "integer" ? Number(event.target.value) : event.target.value)} />;
}

/** Let researchers inspect goals, compatible reply limits, and future timing settings. */
export function StateSpecificationEditor({ spec, onChange }: {
  spec: StateDefinition;
  onChange: (spec: StateDefinition) => void;
}) {
  return <div className="space-y-5">
    <p className="text-sm text-admin-subtext">Check that these goals reflect your instructions. Required goals block normal progression; optional goals do not. The robot may still move on when the participant declines or a limit is reached.</p>
    {spec.goals.map((goal, index) => <div key={index} className="space-y-3 rounded-lg border border-admin-border p-4">
      <div className="flex items-center justify-between gap-3">
        <label className="flex-1 text-sm font-medium">Goal identifier<input className={fieldStyle} value={goal.id} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, id: event.target.value } : item) })} /></label>
        <button type="button" className="text-sm text-red-700" onClick={() => onChange({ ...spec, goals: spec.goals.filter((_, i) => i !== index) })}>Remove</button>
      </div>
      <label className="block text-sm font-medium">What should happen?<textarea rows={2} className={fieldStyle} value={goal.description} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, description: event.target.value } : item) })} /></label>
      <div className="flex flex-wrap items-center gap-4">
        <label className="text-sm">Evidence from <select className="rounded border border-admin-border p-1" value={goal.actor} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, actor: event.target.value as typeof goal.actor } : item) })}><option value="user">Participant</option><option value="assistant">Robot</option></select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={goal.required} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, required: event.target.checked } : item) })} />Required</label>
      </div>
    </div>)}
    <button type="button" className="text-sm font-medium underline" onClick={() => onChange({ ...spec, goals: [...spec.goals, { id: "", description: "", actor: "user", required: true }] })}>+ Add goal</button>
    <div className="rounded-lg bg-admin-surface p-4">
      <p className="mb-3 text-sm font-medium">Current pacing: saved robot replies</p>
      <div className="grid grid-cols-2 gap-3">{(["min_turns", "max_turns"] as const).map((key) => <label key={key} className="text-sm">{key === "min_turns" ? "Minimum replies" : "Maximum replies"}<input type="number" min={1} max={100} step={1} className={fieldStyle} value={spec[key]} onChange={(event) => onChange({ ...spec, [key]: Number(event.target.value) })} /></label>)}</div>
      <p className="mb-3 mt-5 text-sm font-medium">Duration defaults (seconds)</p>
      <p className="mb-3 text-xs text-admin-subtext">Saved for Stage 4.4. These durations do not control live transitions yet.</p>
      <div className="grid grid-cols-3 gap-3">{(["min_duration_seconds", "target_duration_seconds", "max_duration_seconds"] as const).map((key, index) => <label key={key} className="text-sm">{["Minimum", "Target", "Maximum"][index]}<input type="number" min={0} max={3600} step={1} className={fieldStyle} value={spec[key]} onChange={(event) => onChange({ ...spec, [key]: Number(event.target.value) })} /></label>)}</div>
    </div>
  </div>;
}

/** Keep declarations/defaults separate from the values used by this instruction. */
export function StateVariablesEditor({ spec, values, types, onChange, onValuesChange }: {
  spec: StateDefinition;
  values: Record<string, VariableValue>;
  types: VariableType[];
  onChange: (spec: StateDefinition) => void;
  onValuesChange: (values: Record<string, VariableValue>) => void;
}) {
  const updateVariable = (index: number, changes: Partial<StateVariable>) => onChange({ ...spec, variables: spec.variables.map((item, i) => i === index ? { ...item, ...changes } : item) });
  return <div className="space-y-4">
    <p className="text-sm text-admin-subtext">Write placeholders such as <code>{"{{topic}}"}</code> in your instructions or goals. The compiler proposes their declarations. Choose their types and values here; blank values use the default.</p>
    {spec.variables.map((variable, index) => <div key={index} className="space-y-3 rounded-lg border border-admin-border p-4">
      <div className="flex items-center justify-between"><span className="text-sm font-medium">Variable {index + 1}</span><button type="button" className="text-sm text-red-700" onClick={() => {
        const remaining = { ...values }; delete remaining[variable.name]; onValuesChange(remaining);
        onChange({ ...spec, variables: spec.variables.filter((_, i) => i !== index) });
      }}>Remove</button></div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Placeholder name<input className={fieldStyle} value={variable.name} onChange={(event) => {
          const remaining = { ...values }; const previous = remaining[variable.name]; delete remaining[variable.name];
          if (previous !== undefined) remaining[event.target.value] = previous;
          onValuesChange(remaining); updateVariable(index, { name: event.target.value });
        }} /></label>
        <label className="text-sm">Display label<input className={fieldStyle} value={variable.label} onChange={(event) => updateVariable(index, { label: event.target.value })} /></label>
      </div>
      <label className="block text-sm">What does this change?<input className={fieldStyle} value={variable.description} onChange={(event) => updateVariable(index, { description: event.target.value })} /></label>
      <div className="flex items-center gap-4">
        <label className="text-sm">Type <select className="rounded border border-admin-border p-1" value={variable.type} onChange={(event) => {
          const remaining = { ...values }; delete remaining[variable.name]; onValuesChange(remaining);
          updateVariable(index, { type: event.target.value as VariableType, default: null });
        }}>{types.map((type) => <option key={type} value={type}>{({ text: "Text", text_list: "Text list", integer: "Whole number", boolean: "Yes / no" })[type]}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={variable.required} onChange={(event) => updateVariable(index, { required: event.target.checked })} />Required</label>
      </div>
      <label className="block text-sm">Default<VariableInput variable={variable} value={variable.default} onChange={(value) => updateVariable(index, { default: value })} /></label>
      <label className="block text-sm font-medium">Value for this instruction<VariableInput variable={variable} value={values[variable.name]} onChange={(value) => {
        const next = { ...values };
        if (value == null) delete next[variable.name]; else next[variable.name] = value;
        onValuesChange(next);
      }} /></label>
    </div>)}
    <button type="button" className="text-sm font-medium underline" onClick={() => onChange({ ...spec, variables: [...spec.variables, { name: "", label: "", description: "", type: "text", required: true, default: null }] })}>+ Add variable</button>
  </div>;
}
