import type { StateDefinition } from "@/api/models";
import { FiClock, FiPlus, FiTarget, FiTrash2 } from "react-icons/fi";

const fieldStyle = "w-full rounded-md border border-admin-border bg-white px-3 py-2 text-sm";

/** Reuse plain text values across activities without adding variable metadata. */
export function VariableValuesEditor({ variables, values, onChange }: {
  variables: Record<string, string>;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  return <div className="grid min-w-0 gap-4">{Object.entries(variables).map(([name, value]) => {
    const overridden = Object.prototype.hasOwnProperty.call(values, name);
    const effective = overridden ? values[name] : value;
    return <div key={name} className="min-w-0">
      <label className="block w-full text-sm font-medium"><code>{`{{${name}}}`}</code>
        <textarea className={`${fieldStyle} resize-y`} rows={3} value={effective} onChange={(event) => onChange({ ...values, [name]: event.target.value })} />
      </label>
      {overridden && <button type="button" className="mt-1 text-xs text-admin-subtext underline" onClick={() => { const next = { ...values }; delete next[name]; onChange(next); }}>Use shared value</button>}
    </div>;
  })}</div>;
}

/** Let researchers inspect goals, compatible reply limits, and future timing settings. */
export function StateSpecificationEditor({ spec, onChange }: {
  spec: StateDefinition;
  onChange: (spec: StateDefinition) => void;
}) {
  return <div className="space-y-5">
    <p className="text-sm text-admin-subtext">Check what should happen during this part of the conversation. Required goals help decide when to move on; the participant can still decline or ask to stop.</p>
    {spec.goals.map((goal, index) => <div key={goal.id} className="space-y-3 rounded-lg border border-violet-200 bg-white p-[1rem]">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-semibold text-violet-900"><FiTarget aria-hidden="true" />Goal {index + 1}</span>
        <button type="button" className="inline-flex items-center gap-2 text-sm text-red-700" onClick={() => onChange({ ...spec, goals: spec.goals.filter((_, i) => i !== index) })}><FiTrash2 aria-hidden="true" />Remove</button>
      </div>
      <label className="block w-full text-sm font-medium">What should happen?<textarea rows={2} className={`${fieldStyle} resize-y`} value={goal.description} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, description: event.target.value } : item) })} /></label>
      <div className="flex flex-wrap items-center gap-4">
        <label className="text-sm">Who does this? <select className="rounded border border-admin-border p-1" value={goal.actor} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, actor: event.target.value as typeof goal.actor } : item) })}><option value="user">Participant</option><option value="assistant">Robot</option></select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={goal.required} onChange={(event) => onChange({ ...spec, goals: spec.goals.map((item, i) => i === index ? { ...item, required: event.target.checked } : item) })} />Required to move on</label>
      </div>
    </div>)}
    <button type="button" className="inline-flex items-center gap-2 text-sm font-medium text-violet-900 underline" onClick={() => {
      let index = 1;
      while (spec.goals.some((goal) => goal.id === `goal_${index}`)) index++;
      onChange({ ...spec, goals: [...spec.goals, { id: `goal_${index}`, description: "", actor: "user", required: true }] });
    }}><FiPlus aria-hidden="true" />Add goal</button>
    <details className="rounded-lg border border-admin-border bg-admin-muted2 p-[1rem]">
      <summary className="cursor-pointer text-sm font-medium"><FiClock className="mr-2 inline-block" aria-hidden="true" />Conversation length</summary>
      <p className="mb-3 mt-4 text-sm font-medium">Reply limits</p>
      <div className="grid grid-cols-2 gap-3">{(["min_turns", "max_turns"] as const).map((key) => <label key={key} className="text-sm">{key === "min_turns" ? "Minimum replies" : "Maximum replies"}<input type="number" min={1} max={100} step={1} className={fieldStyle} value={spec[key]} onChange={(event) => onChange({ ...spec, [key]: Number(event.target.value) })} /></label>)}</div>
      <p className="mb-3 mt-5 text-sm font-medium">Planned duration (seconds)</p>
      <p className="mb-3 text-xs text-admin-subtext">Duration targets are saved for planning. Reply limits currently control conversation pacing.</p>
      <div className="grid grid-cols-3 gap-3">{(["min_duration_seconds", "target_duration_seconds", "max_duration_seconds"] as const).map((key, index) => <label key={key} className="text-sm">{["Minimum", "Target", "Maximum"][index]}<input type="number" min={0} max={3600} step={1} className={fieldStyle} value={spec[key]} onChange={(event) => onChange({ ...spec, [key]: Number(event.target.value) })} /></label>)}</div>
    </details>
  </div>;
}

export interface VariableEntry {
  name: string;
  value: string;
}

/** Define only the placeholder name and the text substituted for it. */
export function StateVariablesEditor({ variables, maxVariables, maxValueLength, onChange }: {
  variables: VariableEntry[];
  maxVariables?: number;
  maxValueLength?: number;
  onChange: (variables: VariableEntry[]) => void;
}) {
  const updateVariable = (index: number, changes: Partial<VariableEntry>) => onChange(variables.map((item, i) => i === index ? { ...item, ...changes } : item));
  return <div className="space-y-4">
    <p className="text-sm text-admin-subtext">For each placeholder such as <code>{"{{topic}}"}</code>, enter its name without braces and the text to use. Every placeholder must have a matching variable before saving. Values can contain multiple lines or be empty.</p>
    {variables.map((variable, index) => <div key={index} className="min-w-0 space-y-3 rounded-lg border border-admin-border p-[1rem]">
      <div className="flex items-center justify-between gap-3">
        <label className="min-w-0 flex-1 text-sm">Placeholder name<input className={fieldStyle} value={variable.name} placeholder="topic" onChange={(event) => updateVariable(index, { name: event.target.value })} /></label>
        <button type="button" className="text-sm text-red-700" onClick={() => onChange(variables.filter((_, i) => i !== index))}>Remove</button>
      </div>
      <label className="block w-full text-sm">Value<textarea className={`${fieldStyle} resize-y`} rows={3} maxLength={maxValueLength} value={variable.value} onChange={(event) => updateVariable(index, { value: event.target.value })} /></label>
    </div>)}
    <button type="button" disabled={maxVariables !== undefined && variables.length >= maxVariables} className="text-sm font-medium underline disabled:opacity-40" onClick={() => onChange([...variables, { name: "", value: "" }])}>+ Add variable</button>
  </div>;
}
