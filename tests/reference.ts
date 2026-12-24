import data from './fixtures/reference.json' with { type: 'json' };
import jun1 from './fixtures/reference-jun1.json' with { type: 'json' };
import { parseFile } from '../src/model/file.ts';
import type { Jun1Paper } from '../src/model/paper.ts';

export const referencePaper = parseFile(JSON.stringify(data)).paper;
export const referenceJun1Paper = parseFile(JSON.stringify(jun1)).paper as Jun1Paper;
