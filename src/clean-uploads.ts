import { cleanUploads } from './cli/clean-uploads.js';
import { runCommand } from './cli/run.js';

await runCommand(({ services, args }) => cleanUploads(services.products, args));
