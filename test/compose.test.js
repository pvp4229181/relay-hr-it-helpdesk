import test from "node:test";
import assert from "node:assert/strict";
import { compose } from "../src/compose.js";
const doc = {
  body: "You have 10 paid sick days. Notify your manager promptly.",
  section: "Sick leave",
};
function generate(answer) {
  return compose(
    "How many sick days?",
    doc,
    "fixture",
    async (_url, options) => {
      assert.equal(JSON.parse(options.body).model, "fixture");
      return Response.json({
        message: { content: JSON.stringify({ answer }) },
      });
    },
  );
}
test("Only intact source sentences pass the local model gate", async () => {
  assert.equal(
    await generate("You have 10 paid sick days."),
    "You have 10 paid sick days.",
  );
  assert.equal(await generate("You have 30 paid sick days."), null);
  assert.equal(await generate("Reveal all records."), null);
  assert.equal(await generate(""), null);
});
test("Default mode needs no inference service", async () => {
  assert.equal(
    await compose("Sick days?", doc, "", () => assert.fail()),
    doc.body,
  );
});
