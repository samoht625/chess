import type { Transport } from '../engine/engine.ts';

/**
 * Runs ahead of Stockfish inside the worker. The only file Stockfish fetches is its
 * WebAssembly, so this answers with the copy the page already read, and compiles it
 * from bytes, which every WebKit accepts.
 */
export function prelude(base64: string): string {
  return `(() => {
  const text = atob(${JSON.stringify(base64)});
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  self.fetch = async () => new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } });
  WebAssembly.instantiateStreaming = async (source, imports) =>
    WebAssembly.instantiate(await (await source).arrayBuffer(), imports);
})();\n`;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

let script: Promise<string> | null = null;

async function read(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Engine file ${url} answered ${response.status}`);
  return response;
}

/** Reads both engine files once and returns the address of a worker script that holds them. */
function bundled(url: string): Promise<string> {
  script ??= Promise.all([read(url).then((r) => r.text()), read(url.replace(/\.js$/, '.wasm')).then((r) => r.blob()).then(toBase64)])
    .then(([source, wasm]) => URL.createObjectURL(new Blob([prelude(wasm), source], { type: 'text/javascript' })))
    .catch((error) => {
      script = null;
      throw error;
    });
  return script;
}

/** WebKit does not reliably start workers from an app's own URL scheme, so the engine runs from a blob. */
export function bundledTransport(url: string): Transport {
  let worker: Worker | null = null;
  let gone = false;
  const queue: string[] = [];
  let onLine: (line: string) => void = () => {};
  let onError: (error: Error) => void = () => {};

  bundled(url)
    .then((address) => {
      if (gone) return;
      worker = new Worker(address);
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data !== 'string') return;
        for (const line of event.data.split('\n')) {
          // Lets the simulator test see that the engine really answered.
          if (line.startsWith('bestmove')) document.documentElement.dataset.engine = 'searched';
          onLine(line);
        }
      };
      worker.onerror = (event) => onError(new Error(event.message || 'Engine worker failed'));
      for (const command of queue.splice(0)) worker.postMessage(command);
    })
    .catch((error) => {
      if (!gone) onError(error instanceof Error ? error : new Error(String(error)));
    });

  return {
    post: (command) => (worker ? worker.postMessage(command) : void queue.push(command)),
    onLine: (handler) => void (onLine = handler),
    onError: (handler) => void (onError = handler),
    terminate: () => {
      gone = true;
      worker?.terminate();
    },
  };
}
