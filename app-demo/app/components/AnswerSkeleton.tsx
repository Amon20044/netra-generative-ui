/**
 * A quiet placeholder where the answer will appear, shown when the first words take a while. It keeps the page calm: no game,
 * no counters, just the shape of a reply with a soft light passing over it (still for reduced motion).
 */
export function AnswerSkeleton() {
  return (
    <div className="bui-answer-skeleton py-1 sm:pl-[40px]" aria-hidden>
      <span style={{ width: "92%" }} />
      <span style={{ width: "84%" }} />
      <span style={{ width: "58%" }} />
      <span className="bui-answer-skeleton-block" />
    </div>
  );
}
