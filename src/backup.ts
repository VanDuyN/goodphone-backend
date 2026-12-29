import { backup } from './cli/backup.js';
import { runCommand } from './cli/run.js';

await runCommand(
  async ({ config, db, args }) =>
    `Saved the database and the photos in ${await backup(db, config.uploadDir, args[0] ?? './backups')}`,
);
