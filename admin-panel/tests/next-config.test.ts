import { describe, expect, it } from 'vitest';

import nextConfig from '../next.config';

describe('next config', () => {
  it('keeps the standalone output the image builds from', () => {
    expect(nextConfig.output).toBe('standalone');
  });
});
