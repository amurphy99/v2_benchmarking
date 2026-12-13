/* The switch between the two avatar demo pages.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/DemoPageSwitch`

Both pages start with it, in the same place: the avatar demo
(`/avatar-demo`: every avatar's faces, lights, and example plans) and the prop
previews under it (`/avatar-demo/props`: the Robot with one prop at a time).
The page showing is the tab filled in, so the switch also says where you are.

*/
import type { ReactElement } from "react";
import      { NavLink      } from "react-router-dom";

// From this project
import { DEMO_PAGE_SWITCH, DEMO_PAGE_TAB, DEMO_PAGE_TAB_OFF, DEMO_PAGE_TAB_ON } from "../utils/demoStyles";

// The two pages, in tab order
const DEMO_PAGES = [
    {to: "/avatar-demo",       label: "Avatar Demo"  },
    {to: "/avatar-demo/props", label: "Prop Previews"},
];


// --------------------------------------------------------------------------------
// Demo Page Switch
// --------------------------------------------------------------------------------
// A tab per demo page (`end`: the avatar demo's tab is not filled in on the page under it)
export default function DemoPageSwitch(): ReactElement {
    return (
        <nav className={DEMO_PAGE_SWITCH} aria-label="Demo pages">
            {DEMO_PAGES.map(({to, label}: {to: string; label: string}) => (
                <NavLink key={to} to={to} end className={({isActive}: {isActive: boolean}) => `${DEMO_PAGE_TAB} ${isActive ? DEMO_PAGE_TAB_ON : DEMO_PAGE_TAB_OFF}`}>{label}</NavLink>
            ))}
        </nav>
    );
}
