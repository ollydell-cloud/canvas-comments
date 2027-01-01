import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import type { Thread } from "../src/shared/protocol.js";
import { type Person, sessionOf } from "../src/server/testkit.js";
import { App, gone, isLive, pinWith, shows } from "./browserkit.js";

const app = App.forTests();

const start = async (person: Person, body: string, x = 0): Promise<Thread> => {
  const answer = await person.ask({ type: "thread.create", body, anchor: { x, y: 0, objectId: null, zoom: 1 } });
  if (answer.type !== "thread.upsert") throw new Error(JSON.stringify(answer));
  return answer.thread;
};
const reply = (person: Person, { id }: Thread, body: string) => person.ask({ type: "comment.add", threadId: id, parentId: null, body });
/** A thread in the list, by its first words. */
const entry = (page: Page, words: string) => page.locator("[data-thread-entry]").filter({ hasText: words });
/** Other people's new threads wait behind a button, so the list doesn't move by itself. */
const showWaiting = (page: Page) => page.getByRole("button", { name: /\d new comments?$/ }).click();
const dots = (page: Page) => page.locator("[data-new]");

it("an answer, a name after @ and a resolved thread are marked until they're opened, here and after a reload", async () => {
  const {
    canvasId,
    pages: [ada],
  } = await app.together("Ada");
  const bo = await app.server.person("Bo", canvasId);
  // Someone else's talk isn't news.
  await start(bo, "Which sail?");
  await shows(entry(ada, "Which sail"));
  await gone(dots(ada));

  // Her name is, in a new thread and among other words.
  const asked = await start(bo, "What do you think, @ada?", 200);
  await shows(pinWith(ada, "What do you think").locator("[data-new]"));
  await showWaiting(ada);
  await shows(entry(ada, "What do you think").getByText("1 new comment."));
  await entry(ada, "What do you think").click();
  await shows(ada.getByText("@ada", { exact: true }));
  // While it's open, what comes is read.
  await reply(bo, asked, "The red one?");
  await shows(ada.getByText("The red one?"));
  await gone(dots(ada));

  await ada.getByPlaceholder("Add to thread").fill("Yes, red");
  await ada.keyboard.press("Enter");
  await shows(ada.getByText("Yes, red"));
  await ada.getByRole("button", { name: "← All comments" }).click();
  await reply(bo, asked, "Ordered");
  await reply(bo, asked, "And here");
  await shows(entry(ada, "What do you think").getByText("2 new comments."));
  // Resolved, it's where Open doesn't show it.
  await bo.ask({ type: "thread.resolve", threadId: asked.id, resolved: true });
  await shows(ada.getByRole("button", { name: /^Resolved 1.*with new comments/ }));
  await ada.reload();
  await isLive(ada);
  await shows(ada.getByRole("button", { name: /^Resolved 1.*with new comments/ }));

  // Hidden, the button that shows the comments says so.
  await ada.getByRole("button", { name: "Hide comments" }).click();
  await shows(ada.getByRole("button", { name: /^Comments \(1\).*with new ones for you/ }));
  await ada.getByRole("button", { name: "Actions for Test canvas" }).click();
  await ada.getByRole("menuitem", { name: "Mark all as read" }).click();
  await gone(dots(ada));
  await ada.reload();
  await isLive(ada);
  await gone(dots(ada));
  await ada.getByRole("button", { name: "Actions for Test canvas" }).click();
  await shows(ada.getByRole("menuitem", { name: "Share…" }));
  expect(await ada.getByRole("menuitem", { name: "Mark all as read" }).count()).toBe(0);
});

it("someone who signed in has read it on their other devices too, and can be named when they're away", async () => {
  await app.server.tokens({ Ada: "comment" }); // makes her an account
  const canvasId = await app.server.canvas("Olga");
  const [name, value] = sessionOf("Ada").split(/=(.*)/s) as [string, string];
  const device = async () => {
    const page = await app.open("Someone", "/healthz");
    await page.context().addCookies([{ name, value, url: app.server.url }]);
    await page.goto(`${app.server.url}/c/${canvasId}`);
    await isLive(page);
    return page;
  };
  const [laptop, phone] = [await device(), await device()];
  const bo = await app.open("Bo", `/c/${canvasId}`);
  await isLive(bo);
  const eve = await app.server.person("Eve", canvasId);
  await start(eve, "Hello", 300);
  await shows(pinWith(bo, "Hello"));
  await shows(bo.getByText("3 online"));
  eve.leave();
  await shows(bo.getByText("2 online"));
  // Eve has gone, but can still be named.
  await bo.keyboard.press("c");
  await bo.mouse.click(500, 400);
  const box = bo.getByRole("dialog", { name: "New comment" }).locator("textarea");
  await box.pressSequentially("Ask @E");
  await shows(bo.getByRole("option", { name: /Eve.*Not here now/ }));
  await box.fill("See this, @Ada, when you can");
  await bo.keyboard.press("Enter");

  for (const page of [laptop, phone]) {
    await showWaiting(page);
    await shows(entry(page, "See this").getByText("1 new comment."));
  }
  await pinWith(laptop, "See this").click();
  for (const page of [laptop, phone]) await gone(dots(page));
  await phone.reload();
  await isLive(phone);
  await shows(entry(phone, "See this"));
  await gone(dots(phone));
});

it("the dashboard says how much is new on each canvas, as it comes, and so does the tab", async () => {
  const canvasId = await app.server.canvas("Olga");
  const ida = await app.open("Ida", "/dashboard");
  const link = ida.getByRole("link", { name: /^Test canvas/ });
  await shows(link);
  const place = async () => {
    const { x, y } = (await link.boundingBox())!;
    return { x, y };
  };
  const before = await place();
  const bo = await app.server.person("Bo", canvasId);
  const asked = await start(bo, "Is it ready, @Ida?");
  await reply(bo, asked, "We sail on Friday, @Ida");
  await shows(ida.getByRole("link", { name: /^Test canvas ?, 2 new comments$/ }));
  await expect.poll(() => ida.title()).toBe("(2) Dashboard · Canvas Comments");
  expect(await place()).toEqual(before); // nothing moves for it
  await ida.getByRole("button", { name: "Grid" }).click();
  await shows(ida.getByRole("link", { name: /^Test canvas ?, 2 new comments$/ }));
  await shows(ida.locator("[data-new-count]").filter({ hasText: "2" }));

  // Read in another tab of the same browser, it goes here too.
  const canvas = await ida.context().newPage();
  await canvas.goto(`${app.server.url}/c/${canvasId}`);
  await isLive(canvas);
  await expect.poll(() => canvas.title()).toBe("(2) Test canvas · Canvas Comments");
  await canvas.bringToFront();
  await pinWith(canvas, "Is it ready").click();
  await expect.poll(() => canvas.title()).toBe("Test canvas · Canvas Comments");
  await shows(ida.getByRole("link", { name: "Test canvas", exact: true }));
  await gone(ida.locator("[data-new-count]"));
  await expect.poll(() => ida.title()).toBe("Dashboard · Canvas Comments");
  await ida.reload();
  await shows(ida.getByRole("link", { name: "Test canvas", exact: true }));
});
