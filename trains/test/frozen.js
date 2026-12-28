// The timetables as they stood in December 2026, for tests that name dates, trips and stations. The page's own files in data/ change every week.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { SYSTEMS } from '../lib/look.js';
import { system } from '../lib/engine.js';

export const frozen = key => system(SYSTEMS.find(s => s.key === key), JSON.parse(gunzipSync(readFileSync(new URL(`fixtures/timetables/${key}.json.gz`, import.meta.url)))));
export const all = () => SYSTEMS.map(s => frozen(s.key));
