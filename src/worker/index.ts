import { randomUUID } from 'node:crypto';
import type {
  HostImageProcessRequest,
  HostImageProcessResponse,
  HostRpcRequest,
  WorkerEventEnvelope,
  WorkerPortMessage,
  WorkerRpcRequest,
} from '@shared/index';
import { WorkerRuntime } from './runtime';

interface ParentPortLike {
  on(
    event: 'message',
    listener: (messageEvent: { data: unknown; ports?: MessagePortLike[] }) => void,
  ): void;
}

interface MessagePortLike {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (messageEvent: { data: unknown }) => void): void;
  start(): void;
  close(): void;
}

interface PendingHostCall {
  resolve: (value: HostImageProcessResponse | null) => void;
  timer: NodeJS.Timeout;
}

const parentPort = (process as NodeJS.Process & { parentPort?: ParentPortLike }).parentPort;

let activePort: MessagePortLike | null = null;
const pendingHostCalls = new Map<string, PendingHostCall>();

function requestHostImageTransform(
  params: HostImageProcessRequest,
): Promise<HostImageProcessResponse | null> {
  if (!activePort) return Promise.resolve(null);
  const id = randomUUID();
  const req: HostRpcRequest = {
    kind: 'host:request',
    id,
    method: 'host:process-image',
    params,
  };

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingHostCalls.delete(id);
      resolve(null);
    }, 8_000);

    pendingHostCalls.set(id, { resolve, timer });
    try {
      activePort!.postMessage(req);
    } catch {
      clearTimeout(timer);
      pendingHostCalls.delete(id);
      resolve(null);
    }
  });
}

const runtime = new WorkerRuntime({
  appDataDir: process.env.APP_DATA_DIR ?? process.cwd(),
  assetsDir: process.env.ASSETS_DIR ?? process.cwd(),
  version: process.env.PAPERBOY_APP_VERSION ?? '0.1.0',
  transformImage: requestHostImageTransform,
  emitEvent: (event) => {
    if (!activePort) return;
    const envelope: WorkerEventEnvelope = {
      kind: 'worker:event',
      event,
    };
    activePort.postMessage(envelope);
  },
  onShutdownRequested: () => {
    setTimeout(() => {
      for (const [, pending] of pendingHostCalls) {
        clearTimeout(pending.timer);
        pending.resolve(null);
      }
      pendingHostCalls.clear();
      try {
        activePort?.close();
      } catch {
        // ignore
      }
      process.exit(0);
    }, 30);
  },
});

if (parentPort) {
  parentPort.on('message', (event) => {
    const payload = event.data as { type?: string } | undefined;
    if (payload?.type !== 'worker:port') return;

    const transferredPort = event.ports?.[0];
    if (!transferredPort) return;

    activePort = transferredPort;
    transferredPort.on('message', (msgEvent) => {
      const msg = msgEvent.data as WorkerPortMessage | undefined;
      if (!msg) return;

      if (msg.kind === 'host:response') {
        const pending = pendingHostCalls.get(msg.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingHostCalls.delete(msg.id);
        pending.resolve(msg.ok ? (msg.result ?? null) : null);
        return;
      }

      if (msg.kind !== 'rpc:request') return;

      void runtime.handleRequest(msg as WorkerRpcRequest).then((response) => {
        transferredPort.postMessage(response);
      });
    });
    transferredPort.start();
  });
}

process.on('uncaughtException', (err) => {
  console.error('[worker] Uncaught exception:', err.message);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  console.error('[worker] Unhandled rejection:', message);
});
