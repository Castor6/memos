import { Extension } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { ReplaceStep } from "@tiptap/pm/transform";

// Explicitly enabled styles follow typing, but a link must still end at its boundary.
function typingMarks(marks: readonly Mark[], inherited: readonly Mark[]) {
  return marks.filter((mark) => mark.type.name !== "link" || mark.isInSet(inherited));
}

export const ContinueTextFormatting = Extension.create({
  name: "continueTextFormatting",
  addProseMirrorPlugins() {
    const editor = this.editor;
    let composition: { from: number; marks: readonly Mark[] } | undefined;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            compositionstart({ state }) {
              const { selection, storedMarks } = state;
              composition = selection.empty && storedMarks?.length ? { from: selection.from, marks: storedMarks } : undefined;
              return false;
            },
            compositionend(view, event) {
              const pending = composition;
              composition = undefined;
              if (!pending) return false;
              const text = event.data ?? "";
              // Setting stored marks while composing forces ProseMirror to commit the
              // preedit text. Wait for the final DOM change and only mark that commit.
              setTimeout(() => {
                if (view.isDestroyed || view.composing || !view.editable) return;
                const { doc, selection, tr } = view.state;
                const { from, marks } = pending;
                if (!selection.empty || selection.from !== from + text.length || doc.textBetween(from, selection.from) !== text) {
                  return;
                }
                const active = typingMarks(marks, selection.$from.marks());
                for (const mark of active) tr.addMark(from, selection.from, mark);
                tr.ensureMarks(active);
                if (tr.docChanged || tr.storedMarksSet) view.dispatch(tr);
              });
              return false;
            },
          },
        },
        appendTransaction(transactions, before, after) {
          // A toolbar/shortcut toggle at a caret sets storedMarks. ProseMirror clears them
          // after each insertion, so carry them forward only for continued text input.
          const marks = before.storedMarks;
          if (!marks?.length || after.storedMarks || !before.selection.empty || !after.selection.empty || editor.view.composing) return;
          const [tr] = transactions;
          if (transactions.length !== 1 || tr.getMeta("uiEvent") || tr.steps.length !== 1 || tr.storedMarksSet) return;
          const [step] = tr.steps;
          if (!(step instanceof ReplaceStep) || step.to !== before.selection.from || step.from + step.slice.size !== after.selection.from) {
            return;
          }
          const active = typingMarks(marks, after.selection.$from.marks());
          if (!active.length) return;
          if (!step.slice.size && before.selection.$from.sameParent(before.doc.resolve(step.from))) return after.tr.ensureMarks(active);
          const text = step.slice.content.firstChild;
          if (!text?.isText || step.slice.content.childCount !== 1 || !active.every((mark) => mark.isInSet(text.marks))) return;
          return after.tr.ensureMarks(active);
        },
      }),
    ];
  },
});
