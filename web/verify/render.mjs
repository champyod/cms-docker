// Mounts the built page in jsdom against a stub that answers the route the page reads, so the check
// covers what the bundle does with a response instead of only that the bundle exists. Each case
// carries the fixed answer and the text the page must show, so a changed field or a broken fetch
// path fails here rather than in a browser nobody has.

import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { JSDOM } from "jsdom";

const CASES = [
  {
    path: "/users",
    api: "/api/users",
    answer: {
      success: true,
      users: [
        {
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
        },
      ],
      total: 1,
      totalPages: 1,
      currentPage: 1,
      perPage: 20,
      search: "",
    },
    expect: ["ada", "Ada Lovelace", "ada@example.org"],
  },
  {
    path: "/groups",
    api: "/api/contestant-groups",
    answer: {
      success: true,
      groups: [{ id: 3, name: "Beginners", description: "first timers", member_count: 12 }],
    },
    expect: ["Beginners", "first timers", "12"],
  },
  {
    path: "/datasets/7/managers",
    api: "/api/datasets/7/managers",
    answer: { success: true, data: [{ id: 5, filename: "checker.py", digest: "abc123" }] },
    expect: ["checker.py", "abc123"],
  },
];

const dist = new URL("../dist/", import.meta.url);
const index = readFileSync(new URL("index.html", dist), "utf8");
const bundle = readdirSync(new URL("assets/", dist))
  .filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(new URL(`assets/${name}`, dist), "utf8"))
  .join("\n");

async function runCase(spec) {
  const server = createServer((request, response) => {
    if (!request.url.startsWith(spec.api)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(spec.answer));
  });
  const port = await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
  const base = `http://127.0.0.1:${port}/`;

  const dom = new JSDOM(index.replace(/<script[^>]*><\/script>/g, ""), {
    url: `${base}${spec.path.slice(1)}`,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const window = dom.window;
  for (const name of ["Response", "Request", "Headers", "AbortController", "TextEncoder", "TextDecoder", "structuredClone"]) {
    window[name] = globalThis[name];
  }
  window.setTimeout = setTimeout;
  window.clearTimeout = clearTimeout;
  window.scrollTo = () => {};

  const seen = [];
  window.fetch = (input, init) => {
    seen.push(String(input));
    return fetch(new URL(String(input), base).toString(), init);
  };

  window.eval(bundle);

  const deadline = Date.now() + 5000;
  const wanted = spec.expect[spec.expect.length - 1];
  while (Date.now() < deadline) {
    if (window.document.body.textContent.includes(wanted)) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const text = window.document.body.textContent.replace(/\s+/g, " ").trim();

  server.close();
  window.close();

  const missing = [];
  if (!seen.some((url) => url.includes(spec.api))) missing.push(`no ${spec.api} request: ${seen.join(", ")}`);
  for (const fragment of spec.expect) {
    if (!text.includes(fragment)) missing.push(`${fragment} not rendered`);
  }
  if (missing.length > 0) {
    console.error(`render: ${spec.path}: ${missing.join("; ")}`);
    console.error(`render: page text was: ${text.slice(0, 300)}`);
    return false;
  }
  console.log(`render: ${spec.path} rendered ${spec.expect.join(", ")}`);
  return true;
}

let failed = 0;
for (const spec of CASES) {
  if (!(await runCase(spec))) failed += 1;
}
if (failed > 0) {
  console.error(`render: ${failed} of ${CASES.length} screens failed`);
  process.exit(1);
}
console.log(`render: ${CASES.length} screens rendered from their API answers`);
