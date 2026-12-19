import { useEffect, useState } from "react";
import { Modal } from "react-bootstrap";
import { FiCheckCircle, FiCopy, FiEye, FiMessageCircle, FiPlus, FiSave, FiTrash2, FiX } from "react-icons/fi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ActivityBinding, ActivityDraft, ActivityPreview, ChatActivity, RAGInstructions } from "@/api/models";
import { compileActivityState, createActivity, deleteActivity, getActivity, listActivities, previewActivity, publishActivity, updateActivity } from "@/api/endpoints/activities";
import { getStateAuthoringSchema } from "@/api/endpoints/raginstructions";
import { ActivityStateEditor } from "./ActivityStateEditor";
import { publicationStatus } from "@/utils/styling/activityLabels";

const fieldStyle = "w-full min-w-0 rounded-md border border-admin-border bg-white px-3 py-2 text-sm";
const buttonStyle = "inline-flex items-center justify-center gap-2 rounded-md border border-admin-border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40";

/** Carry existing activity-wide values into their state controls without losing content. */
function activityDraft(row: ChatActivity, instructions: RAGInstructions[], duplicate = false): ActivityDraft {
  const bindings = structuredClone(row.bindings).map((binding) => {
    const source = instructions.find((item) => item.id === binding.instruction_id);
    const names = Object.keys(source?.published_definition.variable_values ?? source?.variable_values ?? {});
    return { ...binding, variable_values: { ...Object.fromEntries(Object.entries(row.variable_values).filter(([key]) => names.includes(key))), ...binding.variable_values },
      ...(duplicate ? { id: undefined, copy_from: binding.id, custom_spec: undefined,
        compilation_status: binding.draft_spec && "goals" in binding.draft_spec ? "ready" as const : "not_requested" as const,
        compilation_error: "" } : {}) };
  });
  return { name: duplicate ? `${row.name.slice(0, 94)}_copy` : row.name,
    title: duplicate ? `${row.title || row.name} copy` : row.title, description: row.description,
    variable_values: row.bindings.length ? {} : structuredClone(row.variable_values), bindings };
}

