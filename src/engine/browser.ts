import { platform } from '../platform.ts';
import { Engine, type Transport } from './engine.ts';

const ENGINE_URL = `${import.meta.env.BASE_URL}assets/engine/stockfish-19-lite-single.js`;

function workerTransport(): Transport {
  if (platform.engine) return platform.engine(ENGINE_URL);
  const worker = new Worker(ENGINE_URL);
  return {
    post: (command) => worker.postMessage(command),
    onLine: (handler) => {
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data === 'string') for (const line of event.data.split('\n')) handler(line);
      };
    },
    onError: (handler) => {
      worker.onerror = (event) => handler(new Error(event.message || 'Engine worker failed'));
    },
    terminate: () => worker.terminate(),
  };
}

export const createEngine = () => new Engine(workerTransport);
