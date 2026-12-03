import type { Question } from '../types';
import { BASE_SEED_QUESTIONS } from './baseStarterQuestions';
import {
  getAllStructuredQuestionsAsRuntime,
  getStructuredQuestionBank,
} from './question-bank';

export { BASE_SEED_QUESTIONS };
export const STRUCTURED_QUESTION_BANK = getStructuredQuestionBank();
export const SEED_QUESTIONS: Question[] = [
  ...getAllStructuredQuestionsAsRuntime(),
  ...BASE_SEED_QUESTIONS,
];

export const KNOWLEDGE_BASE = {};
export const SYLLABUS_FREQUENCY = {};
