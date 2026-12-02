import { activate as activatePdf } from "./pdf/host.mjs";
import { activate as activateWord } from "./word/host.mjs";
import { mergeRecentRows } from "./shared/recent.mjs";
import { reviewProgress } from "./shared/review-progress.mjs";

export function activate(context) {
  const pdf = activatePdf(context);
  const word = activateWord(context);
  return {
    status: () => pdf.status(),
    operations: {
      "pdf-load": input => pdf.operations.load(input),
      "pdf-suggest": input => pdf.operations.suggest(input),
      "pdf-convert": input => pdf.operations.convert(input),
      "pdf-backup": input => pdf.operations.backup(input),
      "pdf-mapping": input => pdf.operations.mapping(input),
      "pdf-correct": input => pdf.operations.correct(input),
      "pdf-correctionResult": input => pdf.operations.correctionResult(input),
      "pdf-forget": input => pdf.operations.forget(input),
      "pdf-follow": input => pdf.operations.follow(input),
      "pdf-review-progress": input => pdf.operations["review-progress"](input),
      "word-load": input => word.operations.load(input),
      "word-convert": input => word.operations.convert(input),
      "word-progress": input => word.operations.progress(input),
      "word-plan": input => word.operations.plan(input),
      "word-image": input => word.operations.image(input),
      "word-backup": input => word.operations.backup(input),
      "word-mapping": input => word.operations.mapping(input),
      "word-source": input => word.operations.source(input),
      "word-sourcePdf": input => word.operations.sourcePdf(input),
      "word-correct": input => word.operations.correct(input),
      "word-follow": input => word.operations.follow(input),
      "word-review-progress": input => word.operations["review-progress"](input),
      async recent({ folders = [] }) {
        const reviewSources = new WeakMap();
        const [pdfList, wordList] = await Promise.allSettled([
          pdf.operations.recent({ folders, reviewSources }),
          word.operations.recent({ folders }),
        ]);
        const withProgress = (rows, kind) => Promise.all((rows ?? []).map(async row => {
          const progress = await reviewProgress(row.id, undefined, reviewSources.get(row)).catch(() => null);
          return progress?.total ? { ...row, kind, reviewProgress: `${progress.pages.length} / ${progress.total}쪽` } : row;
        }));
        const [pdfRows, wordRows] = await Promise.all([withProgress(pdfList.value?.rows, "pdf"), withProgress(wordList.value?.rows, "word")]);
        return {
          rows: mergeRecentRows(pdfRows, wordRows),
          folders: pdfList.value?.folders ?? wordList.value?.folders ?? folders,
          incomplete: (pdfList.value?.incomplete ?? false) || pdfList.status === "rejected" || wordList.status === "rejected",
        };
      },
    },
    async dispose() {
      pdf.dispose();
      await word.dispose();
    },
  };
}