/** Compose ordered references to shared states while keeping each activity's values independent. */
export function ActivityComposer({ instructions, onEditState, stateEditorOpen }: {
  instructions: RAGInstructions[];
  onEditState: (instruction: RAGInstructions) => void;
  stateEditorOpen: boolean;
}) {
  const queryClient = useQueryClient();
  const { data: activities = [], isPending, error: listError } = useQuery({ queryKey: ["activities"], queryFn: listActivities });
  const { data: authoring } = useQuery({ queryKey: ["stateAuthoringSchema"], queryFn: getStateAuthoringSchema });
  const [activity, setActivity] = useState<ChatActivity | null>(null);
  const [draft, setDraft] = useState<ActivityDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<ActivityPreview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: remote } = useQuery({ queryKey: ["activity", activity?.id], queryFn: () => getActivity(activity!.id),
    enabled: !!activity && !stateEditorOpen,
    refetchInterval: (query) => query.state.data?.bindings.some((binding) => ["queued", "running"].includes(binding.compilation_status ?? "")) ? 2000 : false });

  useEffect(() => {
    if (!remote || !activity || busy || remote.id !== activity.id || remote.revision < activity.revision
      || JSON.stringify(remote) === JSON.stringify(activity)) return;
    if (dirty && remote.revision !== activity.revision) return;
    setActivity(remote);
    const refreshed = activityDraft(remote, instructions);
    // A background result may finish while another state is being edited. Merge
    // only server-owned goal/status fields for placements whose inputs still match.
    setDraft((current) => !dirty || !current ? refreshed : { ...current, bindings: current.bindings.map((binding) => {
      const fresh = refreshed.bindings.find((item) => item.id === binding.id);
      const valuesMatch = fresh && Object.keys(fresh.variable_values).length === Object.keys(binding.variable_values).length
        && Object.entries(fresh.variable_values).every(([name, value]) => binding.variable_values[name] === value);
      if (!fresh || fresh.instruction_id !== binding.instruction_id || !valuesMatch) return binding;
      return { ...binding, draft_spec: fresh.draft_spec, revision: fresh.revision, spec_current: fresh.spec_current,
        compilation_status: fresh.compilation_status, compilation_error: fresh.compilation_error };
    }) });
    setPreview(null);
  }, [remote, activity, busy, dirty, instructions]);

  /** Import the old ordered rows only when the researcher explicitly chooses them. */
  const existingBindings = (row: ChatActivity): ActivityBinding[] => row.bindings.length ? structuredClone(row.bindings) : instructions
    .filter((item) => item.activity === row.id && item.published_revision > 0)
    .sort((a, b) => (a.published_definition.instruction_order ?? a.instruction_order) - (b.published_definition.instruction_order ?? b.instruction_order))
    .map((item) => ({ instruction_id: item.id, key: item.name, enabled: true,
      variable_values: Object.fromEntries(Object.entries(row.variable_values).filter(([key]) => Object.prototype.hasOwnProperty.call(item.published_definition.variable_values ?? {}, key))) }));

  const openActivity = (row?: ChatActivity, duplicate = false) => {
    if (dirty && !window.confirm("Discard the unsaved activity changes?")) return;
    setActivity(duplicate ? null : row ?? null);
    setDraft(row ? { ...activityDraft(row, instructions, duplicate),
      ...(!row.bindings.length && duplicate ? { bindings: existingBindings(row) } : {}) }
      : { name: "", title: "", description: "", variable_values: {}, bindings: [] });
    setDirty(duplicate);
    setPreview(null);
    setError(null);
  };

  /** Confirm discarded edits before returning to the activity tiles. */
  const closeActivity = () => {
    if (busy || (dirty && !window.confirm("Discard the unsaved activity changes?"))) return;
    setActivity(null);
    setDraft(null);
    setDirty(false);
    setPreview(null);
    setError(null);
  };

  const change = (values: Partial<ActivityDraft>) => {
    setDraft((current) => current ? { ...current, ...values } : current);
    setDirty(true);
    setPreview(null);
  };

  const changeBinding = (index: number, values: Partial<ActivityBinding>) => draft && change({
    bindings: draft.bindings.map((item, i) => i === index ? { ...item, ...values } : item),
  });

  const moveBinding = (index: number, direction: number) => {
    if (!draft) return;
    const bindings = [...draft.bindings];
    [bindings[index], bindings[index + direction]] = [bindings[index + direction], bindings[index]];
    change({ bindings });
  };

  const addBinding = (source: RAGInstructions) => {
    if (!draft) return;
    let key = source.name;
    for (let suffix = 2; draft.bindings.some((item) => item.key === key); suffix++) key = `${source.name.slice(0, 94)}_${suffix}`;
    change({ bindings: [...draft.bindings, { instruction_id: source.id, key, enabled: true, variable_values: {} }] });
  };

  /** Refresh the list only after adopting the exact row returned by a successful write. */
  const saved = (row: ChatActivity) => {
    queryClient.setQueryData(["activity", row.id], row);
    setActivity(row);
    setDraft(activityDraft(row, instructions));
    setDirty(false);
    setPreview(null);
    void queryClient.invalidateQueries({ queryKey: ["activities"] });
  };

  const runAction = async (name: string, operation: () => Promise<void>) => {
    setBusy(name);
    setError(null);
    try { await operation(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "The request failed. Please try again."); }
    finally { setBusy(null); }
  };

  const saveDraft = (event: React.FormEvent) => {
    event.preventDefault();
    void runAction("save", async () => { const row = await persistDraft(); if (row) saved(row); });
  };

  /** Save pending state values/goal edits before previewing or requesting adaptation. */
  const persistDraft = async () => {
    if (!draft) return null;
    if (!/^[a-z][a-z0-9_]*$/.test(draft.name)) throw new Error("Enter an activity code starting with a lowercase letter, using letters, numbers, or underscores.");
    if (activity && !dirty) return activity;
    if (activity) await queryClient.cancelQueries({ queryKey: ["activity", activity.id] });
    return activity ? updateActivity(activity.id, activity.revision, draft) : createActivity(draft);
  };

  /** Generate from the exact saved placement after preserving all pending activity edits. */
  const generateState = (index: number) => {
    const key = draft?.bindings[index].key;
    void runAction("generate", async () => {
      const row = await persistDraft();
      if (!row) return;
      saved(row);
      const binding = row.bindings.find((item) => item.key === key);
      if (!binding?.id) throw new Error("Save this state in the activity before generating its goals.");
      await queryClient.cancelQueries({ queryKey: ["activity", row.id] });
      saved(await compileActivityState(row.id, binding.id, row.revision));
    });
  };

  /** Confirm permanent removal, then delete the revision currently being edited. */
  const removeActivity = () => {
    if (!activity || !window.confirm(`Delete “${activity.title || activity.name}”? Its activity-specific values and goals will be permanently removed.`)) return;
    void runAction("delete", async () => {
      await deleteActivity(activity.id, activity.revision);
      setActivity(null); setDraft(null); setDirty(false); setPreview(null);
      void queryClient.invalidateQueries({ queryKey: ["activities"] });
      void queryClient.invalidateQueries({ queryKey: ["ragInstructions"] });
    });
  };

  const generating = draft?.bindings.some((binding) => binding.enabled && ["queued", "running"].includes(binding.compilation_status ?? ""));
  const sourceUpdates = activity?.published_definition.states?.some((state) => instructions.find((item) => item.id === state.instruction_id)?.published_revision !== state.revision);

  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><FiMessageCircle className="text-admin-accent" aria-hidden="true" />Activities</h2>
        <p className="text-sm text-admin-subtext">Choose an activity to edit, or create one using states from the library.</p>
      </div>
      <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-admin-text px-4 py-2 text-sm font-medium text-white hover:opacity-90" onClick={() => openActivity()}><FiPlus aria-hidden="true" />Create activity</button>
    </div>
    <div aria-label="Activities" className="space-y-4">
      {isPending && <p className="text-sm text-admin-subtext">Loading activities…</p>}
      {listError && <p role="alert" className="text-sm text-red-700">{listError.message}</p>}
      {!isPending && !listError && !activities.length && <div className="rounded-xl border border-dashed border-admin-border bg-admin-panel p-[2rem] text-center text-sm text-admin-subtext">No activities yet. Create an activity, then add states from the shared library.</div>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {activities.map((row) => <button key={row.id} type="button" aria-label={`Edit ${row.title || row.name}`} onClick={() => openActivity(row)} className="group flex aspect-square min-w-0 w-full flex-col items-start rounded-xl border border-admin-border border-l-4 bg-admin-panel p-[1.25rem] text-left shadow-sm transition-colors hover:border-admin-accent/40 hover:bg-admin-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent">
          <span className={`rounded-full border px-3 py-1 text-xs ${row.published_revision ? "border-teal-200 bg-teal-50 text-teal-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{publicationStatus(row)}</span>
          <span className="mt-4 line-clamp-2 w-full break-words text-lg font-semibold text-admin-text">{row.title || row.name}</span>
          <span className="mt-3 line-clamp-3 w-full break-words text-sm text-admin-subtext">{row.description || "No description yet."}</span>
          <span className="mt-auto flex w-full flex-wrap items-center justify-between gap-2 pt-4 text-xs text-admin-subtext">
            <span>{row.bindings.length || instructions.filter((item) => item.activity === row.id).length} configured states</span>
            <span className="font-medium text-admin-text">Edit activity →</span>
          </span>
        </button>)}
      </div>
    </div>

    {/* Suspend this dialog while inspecting a state; keep the activity draft intact. */}
    <Modal show={!!draft && !stateEditorOpen} onHide={closeActivity} size="xl" centered backdrop="static" animation={false} keyboard={!busy} restoreFocus={!stateEditorOpen} aria-labelledby="activity-editor-title" contentClassName="max-h-[92dvh] overflow-hidden rounded-xl border-0 bg-white text-admin-text shadow-xl">
      {draft && <>
        <div className="shrink-0 border-b border-admin-border bg-admin-muted2 p-[1.5rem]">
          <div className="flex items-start justify-between gap-3">
            <h2 id="activity-editor-title" className="flex min-w-0 items-center gap-3 break-words text-lg font-semibold"><FiMessageCircle className="shrink-0 text-admin-accent" aria-hidden="true" />{activity ? `Edit ${activity.title || activity.name}` : "Create activity"}</h2>
            <button type="button" aria-label="Close activity editor" disabled={!!busy} className={buttonStyle} onClick={closeActivity}><FiX aria-hidden="true" /></button>
          </div>
          <p className="mt-2 text-sm text-admin-subtext">Arrange the conversation, then customize each state's values and goals.</p>
          <p role="status" className="mt-3 flex flex-wrap gap-3 text-xs text-admin-subtext"><span className={`rounded-full px-3 py-1 ${activity?.published_revision ? "bg-teal-100 text-teal-900" : "bg-amber-100 text-amber-900"}`}>{activity ? publicationStatus(activity) : "Draft"}</span>{dirty && <span className="py-1 text-amber-800">Unsaved changes</span>}{generating && <span className="py-1 text-violet-800">Generating goals…</span>}</p>
        </div>
        <form onSubmit={saveDraft} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Scroll the form body independently so long state lists cannot cover its actions. */}
          <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-[1.5rem]">
            {activity && <button type="button" disabled={!!busy} className={buttonStyle} onClick={() => openActivity(activity, true)}><FiCopy aria-hidden="true" />Duplicate saved activity</button>}
            {sourceUpdates && <p className="rounded-md bg-amber-50 p-[0.75rem] text-sm text-amber-900">Some reusable instructions have changed. Review this activity's goals and preview the conversation before publishing again.</p>}

            <fieldset disabled={!!busy} className="m-0 min-w-0 space-y-5 border-0 p-0">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block w-full text-sm font-medium">Activity title<input className={fieldStyle} maxLength={200} value={draft.title} placeholder="Day 1 — Nice to meet you" onChange={(event) => change({ title: event.target.value })} /></label>
                <label className="block w-full text-sm font-medium">Activity code<input className={fieldStyle} maxLength={100} value={draft.name} disabled={!!activity} placeholder="week1_day1" onChange={(event) => change({ name: event.target.value })} /></label>
              </div>
              <label className="block w-full text-sm font-medium">Description<textarea rows={2} maxLength={4000} className={fieldStyle} value={draft.description} onChange={(event) => change({ description: event.target.value })} /></label>

              <section className="space-y-3">
                <h3 className="flex items-center gap-2 text-base font-semibold"><FiMessageCircle className="text-admin-accent" aria-hidden="true" />Conversation states</h3>
                <p className="text-xs text-admin-subtext">Arrange the conversation in order. Uncheck a state to leave it out, such as the first meeting's callback.</p>
                {activity && !draft.bindings.length && existingBindings(activity).length > 0 && <button type="button" className={buttonStyle} onClick={() => change({ bindings: existingBindings(activity), variable_values: {} })}>Use this activity's existing states</button>}
                {draft.bindings.map((binding, index) => <ActivityStateEditor key={binding.key} binding={binding} index={index} total={draft.bindings.length} instructions={instructions} placeholderPattern={authoring?.variable_name_pattern}
                  onChange={(values) => changeBinding(index, values)} onMove={(direction) => moveBinding(index, direction)} onRemove={() => change({ bindings: draft.bindings.filter((_, i) => i !== index) })}
                  onEditState={onEditState} onGenerate={() => generateState(index)} />)}
                <label className="block w-full text-sm font-medium">Add a conversation state<select className={fieldStyle} value="" onChange={(event) => { const source = instructions.find((item) => item.id === Number(event.target.value)); if (source) addBinding(source); }} disabled={draft.bindings.length >= (authoring?.max_activity_states ?? Infinity)}>
                  <option value="">Choose state instructions…</option>{instructions.filter((item) => item.published_revision > 0).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
              </section>
            </fieldset>

            {preview && <section className="space-y-4 border-t border-admin-border pt-4">
              <h3 className="flex items-center gap-2 text-base font-semibold"><FiEye className="text-blue-800" aria-hidden="true" />Preview conversation</h3>
              <p className="text-xs text-admin-subtext">Review the instructions and goals that will be used for this activity.</p>
              {preview.states.map((state, index) => <details key={state.name} open={index === 0} className="rounded-lg border border-admin-border p-[1rem]"><summary className="cursor-pointer text-sm font-semibold">{index + 1}. {state.template_name}{state.customized ? " · Custom goals" : ""}</summary>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded bg-admin-surface p-[1rem] text-sm">{state.instructions}</pre>
                <ul className="mt-3 space-y-2">{state.spec.goals.map((goal) => <li key={goal.id} className="text-sm"><strong>{goal.actor === "user" ? "Participant" : "Robot"} · {goal.required ? "Required" : "Optional"}:</strong> {goal.description}</li>)}</ul>
              </details>)}
            </section>}
          </div>
          <div className="shrink-0 space-y-3 border-t border-admin-border p-[1.5rem]">
            {error && <p role="alert" className="break-words text-sm text-red-700">{error}</p>}
            {dirty && remote && activity && remote.revision > activity.revision && <p role="alert" className="text-sm text-amber-900">This activity was updated in another editor. <button type="button" className="underline" onClick={() => { setDirty(false); saved(remote); }}>Reload the saved activity</button></p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {activity ? <button type="button" className={`${buttonStyle} border-red-200 text-red-700 hover:bg-red-50`} disabled={!!busy} onClick={removeActivity}><FiTrash2 aria-hidden="true" />Delete activity</button> : <span />}
              <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={!!busy} className={buttonStyle} onClick={closeActivity}>Close</button>
              <button type="submit" disabled={!!busy || (!!activity && !dirty)} className={buttonStyle}><FiSave aria-hidden="true" />{busy === "save" ? "Saving…" : "Save draft"}</button>
              <button type="button" disabled={!!busy || dirty || !activity || generating} className={buttonStyle} onClick={() => activity && void runAction("preview", async () => setPreview(await previewActivity(activity.id, activity.revision)))}><FiEye aria-hidden="true" />{busy === "preview" ? "Preparing…" : "Preview activity"}</button>
              <button type="button" disabled={!!busy || dirty || !activity || !preview || generating} className="inline-flex items-center gap-2 rounded-md bg-admin-text px-4 py-2 text-sm font-medium text-white disabled:opacity-40" onClick={() => activity && preview && void runAction("publish", async () => saved(await publishActivity(activity.id, activity.revision, preview.source_revisions)))}><FiCheckCircle aria-hidden="true" />{busy === "publish" ? "Publishing…" : "Publish activity"}</button>
              </div>
            </div>
          </div>
        </form>
      </>}
    </Modal>
  </div>;
}
