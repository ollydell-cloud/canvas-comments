// Loaded into the demo's server before anything else (assistantStage.mjs): sends what's meant for Anthropic to the
// script's own stand-in, so recording needs no key and no internet, and costs nothing.
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  return url.hostname === "api.anthropic.com" ? real(process.env.AI_STAND_IN + url.pathname, init) : real(input, init);
};
