import { isJun1 } from '../model/paper.ts';
import type { Paper } from '../model/paper.ts';
import { layoutAnswerPage } from './answer-page.ts';
import type { Fonts, Page } from './display.ts';
import { layoutJun1AnswerPage } from './jun1-answer-page.ts';
import { layoutJun1Page1 } from './jun1-page-1.ts';
import { layoutJun1Page2 } from './jun1-page-2.ts';
import { layoutQuestionPage1 } from './question-page-1.ts';
import { layoutQuestionPage2 } from './question-page-2.ts';

export interface PaperLayout {
  questions: [Page, Page];
  answers: Page;
}

export function layoutPaper(paper: Paper, fonts: Fonts): PaperLayout {
  if (isJun1(paper)) {
    return {
      questions: [layoutJun1Page1(paper, fonts), layoutJun1Page2(paper, fonts)],
      answers: layoutJun1AnswerPage(paper, fonts),
    };
  }
  return {
    questions: [layoutQuestionPage1(paper, fonts), layoutQuestionPage2(paper, fonts)],
    answers: layoutAnswerPage(paper, fonts),
  };
}
