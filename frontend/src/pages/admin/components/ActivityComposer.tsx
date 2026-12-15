import { useMemo, useState } from "react";
import { Modal } from "react-bootstrap";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ActivityBinding, ActivityDraft, ActivityPreview, ChatActivity, RAGInstructions } from "@/api/models";
import { createActivity, listActivities, previewActivity, publishActivity, updateActivity } from "@/api/endpoints/activities";
import { getStateAuthoringSchema } from "@/api/endpoints/raginstructions";
import { VariableValuesEditor } from "@/components/modals/StateSpecificationEditor";

const fieldStyle = "w-full min-w-0 rounded-md border border-admin-border bg-white px-3 py-2 text-sm";
const buttonStyle = "rounded-md border border-admin-border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40";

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

  const variables = useMemo(() => {
    const shared = new Map<string, string>();
    for (const binding of draft?.bindings ?? []) {
      const publication = instructions.find((item) => item.id === binding.instruction_id)?.published_definition;
      for (const [name, value] of Object.entries(publication?.variable_values ?? {})) {
        if (!shared.has(name)) shared.set(name, value);
      }
    }
    return Object.fromEntries(shared);
  }, [draft?.bindings, instructions]);

  /** Import the old ordered rows only when the researcher explicitly chooses them. */
  const existingBindings = (row: ChatActivity): ActivityBinding[] => row.bindings.length ? structuredClone(row.bindings) : instructions
    .filter((item) => item.activity === row.id && item.published_revision > 0)
    .sort((a, b) => (a.published_definition.instruction_order ?? a.instruction_order) - (b.published_definition.instruction_order ?? b.instruction_order))
    .map((item) => ({ instruction_id: item.id, key: item.name, enabled: true, variable_values: {} }));

  const openActivity = (row?: ChatActivity, duplicate = false) => {
    if (dirty && !window.confirm("Discard the unsaved activity changes?")) return;
    setActivity(duplicate ? null : row ?? null);
    setDraft(row ? { name: duplicate ? `${row.name.slice(0, 94)}_copy` : row.name,
      title: duplicate ? `${row.title || row.name} copy` : row.title, description: row.description,
      variable_values: structuredClone(row.variable_values), bindings: duplicate ? existingBindings(row) : structuredClone(row.bindings) }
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

  /** Distinguish templates with the same name but different owning activities. */
  const stateLabel = (source: RAGInstructions) => `${source.name} · ${source.activity === null
    ? "Shared library"
    : activities.find((row) => row.id === source.activity)?.name ?? `Activity ${source.activity}`}`;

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
    setActivity(row);
    setDraft({ name: row.name, title: row.title, description: row.description, variable_values: row.variable_values, bindings: row.bindings });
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
    if (!draft) return;
    if (!/^[a-z][a-z0-9_]*$/.test(draft.name)) { setError("Use an identifier starting with a lowercase letter, with letters, numbers, or underscores."); return; }
    void runAction("save", async () => saved(activity ? await updateActivity(activity.id, activity.revision, draft) : await createActivity(draft)));
  };

  const unusedValues = Object.keys(draft?.variable_values ?? {}).filter((key) => !Object.prototype.hasOwnProperty.call(variables, key));
  const sourceUpdates = activity?.published_definition.states?.some((state) => instructions.find((item) => item.id === state.instruction_id)?.published_revision !== state.revision);

  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Activities</h2>
        <p className="text-sm text-admin-subtext">Choose an activity to edit, or create one using states from the library.</p>
      </div>
      <button type="button" className="rounded-lg bg-admin-text px-4 py-2 text-sm font-medium text-white hover:opacity-90" onClick={() => openActivity()}>+ Create activity</button>
    </div>
    <div aria-label="Activities" className="space-y-4">
      {isPending && <p className="text-sm text-admin-subtext">Loading activities…</p>}
      {listError && <p role="alert" className="text-sm text-red-700">{listError.message}</p>}
      {!isPending && !listError && !activities.length && <div className="rounded-xl border border-dashed border-admin-border bg-admin-panel p-[2rem] text-center text-sm text-admin-subtext">No activities yet. Create an activity, then add states from the shared library.</div>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {activities.map((row) => <button key={row.id} type="button" aria-label={`Edit ${row.title || row.name}`} onClick={() => openActivity(row)} className="group flex aspect-square min-w-0 w-full flex-col items-start rounded-xl border border-admin-border border-l-4 bg-admin-panel p-[1.25rem] text-left shadow-sm transition-colors hover:border-admin-accent/40 hover:bg-admin-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent">
          <span className="rounded-full border border-admin-border bg-admin-muted px-3 py-1 text-xs text-admin-subtext">{row.published_revision ? `Published r${row.published_revision}` : "Draft only"}</span>
          <span className="mt-4 line-clamp-2 w-full break-words text-lg font-semibold text-admin-text">{row.title || row.name}</span>
          <span className="mt-1 line-clamp-2 w-full break-words text-xs text-admin-subtext">{row.name}</span>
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
        <div className="shrink-0 border-b border-admin-border p-[1.5rem]">
          <div className="flex items-start justify-between gap-3">
            <h2 id="activity-editor-title" className="min-w-0 break-words text-lg font-semibold">{activity ? `Edit ${activity.title || activity.name}` : "Create activity"}</h2>
            <button type="button" aria-label="Close activity editor" disabled={!!busy} className={buttonStyle} onClick={closeActivity}>✕</button>
          </div>
          <p className="mt-2 text-sm text-admin-subtext">Choose published states, arrange their order, and set the values for this activity.</p>
          <p role="status" className="mt-3 text-xs text-admin-subtext">{activity ? `Draft r${activity.revision} · ${activity.published_revision ? `Published r${activity.published_revision}` : "Not published"}` : "New activity"}{dirty ? " · Unsaved changes" : ""}</p>
        </div>
        <form onSubmit={saveDraft} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Scroll the form body independently so long state lists cannot cover its actions. */}
          <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-[1.5rem]">
            {activity && <button type="button" disabled={!!busy} className={buttonStyle} onClick={() => openActivity(activity, true)}>Duplicate saved activity</button>}
            {sourceUpdates && <p className="rounded-md bg-amber-50 p-[0.75rem] text-sm text-amber-900">New shared-state versions are available. Preview and publish again to adopt them; the current activity publication keeps its previous content.</p>}

            <fieldset disabled={!!busy} className="m-0 min-w-0 space-y-5 border-0 p-0">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block w-full text-sm font-medium">Activity identifier<input className={fieldStyle} maxLength={100} value={draft.name} disabled={!!activity} placeholder="week1_day1" onChange={(event) => change({ name: event.target.value })} /></label>
                <label className="block w-full text-sm font-medium">Display title<input className={fieldStyle} maxLength={200} value={draft.title} placeholder="Day 1 — Nice to meet you" onChange={(event) => change({ title: event.target.value })} /></label>
              </div>
              <label className="block w-full text-sm font-medium">Description<textarea rows={2} maxLength={4000} className={fieldStyle} value={draft.description} onChange={(event) => change({ description: event.target.value })} /></label>

              <section className="space-y-3 rounded-lg bg-admin-surface p-[1rem]">
                <h3 className="text-base font-semibold">Activity values</h3>
                <p className="text-xs text-admin-subtext">Edit the text for each placeholder. Changes here apply to this activity; a value for one state takes precedence. Empty text replaces the placeholder with nothing.</p>
                {Object.keys(variables).length ? <VariableValuesEditor variables={variables} values={draft.variable_values} onChange={(variable_values) => change({ variable_values })} /> : <p className="text-sm text-admin-subtext">Add published states to see their variables.</p>}
                {unusedValues.map((key) => <p key={key} className="text-sm text-amber-900">Unused value: {key}. <button type="button" className="underline" onClick={() => { const values = { ...draft.variable_values }; delete values[key]; change({ variable_values: values }); }}>Remove value</button></p>)}
              </section>

              <section className="space-y-3">
                <h3 className="text-base font-semibold">Conversation states</h3>
                <p className="text-xs text-admin-subtext">Arrange the states in conversation order. Turn off a state to omit it for this activity, such as the first meeting's callback. State keys only need to be unique within this activity; other activities can use the same keys with different instructions.</p>
                {activity && !draft.bindings.length && existingBindings(activity).length > 0 && <button type="button" className={buttonStyle} onClick={() => change({ bindings: existingBindings(activity) })}>Use this activity's existing published states</button>}
                {draft.bindings.map((binding, index) => {
                  const source = instructions.find((item) => item.id === binding.instruction_id);
                  const publication = source?.published_definition;
                  return <div key={index} className="min-w-0 space-y-3 rounded-lg border border-admin-border p-[1rem]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={binding.enabled} onChange={(event) => changeBinding(index, { enabled: event.target.checked })} />{index + 1}. Include state</label>
                      <div className="flex flex-wrap gap-2"><button type="button" className={buttonStyle} aria-label={`Move state ${index + 1} up`} disabled={index === 0} onClick={() => moveBinding(index, -1)}>↑</button><button type="button" className={buttonStyle} aria-label={`Move state ${index + 1} down`} disabled={index === draft.bindings.length - 1} onClick={() => moveBinding(index, 1)}>↓</button><button type="button" className={buttonStyle} onClick={() => change({ bindings: draft.bindings.filter((_, i) => i !== index) })}>Remove</button></div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block w-full text-sm">State instructions<select className={fieldStyle} value={binding.instruction_id} onChange={(event) => changeBinding(index, { instruction_id: Number(event.target.value), variable_values: {} })}>
                        {!source && <option value={binding.instruction_id}>Unavailable state</option>}
                        {instructions.map((item) => <option key={item.id} value={item.id} disabled={!item.published_revision}>{stateLabel(item)}{item.published_revision ? ` · r${item.published_revision}` : " · publish first"}</option>)}
                      </select></label>
                      <label className="block w-full text-sm">State key in this activity<input className={fieldStyle} maxLength={100} value={binding.key} onChange={(event) => changeBinding(index, { key: event.target.value })} /></label>
                    </div>
                    {source && <button type="button" className="text-xs underline" onClick={() => onEditState(source)}>Inspect or edit state instructions</button>}
                    {Object.keys(publication?.variable_values ?? {}).length > 0 && <details className="rounded border border-admin-border p-[0.75rem]"><summary className="cursor-pointer text-sm">Values for this state only</summary><div className="mt-3"><VariableValuesEditor variables={publication!.variable_values!} values={binding.variable_values} inheritedValues={draft.variable_values} onChange={(variable_values) => changeBinding(index, { variable_values })} /></div></details>}
                  </div>;
                })}
                <label className="block w-full text-sm font-medium">Add a published state<select className={fieldStyle} value="" onChange={(event) => { const source = instructions.find((item) => item.id === Number(event.target.value)); if (source) addBinding(source); }} disabled={draft.bindings.length >= (authoring?.max_activity_states ?? Infinity)}>
                  <option value="">Choose from the state library…</option>{instructions.filter((item) => item.published_revision > 0).map((item) => <option key={item.id} value={item.id}>{stateLabel(item)} · r{item.published_revision}</option>)}
                </select></label>
              </section>
            </fieldset>

            {preview && <section className="space-y-4 border-t border-admin-border pt-4">
              <h3 className="text-base font-semibold">Resolved activity preview</h3>
              <p className="text-xs text-admin-subtext">These instructions and goals will be published together. Duration values remain defaults; reply limits currently control live pacing.</p>
              {preview.states.map((state, index) => <details key={state.name} open={index === 0} className="rounded-lg border border-admin-border p-[1rem]"><summary className="cursor-pointer text-sm font-semibold">{index + 1}. {state.name} · {state.template_name} r{state.revision}</summary>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded bg-admin-surface p-[1rem] text-sm">{state.instructions}</pre>
                <ul className="mt-3 space-y-2">{state.spec.goals.map((goal) => <li key={goal.id} className="text-sm"><strong>{goal.actor === "user" ? "Participant" : "Robot"} · {goal.required ? "Required" : "Optional"}:</strong> {goal.description}</li>)}</ul>
                <p className="mt-3 text-xs text-admin-subtext">Replies: {state.spec.min_turns}–{state.spec.max_turns}. Duration defaults: {state.spec.min_duration_seconds}/{state.spec.target_duration_seconds}/{state.spec.max_duration_seconds} seconds.</p>
              </details>)}
            </section>}
          </div>
          <div className="shrink-0 space-y-3 border-t border-admin-border p-[1.5rem]">
            {error && <p role="alert" className="break-words text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={!!busy} className={buttonStyle} onClick={closeActivity}>Close</button>
              <button type="submit" disabled={!!busy || (!!activity && !dirty)} className={buttonStyle}>{busy === "save" ? "Saving…" : "Save draft"}</button>
              <button type="button" disabled={!!busy || dirty || !activity} className={buttonStyle} onClick={() => activity && void runAction("preview", async () => setPreview(await previewActivity(activity.id, activity.revision)))}>{busy === "preview" ? "Resolving…" : "Preview activity"}</button>
              <button type="button" disabled={!!busy || dirty || !activity || !preview} className="rounded-md bg-admin-text px-4 py-2 text-sm font-medium text-white disabled:opacity-40" onClick={() => activity && preview && void runAction("publish", async () => saved(await publishActivity(activity.id, activity.revision, preview.source_revisions)))}>{busy === "publish" ? "Publishing…" : "Publish reviewed activity"}</button>
            </div>
          </div>
        </form>
      </>}
    </Modal>
  </div>;
}
