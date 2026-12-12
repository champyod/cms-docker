#!/usr/bin/env node
// scripts/name-405-methods.mjs — an App Router 405 names the methods the route implements.
//
// WHY this edits the dependency instead of our route modules: the 405 is built in Next's App Router
// runtime. Its OPTIONS branch computes the method set and writes `Allow`; the 405 branch returns
// `{status: 405}` and drops it, so every route handler under src/app/api answers without a method
// set and no route file can change that. The runtime ships precompiled, so the sources under
// dist/server and dist/esm are not what the server loads — only the bundles below are.
//
// WHY a script and not a pinned package patch: the bundles are single minified lines, so the patch
// was 3.8 MB of copied output. This states the change in eight lines and fails loudly when an
// upgrade moves the code it expects.
//
// Run from postinstall and prebuild; `--check` only reports.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const BUNDLE_DIRECTORY = join('node_modules', 'next', 'dist', 'compiled', 'next-server');

/** The production bundles: the 405 builder and the dispatch around it, minified. */
const PROD_PATTERN = [
  'function rw(){return new Response(null,{status:405})}function rx(e){let t=tV.reduce((t,r)=>({...t,[r]:e[r]??rw}),{}),r=new Set(tV.filter(t=>e[t]));',
  'function rw(e){return()=>new Response(null,{status:405,headers:{Allow:[...e].sort().join(", ")}})}function rx(e){let r=new Set(tV.filter(t=>e[t])),t=tV.reduce((t,i)=>({...t,[i]:e[i]??rw(r)}),{});',
];

/** The development bundles carry the same code under the original names. */
const DEV_PATTERN = [
  'function handleMethodNotAllowedResponse(){return new Response(null,{status:405})}function autoImplementMethods(handlers){let methods=HTTP_METHODS.reduce((acc,method)=>({...acc,[method]:handlers[method]??handleMethodNotAllowedResponse}),{})',
  'function handleMethodNotAllowedResponse(implemented){return()=>new Response(null,{status:405,headers:{Allow:[...implemented].sort().join(", ")}})}function autoImplementMethods(handlers){let implemented=new Set(HTTP_METHODS.filter((method)=>handlers[method])),methods=HTTP_METHODS.reduce((acc,method)=>({...acc,[method]:handlers[method]??handleMethodNotAllowedResponse(implemented)}),{})',
];

const ALREADY = 'status:405,headers:{Allow:';

function bundles() {
  return readdirSync(BUNDLE_DIRECTORY)
    .filter((name) => name.startsWith('app-route') && name.endsWith('.js'))
    .map((name) => join(BUNDLE_DIRECTORY, name));
}

function correct(path, checkOnly) {
  const before = readFileSync(path, 'utf8');
  if (before.includes(ALREADY)) return 'already named';
  for (const [from, to] of [PROD_PATTERN, DEV_PATTERN]) {
    if (before.includes(from)) {
      if (!checkOnly) writeFileSync(path, before.replace(from, to));
      return 'corrected';
    }
  }
  throw new Error(
    `${path} carries neither the 405 code this script corrects: the framework's method check moved ` +
      'in an upgrade. Re-derive the change against the new bundle before building.'
  );
}

const checkOnly = process.argv.includes('--check');
const results = bundles().map((path) => [path.split('/').pop(), correct(path, checkOnly)]);
for (const [name, outcome] of results) console.log(`${outcome.padEnd(13)} ${name}`);
if (checkOnly && results.some(([, outcome]) => outcome !== 'already named')) {
  throw new Error('a bundle is not corrected yet; run this script without --check');
}
