/**
 * The minimal Server-Sent Events wire parser.
 *
 * Why not `EventSource`: the panel must inspect the HTTP status of a failed connection (401 means
 * refresh once, 403 means stop, 502/503 means retry with `Last-Event-ID`) and EventSource exposes
 * none of that. Its own reconnect also drops the id, which is the catch-up the hub exists to keep.
 */

export interface ParsedSseEvent {
  readonly event: string;
  readonly data: string;
  readonly id: string | null;
}

export interface SseParser {
  push(chunk: string): ParsedSseEvent[];
  flush(): ParsedSseEvent[];
}

function parseBlock(block: string): ParsedSseEvent | null {
  let event = 'message';
  const dataLines: string[] = [];
  let id: string | null = null;
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') dataLines.push(value);
    else if (field === 'id') id = value;
  }
  if (dataLines.length === 0 && event === 'message') return null;
  return { event, data: dataLines.join('\n'), id };
}

export function createSseParser(): SseParser {
  let buffer = '';
  return {
    push(chunk: string): ParsedSseEvent[] {
      buffer = (buffer + chunk).replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      const events: ParsedSseEvent[] = [];
      for (const block of blocks) {
        const parsed = parseBlock(block);
        if (parsed) events.push(parsed);
      }
      return events;
    },
    flush(): ParsedSseEvent[] {
      const remaining = buffer;
      buffer = '';
      const parsed = parseBlock(remaining);
      return parsed ? [parsed] : [];
    },
  };
}
