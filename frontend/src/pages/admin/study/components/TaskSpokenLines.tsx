/* A speech task preview's table of lines the avatar says, each with what it is.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskSpokenLines`

A Map Task map and a planning scenario open the same way: the avatar says what
the task is, explains how it works to anyone new to it, and then says the
task's own first line. This lists those lines, in the language being previewed,
with any other line the preview adds (a scenario's last).

Bootstrap's rules for headings and definition lists outrank Tailwind's classes,
so their sizes, weights, and margins carry the `!` modifier.

*/
import type { ReactElement } from "react";

// One line the avatar says, and what the line is
export type SpokenLine = {label: string; text: string};


// --------------------------------------------------------------------------------
// Task Spoken Lines
// --------------------------------------------------------------------------------
// A heading, a note on when the lines are said, and a row per line
export function TaskSpokenLines({lines}: {
    lines : SpokenLine[];   // The lines, in the order the avatar says them
}): ReactElement {
    return (
        <section className="flex flex-col gap-2">
            <div>
                <h3 className="m-0! text-sm! font-semibold! text-admin-text">What the avatar says</h3>
                <p className="m-0! text-xs text-admin-subtext">It opens with what the task is, and explains how it works to anyone who hasn't done one before.</p>
            </div>
            <dl className="m-0! flex flex-col divide-y divide-admin-border rounded-xl border border-admin-border">
                {lines.map(({label, text}: SpokenLine) => (
                    <div className="grid gap-1 px-4 py-2.5 md:grid-cols-[11rem_minmax(0,1fr)]" key={label}>
                        <dt className="text-xs! font-semibold! uppercase tracking-wide text-admin-subtext md:pt-0.5">{label}</dt>
                        <dd className="m-0! text-sm text-admin-text">{text}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}
