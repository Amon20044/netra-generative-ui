export * from "./spec.js";
export { QUIZ_RUNTIME_SOURCE } from "./quiz.generated.js";
export { QUIZ_CSS } from "./css.js";
import { QUIZ_RUNTIME_SOURCE } from "./quiz.generated.js";
import { QUIZ_CSS } from "./css.js";

/** True when the HTML contains a quiz container. */
export function usesQuiz(html: string): boolean {
  return html.includes("data-nx-quiz");
}

/** Styles + runtime for a document that contains a quiz. */
export function buildQuizHead(): string {
  return `<style data-nx-quiz-css>${QUIZ_CSS}</style><script data-nx-quiz-runtime>${QUIZ_RUNTIME_SOURCE}</script>`;
}
