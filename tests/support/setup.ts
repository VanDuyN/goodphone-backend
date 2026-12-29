import { afterEach, expect } from 'vitest';
import { takeProblems } from './answers.js';

afterEach(() => {
  expect(takeProblems(), 'answers that the OpenAPI description does not allow').toEqual([]);
});
