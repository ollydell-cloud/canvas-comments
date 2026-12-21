import { memo } from "react";
import { mentionParts } from "../shared/mentions.js";

/**
 * A comment's words, with mentions of the assistants (`@Claude`, `@ChatGPT`, `@Gemini`, `@OpenRouter`) in the accent
 * colour: the same ones the server answers to (shared/mentions.ts).
 */
export const CommentText = memo(function CommentText({ body }: { body: string }) {
  return mentionParts(body).map((part, i) =>
    part.mention ? (
      <span key={i} className="font-medium text-accent">
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
});
