import StarterKit from "@tiptap/starter-kit";

// The default paragraph serializer omits the first empty paragraph in a run.
// Emit its supported marker for every empty paragraph so saved content and editing
// retain the same blank lines. Reading may hide document-boundary blank lines.
export const MemoStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name === "paragraph") {
        return extension.extend({
          renderMarkdown: (node, helpers, context) => {
            if (node.content?.length) return helpers.renderChildren(node.content);
            // List items parse their first paragraph inline, so an entity
            // there would become text. Keep the existing empty item syntax.
            if (context.index === 0 && (context.parentType === "listItem" || context.parentType === "taskItem")) return "";
            return "&nbsp;";
          },
        });
      }
      if (["link", "code", "bold", "italic", "strike"].includes(extension.name)) {
        // Editing inside a mark retains it, but typing at either edge starts plain text.
        return extension.extend({
          inclusive: false,
        });
      }
      return extension;
    });
  },
});
