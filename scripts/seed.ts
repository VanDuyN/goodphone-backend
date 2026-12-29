import { z } from 'zod';
import { loadConfig, readEnvironment } from '../src/config.js';
import { createContainer } from '../src/container.js';
import { openDatabase } from '../src/db/index.js';
import { createLogger } from '../src/lib/logger.js';
import { seed } from './seed/seed.js';

const env = readEnvironment();
const config = loadConfig(env);
if (config.env === 'production') throw new Error('Sample data does not belong in production');

const accounts = z
  .object({
    SEED_ADMIN_EMAIL: z.email(),
    SEED_ADMIN_PASSWORD: z.string().min(8).max(50),
    SEED_CUSTOMER_EMAIL: z.email(),
    SEED_CUSTOMER_PASSWORD: z.string().min(8).max(50),
  })
  .safeParse(env);

if (!accounts.success) {
  console.error('Set the SEED_ values first: npm run setup');
  process.exit(1);
}

const db = openDatabase(config.databasePath);
const { products, orders } = await seed(
  createContainer({ config, db, logger: createLogger(config.logLevel), sendMail: undefined }),
  {
    admin: {
      email: accounts.data.SEED_ADMIN_EMAIL.toLowerCase(),
      password: accounts.data.SEED_ADMIN_PASSWORD,
    },
    customer: {
      email: accounts.data.SEED_CUSTOMER_EMAIL.toLowerCase(),
      password: accounts.data.SEED_CUSTOMER_PASSWORD,
    },
  },
);
db.close();
console.log(
  products > 0
    ? `Added ${products} products and ${orders} orders`
    : 'The shop already has products: only missing accounts were added',
);
