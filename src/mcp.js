import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { buildIndex, loadPolicies } from "./retrieval.js";

async function connect() {
  if (process.env.DATABASE_URL) {
    const { Client } = await import("pg");
    const client = new Client({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    await client.connect();
    return client;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  return new PGlite({ extensions: { vector } });
}
const db = await connect();
const query = (sql, params) => db.query(sql, params).then((r) => r.rows);
const docs = await loadPolicies();
const index = buildIndex(docs);
await query("CREATE EXTENSION IF NOT EXISTS vector");
await query(
  "CREATE TABLE IF NOT EXISTS relay_demo_staff (employee_id text PRIMARY KEY, allowance int, used int, department text)",
);
await query(
  "INSERT INTO relay_demo_staff VALUES ('E101',20,12,'Design'),('E102',20,6,'Engineering'),('E103',20,3,'Operations') ON CONFLICT DO NOTHING",
);
// A connection-local index isolates concurrent app starts and refreshes on restart.
await query(
  "CREATE TEMP TABLE policy (id text PRIMARY KEY, document jsonb, embedding vector(" +
    index.vectors[0].length +
    "))",
);
for (const [i, { tags, ...d }] of docs.entries())
  await query("INSERT INTO policy VALUES ($1,$2,$3)", [
    d.id,
    JSON.stringify(d),
    JSON.stringify(index.vectors[i]),
  ]);
await query("CREATE TEMP TABLE tickets (id serial PRIMARY KEY, category text)");
const server = new McpServer({ name: "relay-data", version: "1.0.0" });
const result = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
});
server.registerTool(
  "policy_search",
  {
    description: "Rank handbook sections by cosine similarity",
    inputSchema: { question: z.string().max(500) },
  },
  async ({ question }) => {
    const v = index.query(question);
    if (!v) return result([]);
    const rows = await query(
      "SELECT document, 1 - (embedding <=> $1::vector) AS score FROM policy ORDER BY score DESC, id LIMIT 3",
      [JSON.stringify(v)],
    );
    return result(rows.map(({ document, score }) => ({ ...document, score })));
  },
);
server.registerTool(
  "employee_lookup",
  {
    description: "Look up the signed-in demo employee",
    inputSchema: {
      employee: z.literal("E102"),
      field: z.enum(["balance", "department"]),
    },
  },
  async ({ employee, field }) => {
    const sql =
      field === "balance"
        ? "SELECT allowance - used AS value FROM relay_demo_staff WHERE employee_id=$1"
        : "SELECT department AS value FROM relay_demo_staff WHERE employee_id=$1";
    return result((await query(sql, [employee]))[0] ?? null);
  },
);
server.registerTool(
  "create_ticket",
  {
    description: "Create a mock support ticket without free text",
    inputSchema: {
      category: z.enum([
        "VPN",
        "Password",
        "Equipment",
        "Payroll",
        "Leave",
        "HR",
        "IT",
        "MFA",
        "Phishing",
      ]),
    },
  },
  async ({ category }) => {
    const [ticket] = await query(
      "INSERT INTO tickets(category) VALUES ($1) RETURNING id+1000 AS number, category",
      [category],
    );
    return result(ticket);
  },
);
await server.connect(new StdioServerTransport());
