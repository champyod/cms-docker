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

/** The one wire spelling the Rust timestamp parser accepts. */
const SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Parse a scenario timestamp, refusing anything but exact millisecond UTC. */
export function scenarioDate(value: string): Date {
  if (!SHAPE.test(value)) {
    throw new Error('timestamp must be YYYY-MM-DDTHH:mm:ss.sssZ');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== value) {
    throw new Error('timestamp must be YYYY-MM-DDTHH:mm:ss.sssZ');
  }
  return date;
}
