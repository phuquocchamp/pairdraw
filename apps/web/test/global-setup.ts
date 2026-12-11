import type { Server } from 'node:http';
import { startServer } from '../src/server.ts';

let server: Server;

export async function setup() {
  server = await startServer();
}

export async function teardown() {
  await new Promise((ok) => server.close(ok));
}
