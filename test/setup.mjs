// The OAuth library imports a module that exists only on Cloudflare. The tests run in Node, so they get a stand-in.
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (name, context, next) => name === 'cloudflare:workers'
    ? { url: 'data:text/javascript,export class WorkerEntrypoint {}', shortCircuit: true } : next(name, context),
});
