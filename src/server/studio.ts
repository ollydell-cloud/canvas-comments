/** AsyncAPI Studio, which can show any AsyncAPI document it's given the address of. */
export const STUDIO = "https://studio.asyncapi.com/";

/**
 * Studio showing this server's AsyncAPI document (`/asyncapi.yaml`). Read-only by default: the
 * rendered reference without the editor; `edit` opens it in Studio's editor, as a copy to change.
 * Studio fetches the document from the visitor's browser, so `origin` must be reachable from it.
 */
export function studioUrl(origin: string, edit = false): string {
  const url = new URL(STUDIO);
  url.searchParams.set("url", `${origin}/asyncapi.yaml`);
  if (!edit) url.searchParams.set("readOnly", "true");
  return url.toString();
}
