import type { Paper } from '../model/paper.ts';
import { layoutAnswerPage } from './answer-page.ts';
import type { Fonts, Page } from './display.ts';
import { layoutQuestionPage1 } from './question-page-1.ts';
import { layoutQuestionPage2 } from './question-page-2.ts';

export interface PaperLayout {
  questions: [Page, Page];
  answers: Page;
}

export function layoutPaper(paper: Paper, fonts: Fonts): PaperLayout {
  return {
    questions: [layoutQuestionPage1(paper, fonts), layoutQuestionPage2(paper, fonts)],
    answers: layoutAnswerPage(paper, fonts),
  };
}
