import data from './fixtures/reference.json' with { type: 'json' };
import { parseFile } from '../src/model/file.ts';

export const referencePaper = parseFile(JSON.stringify(data)).paper;
