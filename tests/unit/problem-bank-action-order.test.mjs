import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const bank = read("js/pages/problems.js");
const ui = read("js/components/ui.js");
const css = read("assets/css/problem-card.css");
const actions = bank.slice(bank.indexOf("    const actions = trash"), bank.indexOf("    const chips = ["));
test("Bank AI and answer use distinct accessible icon buttons", () => {
  assert(actions.includes('btn("ai", "sparkles", "Ask AI about this problem", "data-ask-ai")'));
  assert(actions.includes('btn("solve", "book", "Show answer"'));
  assert(ui.includes('sparkles: "'));
  assert(bank.includes('${tip(label)}'));
  assert(!bank.includes("action-btn-caption"));
  assert(!bank.includes(">Solution<"));
});
test("The compact toolbar keeps exports, sharing and details in the menu", () => {
  assert(actions.indexOf("data-ask-ai") < actions.indexOf("data-solve"));
  assert(bank.includes('${actions}<span data-bank-menu>'));
  for(const label of ["Copy LaTeX","Download .tex","Copy link","Share with teachers","Details"])
    assert(bank.includes(label) && !actions.includes(label));
  assert(!bank.includes('class="meta-id"'));
});
test("Trash retains Restore and mobile controls keep touch targets", () => {
  assert(actions.includes('btn("restore", "restore", "Restore"'));
  assert(css.includes("min-height: 44px;"));
  assert(css.includes(".tab-actions .q-action-trigger { width: 44px; height: 44px; }"));
});
