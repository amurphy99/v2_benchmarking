/* Staff-only page for managing Activities and their RAGInstructions.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/AdminChatActivities`

Accessible at /admin/chat/activities. The instructions are shared by every user,
so caregivers who are not staff never see this page.

Admins can:
 - Compose activities from shared published states and independent variable values
 - View the shared instruction library and existing activity-owned instructions
 - Create new instructions
 - Edit existing instructions
 - Review generated specifications, edit goals/variables, and publish a draft
 - Delete instructions

*/
import { useState, useCallback } from "react";
import { useNavigate }           from "react-router-dom";
import { FiEdit3, FiFileText, FiMessageCircle, FiPlus, FiTrash2 } from "react-icons/fi";

import { AdminPage     } from "./components/ui/AdminPage";
import { AdminCard     } from "./components/ui/AdminCard";
import { SectionHeader } from "./components/ui/SectionHeader";

import { RAGInstructions } from "@/api/models";
import { listRAGInstructions, deleteRAGInstruction } from "@/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toastMessage } from "@/utils/functions/toast_helper";
import RAGInstructionModal from "@/components/modals/RAGInstructionModal";
import { ActivityComposer } from "./components/ActivityComposer";
import { compilationStatusLabels, publicationStatus } from "@/utils/styling/activityLabels";

type Mode = "create" | "edit";

