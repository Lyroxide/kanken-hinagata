import type { Level, Paper } from '../model/paper.ts';
import { sampleJun1Paper } from './sample-jun1.ts';
import { samplePaper } from './sample.ts';

export const samples: Record<Level, Paper> = { 1: samplePaper, jun1: sampleJun1Paper };
