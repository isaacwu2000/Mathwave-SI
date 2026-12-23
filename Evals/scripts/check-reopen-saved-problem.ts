import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { runCommand } from "../../Web/src/modules/commands/index.ts";
import {
  applyCloudOperation,
  createProblemLibrary,
  currentProblem,
  recordStep,
  startProblem,
} from "../../Web/src/modules/problems/index.ts";

const origin = process.argv[2] ?? "http://localhost:38191";
const output = new URL("../../output/reopen-saved-problem/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const construction =
  "A=point(0,0)\nB=point(3,0)\nC=point(0,4)\ndraw triangle(A,B,C)\nrightangle B,A,C\nmeasure segment(A,B)\nmeasure segment(A,C)\nlabel segment(B,C), h";
let book = createProblemLibrary();
currentProblem(book).title = "Saved right triangle";
for (const command of [
  "typescript\nproblem.save(geometry.construct(" + JSON.stringify(construction) + "));",
  "write h^2=3^2+4^2",
  "write h=5",
]) {
  book = recordStep(book, runCommand(currentProblem(book).state, command).state, command);
}
const savedTriangle = book.problemId;
book = startProblem(book, "Other worksheet");
book = recordStep(book, runCommand(currentProblem(book).state, "write x=99").state, "write x=99");
const other = book.problemId;
let saved = { book, clarification: null, revision: 0 };
let selectionAttempts = 0;
let unblock!: () => void;
const delayed = new Promise<void>((resolve) => {
  unblock = resolve;
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  headless: true,
  args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 850 } });
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        identity: { kind: "development", owner: "reopen-triangle-test", verified: true },
        allowanceMs: 600000,
        remainingMs: 600000,
        resetsAt: null,
        authConfigured: true,
      },
    }),
  );
  await page.route("**/api/live-token", (route) => route.fulfill({ json: { configured: false } }));
  await page.route("**/api/problems", async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: saved });
    const { operation } = route.request().postDataJSON();
    if (operation.kind === "select") {
      assert.equal(operation.problemId, savedTriangle);
      selectionAttempts++;
      if (selectionAttempts === 1)
        return route.fulfill({
          status: 400,
          json: { error: "The problem could not be opened. Try again." },
        });
      await delayed;
    }
    const outcome = await applyCloudOperation(saved, operation);
    saved = { ...outcome, clarification: null, revision: saved.revision + 1 };
    return route.fulfill({ json: saved });
  });
  await page.goto(origin);
  const account = page.getByRole("button", { name: "Your problems and account" });
  const open = page.getByRole("button", { name: "Open Saved right triangle" });
  const work = page.locator('.app-shell[data-screen="work"]');
  const settings = page.locator('.app-shell[data-screen="settings"]');
  await page.locator('.app-shell[data-ready="true"]').waitFor();
  await account.click();
  await open.click();
  await page.getByRole("alert").filter({ hasText: "could not be opened" }).waitFor();
  assert.equal(await settings.count(), 1);
  assert.equal(saved.book.problemId, other);
  await open.click();
  await page.getByText("Opening…", { exact: true }).waitFor();
  assert.equal(await settings.count(), 1);
  assert.equal(await open.isEnabled(), false);
  assert.equal(
    await page.getByRole("button", { name: "Back to latest problem" }).isEnabled(),
    false,
  );
  unblock();
  await work.waitFor();
  const voice = page.getByRole("button", { name: "Start listening", exact: true });
  await voice.waitFor();
  assert.equal(await account.isVisible(), true);
  for (const control of [account, voice]) {
    const bounds = await control.boundingBox();
    assert(
      bounds && bounds.y >= 0 && bounds.y + bounds.height <= 850,
      "Control is visible on reopen",
    );
  }
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page
    .locator(".graph-desktop .learnunlock-canvas")
    .getByText("h", { exact: true })
    .waitFor();
  assert.equal(saved.book.problemId, savedTriangle);
  assert.equal(selectionAttempts, 2);
  await page.getByText("Voice input", { exact: true }).waitFor();
  await page.screenshot({ path: output + "reopened-triangle.png" });
  const beforeEdit = saved.revision;
  await page.getByRole("button", { name: "Edit step 3", exact: true }).click();
  const editor = page.locator(".revision-editor");
  await editor.waitFor();
  assert.equal(saved.revision, beforeEdit);
  await editor
    .locator("math-field, input#revision-equation")
    .first()
    .evaluate((element) => {
      if (element instanceof HTMLInputElement) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          element,
          "h=10/2",
        );
      } else {
        (element as HTMLElement & { setValue: (value: string, options: object) => void }).setValue(
          "h=10/2",
          { silenceNotifications: true },
        );
      }
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await editor.getByRole("button", { name: "Save edit", exact: true }).click();
  await editor.waitFor({ state: "hidden" });
  assert.equal(saved.revision, beforeEdit + 1);
  assert.match(currentProblem(saved.book).state.expression, /^h\s*=\s*10\s*\/\s*2$/);
  assert.equal(
    saved.book.assignments.flatMap((a) => a.problems).find((p) => p.id === other)?.state.expression,
    "x = 99",
  );
  await page.reload();
  await work.waitFor();
  await page.locator('.app-shell[data-ready="true"]').waitFor();
  assert.match(currentProblem(saved.book).state.expression, /^h\s*=\s*10\s*\/\s*2$/);
  await page.getByRole("button", { name: /Focus step 3.*10/ }).waitFor();
  await page
    .locator(".graph-desktop .learnunlock-canvas")
    .getByText("h", { exact: true })
    .waitFor();
  await page.screenshot({ path: output + "reopened-triangle-edited.png" });
  await account.click();
  assert.equal(await settings.count(), 1);
  console.log(
    "PASS: failed select stays in Settings; delayed select has one request; saved 3–4–h worksheet reopens with topbar, real step edit persists across reload, Account returns.",
  );
} finally {
  unblock();
  await browser.close();
}
