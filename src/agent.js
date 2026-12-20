import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { inspect, redact, unknown } from "./guard.js";
import { loadPolicies } from "./retrieval.js";
import { compose } from "./compose.js";
import { randomUUID } from "node:crypto";

const State = Annotation.Root({
  plan: Annotation(),
  reply: Annotation(),
  hits: Annotation(),
});
export async function createAgent() {
  const docs = await loadPolicies();
  // Tokens are per turn. Consume synchronously before awaiting MCP to prevent double submits.
  const pending = new Map();
  function remember(state) {
    const now = Date.now();
    for (const [key, value] of pending)
      if (value.until <= now) pending.delete(key);
    if (pending.size >= 500) pending.delete(pending.keys().next().value);
    const token = randomUUID();
    pending.set(token, { ...state, until: now + 10 * 60 * 1000 });
    return token;
  }
  const client = new Client({ name: "relay", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("./mcp.js", import.meta.url))],
    env: process.env.DATABASE_URL
      ? { DATABASE_URL: process.env.DATABASE_URL }
      : {},
  });
  await client.connect(transport);
  async function tool(name, args) {
    const response = await client.callTool({ name, arguments: args });
    if (response.isError) throw Error("Tool failed: " + name);
    return JSON.parse(response.content[0].text);
  }
  const noAnswer = { kind: "unknown", answer: unknown };
  const graph = new StateGraph(State)
    .addNode("route", ({ plan }) => ({ reply: plan.reply ?? null }))
    .addNode("retrieve", async ({ plan }) => ({
      hits: await tool("policy_search", { question: plan.question }),
    }))
    .addNode("compose", async ({ hits, plan }) => {
      const [first, second] = hits;
      if (!first || first.score < 0.19) return { reply: noAnswer };
      const doc = first;
      if (!doc || !supported(doc, plan.question)) return { reply: noAnswer };
      if (second && first.score - second.score < 0.025 && first.score < 0.4) {
        return {
          reply: {
            kind: "clarify",
            answer:
              "Could you be more specific? Try asking about " +
              doc.section.toLowerCase() +
              " or " +
              second.section.toLowerCase() +
              ".",
          },
        };
      }
      const answer = await compose(plan.question, doc);
      if (!answer) return { reply: noAnswer };
      return {
        reply: {
          kind: "policy",
          answer,
          source: { id: doc.id, title: doc.title, section: doc.section },
        },
      };
    })
    .addNode("employee", async ({ plan }) => {
      const row = await tool("employee_lookup", {
        employee: "E102",
        field: plan.field,
      });
      if (!row) return { reply: noAnswer };
      const balance = plan.field === "balance";
      return {
        reply: {
          kind: "employee",
          answer: balance
            ? "You have " + row.value + " days of annual leave left."
            : "Your department is " + row.value + ".",
          source: {
            title: "Employee records",
            section: balance ? "Leave balance" : "Department",
          },
        },
      };
    })
    .addNode("ticket", async ({ plan }) => {
      const ticket = await tool("create_ticket", { category: plan.category });
      return {
        reply: {
          kind: "ticket",
          ticket,
          answer:
            "Mock ticket #" +
            ticket.number +
            " created for " +
            ticket.category +
            ". No request was sent to a real service desk.",
        },
      };
    })
    .addNode("finish", ({ reply }) => ({
      reply: { ...reply, answer: redact(reply.answer) },
    }))
    .addEdge(START, "route")
    .addConditionalEdges("route", ({ plan }) => plan.route, {
      policy: "retrieve",
      employee: "employee",
      ticket: "ticket",
      finish: "finish",
    })
    .addEdge("retrieve", "compose")
    .addEdge("compose", "finish")
    .addEdge("employee", "finish")
    .addEdge("ticket", "finish")
    .addEdge("finish", END)
    .compile();
  return {
    docs: docs.map(({ tags, ...d }) => ({ ...d, body: redact(d.body) })),
    close: () => client.close(),
    tool,
    async ask(raw, token) {
      const previous = pending.get(token);
      pending.delete(token);
      const plan = inspect(
        raw,
        previous?.until > Date.now() ? previous : undefined,
      );
      const { reply } = await graph.invoke({ plan });
      const topic =
        plan.category ||
        (reply.source?.title === "Employee handbook" ? "HR" : "IT");
      const next =
        plan.next ||
        (reply.kind === "policy" ? { stage: "suggest", topic } : null);
      return {
        ...reply,
        ...(next ? { context: remember(next), stage: next.stage } : {}),
        question:
          reply.kind === "blocked"
            ? "Blocked request"
            : redact(
                raw.replace(
                  /\be (?:one (?:zero|oh) two|1 0 2|one hundred (?:and )?two)\b/gi,
                  "[employee]",
                ),
              ),
      };
    },
  };
}
// A weak match on a generic word like "work" or "account" is insufficient.
function supported(doc, q) {
  const anchors = {
    "Annual leave": /\b(annual|vacation|holiday|pto|leave)\b/,
    "Carrying leave forward": /carry|carried|roll|unused|expir|transfer/,
    "Requesting time off": /request|apply|book|approval|notice|time off/,
    "Sick leave": /sick|illness|unwell|medical/,
    "Remote work": /remote|home|wfh|hybrid|office/,
    Payslips: /pay\s?slip|paystub|payroll|salary slip/,
    "Password reset": /password|locked|unlock|login/,
    "VPN access": /vpn|virtual private network/,
    "VPN troubleshooting": /vpn/,
    "Multi-factor authentication": /mfa|authenticator|2fa|authentication/,
    "Lost equipment": /lost|missing|stolen|theft/,
    "Suspicious email": /phish|scam|suspicious/,
  };
  return anchors[doc.section]?.test(q) ?? false;
}
