import { memo, use } from "react";
import { NamesContext } from "./mentionsContext.js";
import { mentionParts } from "../shared/mentions.js";

/**
 * A comment's words, with mentions of the assistants (`@Claude`, `@ChatGPT`, `@Gemini`, `@OpenRouter`) and of people who are
 * or were here in the accent colour: the same ones the server answers to, and that are news to someone (shared/mentions.ts).
 */
export const CommentText = memo(function CommentText({ body }: { body: string }) {
  const names = use(NamesContext);
  return mentionParts(body, names).map((part, i) =>
    part.mention ? (
      <span key={i} className="font-medium text-accent">
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
});
