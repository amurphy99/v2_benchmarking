/* Staff-only page for managing Activities and their RAGInstructions.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/AdminChatActivities`

Accessible at /admin/chat/activities. The instructions are shared by every user,
so caregivers who are not staff never see this page.

Admins can:
 - View all instructions grouped (currently only memory_activity exists)
 - Create new instructions
 - Edit existing instructions
 - Review generated specifications, edit goals/variables, and publish a draft
 - Delete instructions

*/
import { useState, useCallback } from "react";
import { useNavigate }           from "react-router-dom";

import { AdminPage     } from "./components/ui/AdminPage";
import { AdminCard     } from "./components/ui/AdminCard";
import { SectionHeader } from "./components/ui/SectionHeader";

import { RAGInstructions } from "@/api/models";
import { listRAGInstructions, deleteRAGInstruction } from "@/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toastMessage } from "@/utils/functions/toast_helper";
import RAGInstructionModal from "@/components/modals/RAGInstructionModal";

type Mode = "create" | "edit";

export function AdminChatActivities() {
    const navigate     = useNavigate();
    const queryClient  = useQueryClient();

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

    const existingNames = (instructions as RAGInstructions[]).map((r) => r.name);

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
                        title    = "Activity States"
                        subtitle = "Write instructions, review generated goals and variables, and publish states for future chats."
                        actions  = {
                            <button
                                className="px-4 py-2 rounded-lg bg-admin-text text-white text-sm font-medium hover:opacity-90 transition-opacity"
                                onClick={openCreateModal}
                            >
                                + New State
                            </button>
                        }
                    />
                </div>

                {/* Instructions list */}
                <AdminCard>
                    {isLoading ? (
                        <p className="text-sm text-admin-subtext">Loading instructions...</p>
                    ) : (instructions as RAGInstructions[]).length === 0 ? (
                        <p className="text-sm text-admin-subtext">
                            No instructions defined yet. Create instructions to customize how the AI
                            behaves during the memory activity chat. Each instruction represents a
                            conversation state, e.g. "start_conversation" or "initiate_smalltalk".
                        </p>
                    ) : (
                        <ul className="divide-y divide-admin-border">
                            {(instructions as RAGInstructions[])
                                .slice()
                                .sort((a, b) => a.instruction_order - b.instruction_order || a.name.localeCompare(b.name))
                                .map((rag) => (
                                    <li key={rag.id} className="flex items-center justify-between py-3 gap-4">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-semibold text-admin-text">{rag.name}</span>
                                                <span className="text-xs text-admin-subtext bg-admin-surface px-2 py-0.5 rounded-full">
                                                    order: {rag.instruction_order}
                                                </span>
                                                <span className="text-xs text-admin-subtext">{rag.published_revision ? `Published r${rag.published_revision}` : "Draft only"}</span>
                                                {rag.revision !== rag.published_revision && <span className="text-xs text-amber-800">Unpublished changes</span>}
                                            </div>
                                            <p className="text-xs text-admin-subtext mt-0.5 truncate">
                                                {rag.description || "No description"}
                                            </p>
                                            <p className="mt-1 text-xs text-admin-subtext">Specification: {rag.compilation_status.replaceAll("_", " ")}{"goals" in rag.draft_spec ? ` · ${rag.draft_spec.goals.length} goals` : ""}</p>
                                        </div>
                                        <div className="flex gap-2 shrink-0">
                                            <button
                                                className="px-3 py-1 text-xs rounded-md border border-admin-border text-admin-text hover:bg-admin-surface transition-colors"
                                                onClick={() => openEditModal(rag)}
                                            >
                                                Edit
                                            </button>
                                            <button
                                                className="px-3 py-1 text-xs rounded-md border border-red-200 text-red-500 hover:bg-red-50 transition-colors"
                                                onClick={() => handleDelete(rag)}
                                            >
                                                Delete
                                            </button>
                                        </div>
                                    </li>
                                ))}
                        </ul>
                    )}
                </AdminCard>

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
