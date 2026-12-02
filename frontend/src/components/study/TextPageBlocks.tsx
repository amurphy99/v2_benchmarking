/* One text page as a participant reads it: a heading and blocks of text.
--------------------------------------------------------------------------------
`@frontend/src/components/study/TextPageBlocks`

A text page is a page of text between a session's other steps: instructions, or
a break. This draws the page alone, in the participant pages' colors and large
type; the page around it adds the Continue button. The researchers' Library
page shows the same component as its preview.

Bootstrap's own rules for headings, paragraphs, and lists outrank Tailwind's
classes, so the sizes and spacing here carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { StudyTextPage, TextPageBlock } from "@/api";


// ================================================================================
// Text Page Blocks
// ================================================================================
// The page's heading, then each of its blocks in order
export default function TextPageBlocks({page}: {
    page : Pick<StudyTextPage, "title" | "blocks">;   // The text page in the participant's language
}): ReactElement {
    return (
        <div className="flex flex-col gap-5!">
            <h1 className="m-0! text-3xl! font-semibold! leading-tight! text-chat-text">{page.title}</h1>
            {page.blocks.map((block: TextPageBlock, index: number) => <Block key={index} block={block} />)}
        </div>
    );
}


// One block: a list of points, a smaller heading, or a paragraph
function Block({block}: {block: TextPageBlock}): ReactElement {
    if (block.type === "list") {
        return (
            <ul className="m-0! flex list-disc flex-col gap-2 pl-7! text-xl leading-relaxed text-chat-text">
                {block.items.map((point: string, index: number) => <li key={index}>{point}</li>)}
            </ul>
        );
    }
    if (block.type === "heading") return <h2 className="m-0! mt-2! text-2xl! font-semibold! leading-snug! text-chat-text">{block.text}</h2>;
    return <p className="m-0! text-xl leading-relaxed text-chat-text">{block.text}</p>;
}
