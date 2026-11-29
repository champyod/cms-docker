// Contest Management System - http://cms-dev.github.io/
// Copyright © 2026
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { describe, expect, it } from 'vitest';

import { scenarioDate } from '../scripts/parity/login_ledger_time';

describe('scenarioDate', () => {
  it('accepts exactly a millisecond-aligned UTC timestamp', () => {
    const input = '2026-10-09T10:00:00.000Z';
    expect(scenarioDate(input).toISOString()).toBe(input);
  });

  it('refuses a timestamp without milliseconds', () => {
    expect(() => scenarioDate('2026-10-09T10:00:00Z')).toThrow(
      'must be YYYY-MM-DDTHH:mm:ss.sssZ',
    );
  });
});
