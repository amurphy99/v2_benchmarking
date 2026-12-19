import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FiCheckCircle, FiFileText, FiEye, FiSliders, FiTarget, FiX } from "react-icons/fi";
import type { CreateRAGInstructionsPayload, RAGInstructions, StateDefinition, StatePreview } from "@/api/models";
import { compileRAGInstruction, createRAGInstruction, getRAGInstructions, getStateAuthoringSchema, previewRAGInstruction, publishRAGInstruction, updateRAGInstructions } from "@/api/endpoints/raginstructions";
import { StateSpecificationEditor, StateVariablesEditor, type VariableEntry } from "./StateSpecificationEditor";
import { compilationStatusLabels, publicationStatus } from "@/utils/styling/activityLabels";

type Mode = "create" | "edit";
type Tab = "instructions" | "specification" | "variables" | "preview";

interface RAGInstructionModalProps {
  isOpen: boolean;
  mode: Mode;
  initialValues?: RAGInstructions;
  existingNames: string[];
  onClose: () => void;
  onSaved: (instruction: RAGInstructions) => void;
}

/** Review an asynchronous compiler draft through ordinary researcher-facing forms. */
export default function RAGInstructionModal({ isOpen, mode, initialValues, existingNames, onClose, onSaved }: RAGInstructionModalProps) {
  const queryClient = useQueryClient();
  const [instruction, setInstruction] = useState<RAGInstructions | undefined>(initialValues);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [instructionOrder, setInstructionOrder] = useState("1");
  const [spec, setSpec] = useState<StateDefinition | null>(null);
  const [variables, setVariables] = useState<VariableEntry[]>([]);
  const [dirty, setDirty] = useState(false);
  const [specDirty, setSpecDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("instructions");
  const [preview, setPreview] = useState<StatePreview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data: authoring } = useQuery({ queryKey: ["stateAuthoringSchema"], queryFn: getStateAuthoringSchema, enabled: isOpen });
  const { data: remote } = useQuery({
    queryKey: ["ragInstruction", initialValues?.id],
    queryFn: () => getRAGInstructions(initialValues!.id),
    enabled: isOpen && !!initialValues?.id,
    refetchInterval: (query) => ["queued", "running"].includes(query.state.data?.compilation_status ?? "") ? 2000 : false,
  });

  /** Adopt saved/compiler results only when they cannot replace unsaved researcher edits. */
  const loadInstruction = (row: RAGInstructions | undefined) => {
    setInstruction(row);
    setName(row?.name ?? "");
    setDescription(row?.description ?? "");
    setInstructions(row?.instructions ?? "");
    setInstructionOrder(String(row?.instruction_order ?? 1));
    setSpec(row && "goals" in row.draft_spec ? row.draft_spec as StateDefinition : null);
    setVariables(Object.entries(row?.variable_values ?? {}).map(([name, value]) => ({ name, value })));
    setDirty(false);
    setSpecDirty(false);
    setPreview(null);
  };

  // Reset fields whenever the modal opens for a different instruction.
  useEffect(() => {
    if (!isOpen) return;
    loadInstruction(initialValues);
    setTab("instructions");
    setError(null);
    // The row is refreshed separately below so background polling preserves unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialValues?.id, mode]);

  useEffect(() => {
    if (!isOpen || !remote || dirty || busy || !instruction || remote.id !== instruction.id) return;
    // Focus refetches can return the same row, or an older request can finish after
    // a save. Neither should reset the form, its preview, or its saved revision.
    if (remote.revision < instruction.revision || (remote.revision === instruction.revision && remote.spec_revision < instruction.spec_revision)) return;
    if (remote.revision !== instruction.revision || remote.spec_revision !== instruction.spec_revision
      || remote.compilation_status !== instruction.compilation_status || remote.compilation_error !== instruction.compilation_error
      || remote.published_revision !== instruction.published_revision) loadInstruction(remote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, remote, dirty, busy, instruction]);

  if (!isOpen) return null;

  const sourceChanged = !!instruction && (instructions !== instruction.instructions || description !== instruction.description);
  const currentSpec = !!instruction && instruction.spec_revision === instruction.revision;
  // Compiler progress can refresh while the researcher keeps an unsaved form open.
  const compiler = remote?.id === instruction?.id && instruction && remote.revision === instruction.revision
    && remote.spec_revision >= instruction.spec_revision ? remote : instruction;
  const compiling = ["queued", "running"].includes(compiler?.compilation_status ?? "");
  const fieldStyle = "w-full rounded-md border border-admin-border bg-white px-3 py-2 text-sm";
  const actionStyle = "rounded-md border border-admin-border px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40";

  /** Keep list/detail caches aligned after a revision-changing operation. */
  const saved = (row: RAGInstructions) => {
    queryClient.setQueryData(["ragInstruction", row.id], row);
    loadInstruction(row);
    onSaved(row);
  };

  const runAction = async (action: string, operation: () => Promise<void>) => {
    setBusy(action);
    setError(null);
    try { await operation(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "The request failed. Please try again."); }
    finally { setBusy(null); }
  };

  /** Validate the same form snapshot for an ordinary save or save-and-generate. */
  const readDraft = (): CreateRAGInstructionsPayload | null => {
    if (!/^[a-z][a-z0-9_]*$/.test(name) || !description.trim() || !instructions.trim()) {
      setError("Enter an identifier starting with a lowercase letter, a description, and instructions."); return null;
    }
    if (!instruction && existingNames.includes(name)) { setError("A shared state with this library identifier already exists. Choose a different identifier; activities can still reuse the same state keys."); return null; }
    const orderNum = Number(instructionOrder);
    if (!Number.isInteger(orderNum) || orderNum < 1) { setError("Instruction order must be a whole number (1 or higher)."); return null; }
    if (new Set(variables.map((variable) => variable.name)).size !== variables.length) {
      setError("Each placeholder name must be unique."); setTab("variables"); return null;
    }
    return { name, description, instructions, instruction_order: orderNum,
      variable_values: Object.fromEntries(variables.map((variable) => [variable.name, variable.value])) };
  };

  /** Persist edits before requesting generation, cancelling reads of the older row. */
  const persistDraft = async (source: CreateRAGInstructionsPayload) => {
    if (!instruction) return createRAGInstruction(source);
    await queryClient.cancelQueries({ queryKey: ["ragInstruction", instruction.id] });
    return updateRAGInstructions(instruction.id, { ...source, expected_revision: instruction.revision,
      ...(!sourceChanged && specDirty && spec ? { draft_spec: spec } : {}) });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const source = readDraft();
    if (source) void runAction("save", async () => saved(await persistDraft(source)));
  };

  /** Save pending edits and queue exactly one compilation for the saved revision. */
  const regenerate = () => {
    const source = readDraft();
    if (!source) return;
    void runAction("compile", async () => {
      let current = compiler;
      if (!current || dirty) {
        current = await persistDraft(source);
        saved(current);
      }
      // Creating a state or changing its source already queues generation on save.
      if (!["queued", "running"].includes(current.compilation_status)) {
        await queryClient.cancelQueries({ queryKey: ["ragInstruction", current.id] });
        saved(await compileRAGInstruction(current.id, current.revision));
      }
    });
  };

  const changeSpec = (next: StateDefinition) => { setSpec(next); setSpecDirty(true); setDirty(true); setPreview(null); };
  const markDirty = () => { setDirty(true); setPreview(null); };

  /** Fill in names found in the source so researchers only need to enter their text. */
  const showTab = (next: Tab) => {
    if (next === "variables" && authoring) {
      const source = [instructions, ...(!sourceChanged && spec ? spec.goals.map((goal) => goal.description) : [])].join("\n");
      const pattern = new RegExp("\\{\\{\\s*(" + authoring.variable_name_pattern + ")\\s*\\}\\}", "g");
      const known = new Set(variables.map((variable) => variable.name));
      const missing = [...new Set(Array.from(source.matchAll(pattern), (match) => match[1]))].filter((name) => !known.has(name));
      if (missing.length) { setVariables([...variables, ...missing.map((name) => ({ name, value: "" }))]); markDirty(); }
    }
    setTab(next);
  };

  return <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="state-editor-title" className="flex min-h-0 max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
      <div className="shrink-0 border-b border-blue-100 bg-blue-50/50 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="state-editor-title" className="flex items-center gap-3 text-lg font-semibold"><FiFileText className="shrink-0 text-blue-800" aria-hidden="true" />{instruction ? `Edit ${instruction.name}` : "Create state instruction"}</h2>
          <button type="button" aria-label="Close editor" disabled={!!busy} onClick={onClose} className={actionStyle}><FiX aria-hidden="true" /></button>
        </div>
        <p className="mt-2 text-sm text-admin-subtext">Write instructions, define placeholder values, and review generated goals before publishing. {instruction?.activity ? "Saved drafts do not change live chats." : "Activities can supply different values when reusing this shared state."}</p>
        {instruction && <div role="status" className="mt-3 flex flex-wrap gap-3 text-xs">
          <span className="rounded-full bg-violet-100 px-3 py-1 text-violet-900">{compilationStatusLabels[compiler!.compilation_status]}</span>
          <span className="rounded-full bg-admin-muted px-3 py-1">{publicationStatus(instruction)}</span>
          {dirty && <span className="font-medium text-amber-800">Unsaved changes</span>}
        </div>}
      </div>
      <nav aria-label="State editor sections" className="flex shrink-0 flex-wrap gap-1 border-b border-admin-border px-5 pt-3">
        {(["instructions", "specification", "variables", "preview"] as Tab[]).map((item) => {
          const Icon = ({ instructions: FiFileText, specification: FiTarget, variables: FiSliders, preview: FiEye })[item];
          return <button key={item} type="button" aria-current={tab === item ? "page" : undefined} onClick={() => showTab(item)} className={`inline-flex items-center gap-2 rounded-t-md border-b-2 px-4 py-2 text-sm ${tab === item ? "border-admin-accent bg-admin-accentSoft font-semibold text-admin-accent2" : "border-transparent text-admin-subtext"}`}><Icon aria-hidden="true" />{({ instructions: "Instructions", specification: "Goals & timing", variables: "Variables", preview: "Preview" })[item]}</button>;
        })}
      </nav>
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Keep the scrolling viewport outside the fieldset so its contents cannot overlap the footer. */}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-5">
          <fieldset disabled={!!busy} className="m-0 min-w-0 border-0 p-0">
            {tab === "instructions" && <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <label className="text-sm font-medium">Instruction name<input className={fieldStyle} value={name} disabled={!!instruction} maxLength={100} placeholder="e.g. week1_greeting" onChange={(event) => { setName(event.target.value); markDirty(); }} /></label>
                {!!instruction?.activity && <label className="text-sm font-medium">Order<input className={fieldStyle} type="number" min={1} step={1} value={instructionOrder} onChange={(event) => { setInstructionOrder(event.target.value); markDirty(); }} /></label>}
              </div>
              {instruction?.activity == null && <p className="text-xs text-admin-subtext">Choose a unique name using lowercase letters, numbers, and underscores. You can reuse these instructions in several activities.</p>}
              <label className="block text-sm font-medium">Short description<input className={fieldStyle} value={description} maxLength={2000} onChange={(event) => { setDescription(event.target.value); markDirty(); }} /></label>
              <label className="block text-sm font-medium">What should the robot do in this state?<textarea className={`${fieldStyle} leading-relaxed`} rows={13} maxLength={30000} value={instructions} placeholder="Explain the goals in plain language. Use {{topic}} for content you want to vary." onChange={(event) => { setInstructions(event.target.value); markDirty(); }} /></label>
              <p className="text-xs text-admin-subtext">Saving new or changed instructions automatically generates goals. This can take a few minutes. Review the result before publishing.</p>
            </div>}
            {tab === "variables" && <StateVariablesEditor variables={variables} maxVariables={authoring?.max_variables} maxValueLength={authoring?.max_variable_value_length} onChange={(next) => { setVariables(next); markDirty(); }} />}
            {tab === "specification" && (!spec ? <div className="space-y-3 rounded-lg bg-admin-surface p-4">
              <p className="text-sm">{compiling ? "The compiler is preparing your specification. You can keep this editor open while it works." : "Save instructions to generate a specification, or start a manual draft."}</p>
              <button type="button" disabled={!instruction || !authoring} className={actionStyle} onClick={() => authoring && changeSpec(structuredClone(authoring.default_spec))}>Start manual specification</button>
            </div> : <>
              {(!currentSpec || sourceChanged) && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">This specification needs review against the current instructions. Save instruction changes first to generate an updated draft.</p>}
              {sourceChanged && <p className="mb-4 text-sm text-amber-900">Save the instruction changes before editing goals. {specDirty ? "Your unsaved specification edits will be replaced by a newly generated draft." : "A new specification will be generated."}</p>}
              <fieldset disabled={sourceChanged} className="disabled:opacity-60"><StateSpecificationEditor spec={spec} onChange={changeSpec} /></fieldset>
            </>)}
            {tab === "preview" && <div className="space-y-4">
              <p className="text-sm text-admin-subtext">Save your changes, then preview the exact instructions and goals with their variable values substituted.</p>
              <button type="button" className={actionStyle} disabled={!instruction || dirty || !currentSpec} onClick={() => instruction && void runAction("preview", async () => setPreview(await previewRAGInstruction(instruction.id, instruction.revision)))}>Generate preview</button>
              {preview && <><pre className="whitespace-pre-wrap rounded-lg bg-admin-surface p-4 text-sm">{preview.instructions}</pre><ul className="space-y-2">{preview.spec.goals.map((goal) => <li key={goal.id} className="rounded border border-admin-border p-3 text-sm"><strong>{goal.actor === "user" ? "Participant" : "Robot"}{goal.required ? " · Required" : " · Optional"}:</strong> {goal.description}</li>)}</ul></>}
            </div>}
          </fieldset>
        </div>
        <div className="shrink-0 space-y-3 border-t border-admin-border p-5">
          {(error || compiler?.compilation_error) && <p role="alert" className="text-sm text-red-700">{error || compiler?.compilation_error}</p>}
          {dirty && remote && remote.revision !== instruction?.revision && <p role="alert" className="text-sm text-amber-900">Another editor saved a newer revision. <button type="button" className="underline" onClick={() => loadInstruction(remote)}>Discard local edits and reload</button></p>}
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" className={actionStyle} disabled={!!busy || compiling} aria-busy={busy === "compile" || compiling} onClick={regenerate}>{busy === "compile" || compiling ? "Generating specification…" : !instruction || dirty ? "Save and generate specification" : spec ? "Generate specification again" : "Generate specification"}</button>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={actionStyle} disabled={!!busy} onClick={onClose}>Close</button>
              <button type="submit" className={actionStyle} disabled={!!busy || (!!instruction && !dirty)}>{busy === "save" ? "Saving…" : "Save draft"}</button>
              <button type="button" className="inline-flex items-center gap-2 rounded-md bg-admin-text px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40" disabled={!instruction || dirty || !currentSpec || !!busy || instruction.published_revision === instruction.revision} onClick={() => instruction && void runAction("publish", async () => saved(await publishRAGInstruction(instruction.id, instruction.revision)))}><FiCheckCircle aria-hidden="true" />{busy === "publish" ? "Publishing…" : "Publish instructions"}</button>
            </div>
          </div>
        </div>
      </form>
    </section>
  </div>;
}
