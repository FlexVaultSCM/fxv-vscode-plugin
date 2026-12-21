import { describe, expect, it } from 'vitest';

import { defaultBundleName } from '../../commands/diagnostics';

describe('defaultBundleName', () => {
  it('stamps the local date and time, zero padded', () => {
    expect(defaultBundleName(new Date(2026, 0, 5, 7, 8, 9))).toBe(
      'fxv-diagnostics-20260105-070809.zip',
    );
  });
});
