// These are
export const ACCENT_COLOR = "violet-600";

export const CAREGIVER_HEX  = "#8b5cf6"; // #8b5cf6
export const PATIENT_HEX    = "#0ac945"; // #0ac945

export const CAREGIVER_OKLCH = "#7f22fe";
export const PATIENT_OKLCH   = "#00a63e";

// Map Task maps: the route in red pen, and the avatar's path in blue (`components/map_task/MapTaskMap`, and legends for it)
export const MAP_TASK_ROUTE_HEX = "#c2410c";
export const MAP_TASK_PATH_HEX  = "#2563eb";

// Map Task combined maps: the ring on a landmark only one map has, green for the participant's and purple for the avatar's
export const MAP_TASK_GIVER_HEX    = "#15803d";
export const MAP_TASK_FOLLOWER_HEX = "#7c3aed";

// Behind a chat's avatar: a dark wall, and a pool of light on the floor under it for its shadow to show on
// (`pages/chat/components/ChatStage`, and the avatar's box on the prop preview page)
export const CHAT_STAGE_BACKDROP_CSS = [
    "radial-gradient(ellipse 34% 9% at 50% 93%, rgb(255 255 255 / 0.3), transparent 72%)",
    "linear-gradient(#11141c 0%, #171b26 66%, #2b3144 100%)",
].join(", ");



// Helper to style navigation links
export const navLinkClsCaregiver = ({ isActive }: { isActive: boolean }) =>
    isActive
        ? "underline decoration-2 text-violet-600"
        : "no-underline text-gray-500 hover:text-violet-500 visited:text-gray-500";

export const navLinkClsPatient = ({ isActive }: { isActive: boolean }) =>
    isActive
        ? "underline decoration-2 text-green-600"
        : "no-underline text-gray-500 hover:text-green-500 visited:text-gray-500";

export const footerLinkPatientCls = ({ isActive }: { isActive: boolean }) =>
    isActive
        ? "flex flex-col items-center no-underline underline decoration-2 text-green-600 hover:text-green-700"
        : "flex flex-col items-center no-underline text-gray-500 hover:text-green-600 visited:text-gray-500";

export const footerLinkCaregiverCls = ({ isActive }: { isActive: boolean }) =>
    isActive
        ? "flex flex-col items-center no-underline underline decoration-2 text-violet-600 hover:text-violet-700"
        : "flex flex-col items-center no-underline text-gray-500 hover:text-violet-600 visited:text-gray-500";

export const footerLinkChat = ({isActive} : { isActive: boolean }) =>
    isActive
        ? "flex flex-col items-center p-2 text-white no-underline rounded-full bg-green-600 hover:bg-green-700 aspect-square translate-y-[-1.5rem]"
        : "flex flex-col items-center p-2 text-white no-underline rounded-full bg-gray-400 hover:bg-green-600 aspect-square translate-y-[-1.5rem]"