export interface Migration {
  id: number;
  name: string;
  sql: string;
}

/**
 * Applied in order, each exactly once. Never edit a migration that has been
 * merged: add a new one, so existing databases can move forward.
 */
export const migrations: Migration[] = [];
