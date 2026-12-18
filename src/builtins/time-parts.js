// L092-time-parts: time.date, time.clock, time.weekday in UTC. Its row is in
// DESIGN.md "Leaves". Each takes a timestamp operand (a nanosecond number, or
// [nanoseconds, zone] with the zone "UTC" or ""; see time-parts/parse.js) and
// reads its UTC civil fields from L090's civilOf: time.date is [year, month, day],
// time.clock is [hour, minute, second] (nanoseconds within the second dropped),
// and time.weekday is the English weekday name, Sunday first in civilOf's numbering.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { civilOf } from './time-rfc3339.js';
import { timestampOf } from './time-parts/parse.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// The civil fields of the timestamp operand of builtin `name`.
const civil = (name, value) => civilOf(timestampOf(name, 1, value));

defineBuiltin('time.date', {
  fn: ([value]) => {
    const c = civil('time.date', value);
    return arrayOf([num(c.year), num(c.month), num(c.day)]);
  },
});

defineBuiltin('time.clock', {
  fn: ([value]) => {
    const c = civil('time.clock', value);
    return arrayOf([num(c.hour), num(c.minute), num(c.second)]);
  },
});

defineBuiltin('time.weekday', {
  fn: ([value]) => WEEKDAYS[civil('time.weekday', value).weekday],
});
