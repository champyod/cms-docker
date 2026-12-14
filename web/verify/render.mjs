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
    act: (window) => {
      const button = [...window.document.querySelectorAll("button.sort-button")].find(
        (candidate) => candidate.textContent.trim() === "Username",
      );
      if (button === undefined) throw new Error("no Username sort button");
      button.click();
    },
    expectRequests: ["sort=username", "dir=asc"],
    expectAria: { selector: "th:nth-child(2)", attribute: "aria-sort", value: "ascending" },
    expect: ["ada"],
  },
  {
    path: "/ranking/logo",
    api: "/api/ranking/logo",
    answer: { success: true, exists: false, fallback: true },
    byMethod: { DELETE: { answer: { success: true, reverted: true } } },
    actReady: 'button[data-action="remove"]',
    act: (window) => {
      window.document.querySelector('button[data-action="remove"]').click();
    },
    expectRequests: ["DELETE /api/ranking/logo"],
    expect: ["Logo removed"],
  },
  {
    path: "/ranking/logo",
    api: "/api/ranking/logo",
    contentType: "image/png",
    rawBody: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    expect: ["Ranking logo"],
    expectSelector: 'img[data-role="logo"]',
  },
  {
    path: "/contests/edit",
    api: "/api/contests/3",
    answer: { success: true, message: "Contest updated successfully" },
    actReady: 'button[data-action="save"]',
    act: (window) => {
      fillInputs(window, ["3", "Day 2"]);
      window.document.querySelector('button[data-action="save"]').click();
    },
    expectRequests: ["PUT /api/contests/3"],
    expectBodies: ['"name":"Day 2"'],
    expect: ["Contest updated successfully"],
  },
  {
    path: "/contests/edit",
    api: "/api/contests/3",
    answer: {
      success: false,
      error: "Validation failed",
      errors: [
        {
          field: "name",
          message: "Contest name must contain only letters, numbers, hyphens and underscores",
          code: "invalid_name",
        },
      ],
    },
    actReady: 'button[data-action="save"]',
    act: (window) => {
      fillInputs(window, ["3", "bad name!"]);
      window.document.querySelector('button[data-action="save"]').click();
    },
    expectRequests: ["PUT /api/contests/3"],
    expectBodies: ['"name":"bad name!"'],
    expect: ["Validation failed", "name: Contest name must contain only letters"],
  },
  {
    path: "/contest-usernames",
    api: "/api/contest-usernames",
    answer: { success: true, username: "ada" },
    actReady: 'button[data-action="lookup"]',
    act: (window) => {
      fillInputs(window, ["7", "5"]);
      window.document.querySelector('button[data-action="lookup"]').click();
    },
    expectRequests: ["contest_id=7", "user_id=5"],
    expect: ["Username: ada"],
  },
  {
    path: "/contest-usernames",
    api: "/api/contest-usernames",
    answer: { success: true, username: null },
    actReady: 'button[data-action="lookup"]',
    act: (window) => {
      fillInputs(window, ["7", "5"]);
      window.document.querySelector('button[data-action="lookup"]').click();
    },
    expectRequests: ["contest_id=7", "user_id=5"],
    expect: ["No username for this contest and user"],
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

const fillInputs = (window, values) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  const inputs = window.document.querySelectorAll("input");
  values.forEach((value, index) => {
    setter.call(inputs[index], value);
    inputs[index].dispatchEvent(new window.Event("input", { bubbles: true }));
  });
};

async function runCase(spec) {
  const server = createServer((request, response) => {
    if (!request.url.startsWith(spec.api)) {
      response.writeHead(404).end();
      return;
    }
    const entry = (spec.byMethod ?? {})[request.method] ?? spec;
    if (typeof entry.rawBody === "string") {
      response.writeHead(200, { "content-type": entry.contentType ?? "application/octet-stream" });
      response.end(Buffer.from(entry.rawBody, "base64"));
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(entry.answer));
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
  const bodies = [];
  window.fetch = (input, init) => {
    seen.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (typeof init?.body === "string") bodies.push(init.body);
    return fetch(new URL(String(input), base).toString(), init);
  };

  window.eval(bundle);

  if (typeof spec.act === "function") {
    const ready = spec.actReady ?? "button.sort-button";
    const until = Date.now() + 5000;
    while (Date.now() < until && window.document.querySelector(ready) === null) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    spec.act(window);
  }

  if (typeof spec.expectAria === "object" && spec.expectAria !== null) {
    const { selector, attribute, value } = spec.expectAria;
    const until = Date.now() + 5000;
    let element = null;
    while (Date.now() < until) {
      element = window.document.querySelector(selector);
      if (element !== null && element.getAttribute(attribute) === value) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (element === null || element.getAttribute(attribute) !== value) {
      console.error(`render: ${spec.path}: ${selector} ${attribute} is not ${value}`);
      server.close();
      window.close();
      return false;
    }
  }

  const deadline = Date.now() + 5000;
  const wanted = spec.expect[spec.expect.length - 1];
  while (Date.now() < deadline) {
    if (window.document.body.textContent.includes(wanted)) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const text = window.document.body.textContent.replace(/\s+/g, " ").trim();

  server.close();
  window.close();

  if (typeof spec.expectSelector === "string" && window.document.querySelector(spec.expectSelector) === null) {
    console.error(`render: ${spec.path}: no element ${spec.expectSelector}`);
    server.close();
    window.close();
    return false;
  }

  const missing = [];
  if (!seen.some((url) => url.includes(spec.api))) missing.push(`no ${spec.api} request: ${seen.join(", ")}`);
  for (const fragment of spec.expectBodies ?? []) {
    if (!bodies.some((body) => body.includes(fragment))) missing.push(`no body carrying ${fragment}: ${bodies.join(" | ")}`);
  }
  for (const fragment of spec.expectRequests ?? []) {
    if (!seen.some((url) => url.includes(fragment))) missing.push(`no request carrying ${fragment}: ${seen.join(", ")}`);
  }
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
