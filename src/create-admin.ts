import { createAdmin } from './cli/create-admin.js';
import { runCommand } from './cli/run.js';

await runCommand(
  async ({ services, env }) => `Created the admin account ${await createAdmin(services.auth, env)}`,
);
