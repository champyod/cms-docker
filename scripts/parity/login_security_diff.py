#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2026
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as
# published by the Free Software Foundation, either version 3 of the
# License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.

"""Canonical JSON and first-difference helpers for the login replay."""

import json


def canonical(document):
    """Render one byte-comparable document; values carry no floats."""
    return json.dumps(document, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False)


def first_difference(left, right, path="$"):
    """Return the first differing path and both values, or None."""
    if type(left) is not type(right):
        return path, left, right
    if isinstance(left, dict):
        for key in sorted(set(left) | set(right)):
            if key not in left or key not in right:
                return path + "." + key, left.get(key), right.get(key)
            found = first_difference(left[key], right[key], path + "." + key)
            if found:
                return found
    elif isinstance(left, list):
        if len(left) != len(right):
            return path + ".length", len(left), len(right)
        for index, (one, two) in enumerate(zip(left, right)):
            found = first_difference(one, two, "%s[%d]" % (path, index))
            if found:
                return found
    elif left != right:
        return path, left, right
    return None


def leaf_count(value):
    """Count the compared scalar fields in one document."""
    if isinstance(value, dict):
        return sum(leaf_count(one) for one in value.values())
    if isinstance(value, list):
        return sum(leaf_count(one) for one in value)
    return 1
