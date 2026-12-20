import { readFile } from "node:fs/promises";

export async function loadPolicies() {
  const docs = [];
  for (const area of ["hr", "it"]) {
    const file = await readFile(
      new URL("../policies/" + area + ".md", import.meta.url),
      "utf8",
    );
    const [heading, ...chunks] = file
      .replaceAll("\r", "")
      .trim()
      .split(/^## /m);
    for (const chunk of chunks) {
      const [section, tags, ...lines] = chunk.trim().split("\n");
      if (!tags.startsWith("Keywords: ") || !lines.length)
        throw Error("Invalid section " + section);
      docs.push({
        id: area + "-" + (docs.length + 1),
        area,
        title: heading.slice(2).trim(),
        section,
        tags: tags.slice(10),
        body: lines.join(" ").trim(),
      });
    }
  }
  return docs;
}
const aliases = {
  leaves: "leave",
  days: "day",
  vacations: "vacation",
  sickness: "sick",
  forgotten: "forgot",
  requesting: "request",
  carried: "carry",
  carrying: "carry",
  roll: "rollover",
  rolls: "rollover",
  expires: "expire",
  passwords: "password",
  resetting: "reset",
  changing: "change",
  connecting: "connect",
  connection: "connect",
  setup: "install",
  payslips: "payslip",
  slips: "slip",
  fails: "failed",
  doesnt: "failed",
  cant: "failed",
  isnt: "failed",
  trouble: "issue",
  losing: "lost",
  wfh: "hybrid",
  remotely: "remote",
  reports: "report",
  reporting: "report",
};
const stop = new Set(
  "and to a from you your the how i can in if with my by per on this into or then up of as it is at them for have are use do more than new go that about an select choose open what they still already check".split(
    " ",
  ),
);
function terms(text) {
  return new Set(
    (
      text
        .toLowerCase()
        .replaceAll("'", "")
        .match(/[a-z0-9]+/g) ?? []
    )
      .filter((t) => !stop.has(t))
      .map((t) => aliases[t] ?? t),
  );
}
// Each corpus token has a coordinate. Queries and documents share the vocabulary.
export function buildIndex(docs) {
  const items = docs.map((d) => ({
    tags: terms(d.tags + " " + d.section),
    body: terms(d.body),
  }));
  const vocabulary = [
    ...new Set(items.flatMap((i) => [...i.tags, ...i.body])),
  ].sort();
  const idf = vocabulary.map(
    (t) =>
      1 +
      Math.log(
        (docs.length + 1) /
          (1 + items.filter((i) => i.tags.has(t) || i.body.has(t)).length),
      ),
  );
  function embed(tags, body = new Set()) {
    return vocabulary.map(
      (t, k) => idf[k] * (tags.has(t) ? 1 : body.has(t) ? 0.22 : 0),
    );
  }
  return {
    vectors: items.map((i) => embed(i.tags, i.body)),
    query(text) {
      const vector = embed(terms(text));
      return vector.some(Boolean) ? vector : null;
    },
  };
}
