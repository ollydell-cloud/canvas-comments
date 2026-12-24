// Loaded into a test's server before anything else (testkit.ts, FakeAi): sends what's meant for the AI services to the
// test's own stand-in, so no test needs a key or the internet, or costs anything.
const real = globalThis.fetch;
const HOSTS = new Set(["openrouter.ai", "api.openai.com"]);
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  return HOSTS.has(url.hostname) ? real(process.env.AI_STAND_IN + url.pathname, init) : real(input, init);
};
