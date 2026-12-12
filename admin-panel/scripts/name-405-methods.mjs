#!/usr/bin/env node
// The 405 is built in Next's precompiled App Router runtime, which is what the server loads, so no
// route file under src/app/api can add the header. Its OPTIONS branch already computes the set.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BUNDLE_DIRECTORY = join('node_modules', 'next', 'dist', 'compiled', 'next-server');
export const ALREADY_NAMED = 'status:405,headers:{Allow:';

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

export function namedBundles() {
  return readdirSync(BUNDLE_DIRECTORY)
    .filter((name) => name.startsWith('app-route') && name.endsWith('.js'))
    .map((name) => join(BUNDLE_DIRECTORY, name));
}

export function isNamed(source) {
  return source.includes(ALREADY_NAMED);
}

/** The corrected source, or an error naming the file whose 405 code moved in an upgrade. */
export function withMethodSet(path, source) {
  for (const [before, after] of [PROD_PATTERN, DEV_PATTERN]) {
    if (source.includes(before)) return source.replace(before, after);
  }
  throw new Error(
    `${path} carries neither 405 form this script corrects: the framework's method check moved ` +
      'in an upgrade. Re-derive the change against the new bundle before building.'
  );
}

function main() {
  const isCheckOnly = process.argv.includes('--check');
  const pending = [];
  for (const path of namedBundles()) {
    const source = readFileSync(path, 'utf8');
    const name = path.split('/').pop();
    if (isNamed(source)) {
      console.log(`already named ${name}`);
      continue;
    }
    const corrected = withMethodSet(path, source);
    if (!isCheckOnly) writeFileSync(path, corrected);
    pending.push(name);
    console.log(`${isCheckOnly ? 'needs the fix' : 'corrected'} ${name}`);
  }
  if (isCheckOnly && pending.length > 0) {
    throw new Error(`${pending.length} bundle(s) still carry the bare 405; build without --check to apply`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
