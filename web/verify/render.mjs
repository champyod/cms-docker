// Renders the built page in jsdom against a stub that answers /api/users, so the check covers what
// the bundle does with a response instead of only that the bundle exists. The stub's answer is fixed,
// so any change in how the page reads it shows up as a missing row or a changed cell.

import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { JSDOM } from "jsdom";

const ROW = {
  id: 1,
  username: "ada",
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.org",
  timezone: "UTC",
  preferred_languages: ["en"],
  status: "enabled",
  organization: "Analytical",
  country: "UK",
};

const ANSWER = {
  success: true,
  users: [ROW],
  total: 1,
  totalPages: 1,
  currentPage: 1,
  perPage: 20,
  search: "",
  sort: { key: "name", direction: "asc" },
};

const dist = new URL("../dist/", import.meta.url);
const index = readFileSync(new URL("index.html", dist), "utf8");
const bundle = readdirSync(new URL("assets/", dist))
  .filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(new URL(`assets/${name}`, dist), "utf8"))
  .join("\n");

const server = createServer((request, response) => {
  if (!request.url.startsWith("/api/users")) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(ANSWER));
});

const port = await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});
const base = `http://127.0.0.1:${port}/`;

const dom = new JSDOM(index.replace(/<script[^>]*><\/script>/g, ""), {
  url: base,
  runScripts: "outside-only",
  pretendToBeVisual: true,
});
const window = dom.window;
for (const name of ["Response", "Request", "Headers", "AbortController", "TextEncoder", "TextDecoder", "structuredClone"]) {
  window[name] = globalThis[name];
}
window.setTimeout = setTimeout;
window.clearTimeout = clearTimeout;

let requests = 0;
const seen = [];
window.fetch = (input, init) => {
  requests += 1;
  seen.push(String(input));
  return fetch(new URL(String(input), base).toString(), init);
};

window.eval(bundle);

window.scrollTo = () => {};
const deadline = Date.now() + 5000;
while (Date.now() < deadline) {
  if (window.document.body.textContent.includes(ROW.username)) break;
  await new Promise((resolve) => setTimeout(resolve, 50));
}

const text = window.document.body.textContent.replace(/\s+/g, " ").trim();
const missing = [];
if (requests === 0) missing.push("the page never called the API");
if (!seen.some((url) => url.includes("/api/users"))) missing.push(`no /api/users request: ${seen.join(", ")}`);
if (!text.includes(ROW.username)) missing.push(`row username ${ROW.username} not rendered`);
const fullName = `${ROW.first_name} ${ROW.last_name}`;
if (!text.includes(fullName)) missing.push(`row name ${fullName} not rendered`);
if (!text.includes(ROW.email)) missing.push(`row email ${ROW.email} not rendered`);

server.close();
window.close();

if (missing.length > 0) {
  console.error(`render: ${missing.join("; ")}`);
  console.error(`render: page text was: ${text.slice(0, 300)}`);
  process.exit(1);
}
console.log(`render: ${requests} request(s), one row rendered (${ROW.username}, ${fullName})`);