export function AdminChatActivities() {
    const navigate     = useNavigate();
    const queryClient  = useQueryClient();
    const [tab, setTab] = useState<"activities" | "states">("activities");

    // Fetch all global instructions
    const { data: instructions = [], isLoading } = useQuery({
        queryKey: ["ragInstructions"],
        queryFn : listRAGInstructions,
        refetchInterval: (query) => query.state.data?.some((row) => ["queued", "running"].includes(row.compilation_status)) ? 2000 : false,
    });

    const refetch = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: ["ragInstructions"] });
    }, [queryClient]);

    // Modal state
    const [modalOpen,          setModalOpen         ] = useState(false);
    const [modalMode,          setModalMode         ] = useState<Mode>("create");
    const [activeInstruction,  setActiveInstruction ] = useState<RAGInstructions | null>(null);

    const existingNames = (instructions as RAGInstructions[]).filter((r) => r.activity === null).map((r) => r.name);

    const openCreateModal = () => {
        setModalMode("create");
        setActiveInstruction(null);
        setModalOpen(true);
    };

    const openEditModal = (rag: RAGInstructions) => {
        setModalMode("edit");
        setActiveInstruction(rag);
        setModalOpen(true);
    };

    const handleDelete = async (rag: RAGInstructions) => {
        const confirmed = window.confirm(`Delete instruction "${rag.name}"? This cannot be undone.`);
        if (!confirmed) return;
        try {
            await deleteRAGInstruction(rag.id);
            toastMessage("Instruction deleted", true);
            refetch();
        } catch {
            toastMessage("Failed to delete instruction", false);
        }
    };

    const handleModalSaved = (instruction: RAGInstructions) => {
        setActiveInstruction(instruction);
        setModalMode("edit");
        refetch();
        void queryClient.invalidateQueries({ queryKey: ["activities"] });
        void queryClient.invalidateQueries({ queryKey: ["activity"] });
    };

    return (
        <AdminPage>
            <div className="flex flex-col gap-6 pt-6">

                {/* Header Container */}
                <div className="bg-white rounded-lg shadow-sm p-4 mb-4">
                    <button
                        className="text-sm text-admin-subtext hover:text-admin-text transition-colors mb-4 w-fit"
                        onClick={() => navigate("/admin")}
                    >
                        ← Back to Monitor
                    </button>
                    
                    {/* Page header */}
                    <SectionHeader
                        title    = "Chat Activities"
                        subtitle = "Compose conversations from shared states, with separate topics and values for each activity."
                        actions  = {
                            tab === "states" ?
                            <button
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-admin-text text-white text-sm font-medium hover:opacity-90 transition-opacity"
                                onClick={openCreateModal}
                            >
                                <FiPlus aria-hidden="true" />New State
                            </button>
                            : undefined
                        }
                    />
                </div>

                <nav aria-label="Activity administration" className="flex gap-2">
                    <button type="button" className={`inline-flex items-center gap-2 rounded-lg border border-admin-border px-4 py-2 text-sm ${tab === "activities" ? "bg-admin-text text-white" : "bg-white"}`} aria-pressed={tab === "activities"} onClick={() => setTab("activities")}><FiMessageCircle aria-hidden="true" />Activities</button>
                    <button type="button" className={`inline-flex items-center gap-2 rounded-lg border border-admin-border px-4 py-2 text-sm ${tab === "states" ? "bg-admin-text text-white" : "bg-white"}`} aria-pressed={tab === "states"} onClick={() => setTab("states")}><FiFileText aria-hidden="true" />State library</button>
                </nav>

                {/* Keep the composer mounted when switching tabs so unsaved activity edits survive. */}
                <div hidden={tab !== "activities"}><ActivityComposer instructions={instructions} onEditState={openEditModal} stateEditorOpen={modalOpen} /></div>

                {/* Instructions list */}
                <div hidden={tab !== "states"}>
                <AdminCard>
                    {isLoading ? (
                        <p className="text-sm text-admin-subtext">Loading instructions...</p>
                    ) : (instructions as RAGInstructions[]).length === 0 ? (
                        <p className="text-sm text-admin-subtext">
                            No instructions defined yet. Create shared instructions for a
                            conversation state, then generate, review, and publish its goals.
                        </p>
                    ) : (
                        <ul className="divide-y divide-admin-border">
                            {(instructions as RAGInstructions[])
                                .slice()
                                .sort((a, b) => a.instruction_order - b.instruction_order || a.name.localeCompare(b.name))
                                .map((rag) => (
                                    <li key={rag.id} className="flex items-center justify-between py-3 gap-4">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-semibold text-admin-text">{rag.name}</span>
                                                <span className={`rounded-full px-2 py-0.5 text-xs ${rag.published_revision ? "bg-teal-50 text-teal-900" : "bg-amber-50 text-amber-900"}`}>{publicationStatus(rag)}</span>
                                            </div>
                                            <p className="text-xs text-admin-subtext mt-0.5 truncate">
                                                {rag.description || "No description"}
                                            </p>
                                            <p className="mt-1 text-xs text-violet-900">{compilationStatusLabels[rag.compilation_status]}{"goals" in rag.draft_spec ? ` · ${rag.draft_spec.goals.length} goals` : ""}</p>
                                        </div>
                                        <div className="flex gap-2 shrink-0">
                                            <button
                                                className="inline-flex items-center gap-2 px-3 py-1 text-xs rounded-md border border-admin-border text-admin-text hover:bg-admin-surface transition-colors"
                                                onClick={() => openEditModal(rag)}
                                            >
                                                <FiEdit3 aria-hidden="true" />Edit
                                            </button>
                                            <button
                                                className="inline-flex items-center gap-2 px-3 py-1 text-xs rounded-md border border-red-200 text-red-500 hover:bg-red-50 transition-colors"
                                                onClick={() => handleDelete(rag)}
                                            >
                                                <FiTrash2 aria-hidden="true" />Delete
                                            </button>
                                        </div>
                                    </li>
                                ))}
                        </ul>
                    )}
                </AdminCard>
                </div>

            </div>

            {/* Reuse the existing modal */}
            <RAGInstructionModal
                isOpen        = {modalOpen}
                mode          = {modalMode}
                existingNames = {existingNames}
                initialValues = {modalMode === "edit" && activeInstruction ? activeInstruction : undefined}
                onClose  = {() => { setModalOpen(false); setActiveInstruction(null); }}
                onSaved = {handleModalSaved}
            />
        </AdminPage>
    );
}
