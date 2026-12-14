import { create } from "@bufbuild/protobuf";
import { FieldMaskSchema, timestampDate, timestampFromDate } from "@bufbuild/protobuf/wkt";
import { isEqual } from "lodash-es";
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { memoServiceClient } from "@/connect";
import { memoLocations } from "@/lib/footprints";
import { FILE_TITLE, fileMarkdown, REFERENCE_TITLE } from "@/lib/inline-media";
import { getActiveSpace } from "@/lib/personal-space";
import type { Attachment } from "@/types/proto/api/v1/attachment_service_pb";
import { AttachmentSchema } from "@/types/proto/api/v1/attachment_service_pb";
import type { Memo } from "@/types/proto/api/v1/memo_service_pb";
import { MemoRelation_Type, MemoSchema } from "@/types/proto/api/v1/memo_service_pb";
import { getAttachmentUrl, isImage } from "@/utils/attachment";
import type { EditorState } from "../state";

/**
 * Converts attachments to reference format for API requests.
 * The backend only needs the attachment name to link it to a memo.
 */
function toAttachmentReferences(attachments: Attachment[]): Attachment[] {
  return attachments.map((a) => create(AttachmentSchema, { name: a.name }));
}

// A lost destination can leave the quoted file title in the URL slot. Ignore examples in code.
function countMisparsedFiles(content: string): number {
  if (!content.includes(`<"${FILE_TITLE}`)) return 0;
  let count = 0;
  const visit = (node: Nodes) => {
    if (node.type === "image" && node.url.startsWith(`"${FILE_TITLE}`)) count++;
    if ("children" in node) node.children.forEach(visit);
  };
  visit(fromMarkdown(content));
  return count;
}

function buildUpdateMask(
  prevMemo: Memo,
  state: EditorState,
  allAttachments: typeof state.metadata.attachments,
): { mask: Set<string>; patch: Partial<Memo> } {
  const mask = new Set<string>();
  const patch: Partial<Memo> = {
    name: prevMemo.name,
    content: state.content,
  };

  if (!isEqual(state.content, prevMemo.content)) {
    mask.add("content");
    patch.content = state.content;
  }
  if (!isEqual(state.metadata.tags ?? [], prevMemo.tags) || !prevMemo.explicitTags) {
    mask.add("tags");
    patch.tags = state.metadata.tags ?? [];
  }
  if (!isEqual(state.metadata.visibility, prevMemo.visibility)) {
    mask.add("visibility");
    patch.visibility = state.metadata.visibility;
  }
  const mcpHidden = state.metadata.mcpHidden ?? false;
  if (mcpHidden !== (state.metadata.initialMcpHidden ?? false) && mcpHidden !== prevMemo.mcpHidden) {
    mask.add("mcp_hidden");
    patch.mcpHidden = mcpHidden;
  }
  if (!isEqual(allAttachments, prevMemo.attachments)) {
    mask.add("attachments");
    patch.attachments = toAttachmentReferences(allAttachments);
  }
  if (!isEqual(state.metadata.relations, prevMemo.relations)) {
    mask.add("relations");
    patch.relations = state.metadata.relations;
  }
  if (
    !state.metadata.locationsReadonly &&
    !isEqual(state.metadata.locations, state.metadata.initialLocations) &&
    !isEqual(state.metadata.locations, memoLocations(prevMemo))
  ) {
    mask.add("locations");
    patch.locations = state.metadata.locations;
  }

  // Auto-update timestamp if content changed
  if (["content", "attachments", "relations", "locations", "tags"].some((key) => mask.has(key))) {
    mask.add("update_time");
  }

  // Handle custom timestamps
  if (state.timestamps.createTime) {
    const prevCreateTime = prevMemo.createTime ? timestampDate(prevMemo.createTime) : undefined;
    if (!isEqual(state.timestamps.createTime, prevCreateTime)) {
      mask.add("create_time");
      patch.createTime = timestampFromDate(state.timestamps.createTime);
    }
  }
  if (state.timestamps.updateTime) {
    const prevUpdateTime = prevMemo.updateTime ? timestampDate(prevMemo.updateTime) : undefined;
    if (!isEqual(state.timestamps.updateTime, prevUpdateTime)) {
      mask.add("update_time");
      patch.updateTime = timestampFromDate(state.timestamps.updateTime);
    }
  }

  return { mask, patch };
}

export const memoService = {
  async save(
    state: EditorState,
    options: {
      memoName?: string;
      parentMemoName?: string;
    },
  ): Promise<{ memoName: string; hasChanges: boolean }> {
    // Uploads are completed in place by EditorContent before saving.
    if (state.localFiles.length) throw new Error("请等待文件上传完成");
    const gridAttachments = state.metadata.gridAttachments ?? [];
    const allAttachments = state.metadata.attachments.filter(
      (attachment) =>
        gridAttachments.includes(attachment.name) ||
        state.content.includes(attachment.name) ||
        state.content.includes(getAttachmentUrl(attachment)) ||
        state.content.includes(encodeURI(getAttachmentUrl(attachment))),
    );
    // The server keeps the requested order, which is the bottom grid's display order.
    const gridRank = (attachment: Attachment) => gridAttachments.indexOf(attachment.name);
    allAttachments.sort((a, b) => gridRank(a) - gridRank(b));
    state = {
      ...state,
      metadata: {
        ...state.metadata,
        relations: state.metadata.relations.filter(
          (relation) => relation.type !== MemoRelation_Type.REFERENCE || state.content.includes(`/${relation.relatedMemo?.name}`),
        ),
      },
    };

    // 2. Update existing memo
    if (options.memoName) {
      const prevMemo = await memoServiceClient.getMemo({ name: options.memoName });
      if (
        countMisparsedFiles(state.content) > countMisparsedFiles(prevMemo.content) &&
        prevMemo.attachments.some((previous) => !allAttachments.some((item) => item.name === previous.name))
      ) {
        throw new Error("附件地址解析异常，已停止保存以保护原附件。请重新打开笔记后再试。");
      }
      const { mask, patch } = buildUpdateMask(prevMemo, state, allAttachments);

      if (mask.size === 0) {
        return { memoName: prevMemo.name, hasChanges: false };
      }

      const memo = await memoServiceClient.updateMemo({
        memo: create(MemoSchema, patch as Record<string, unknown>),
        updateMask: create(FieldMaskSchema, { paths: Array.from(mask) }),
      });
      return { memoName: memo.name, hasChanges: true };
    }

    // 3. Create new memo or comment
    const memoData = create(MemoSchema, {
      content: state.content,
      tags: state.metadata.tags ?? [],
      explicitTags: true,
      space: getActiveSpace(),
      isTodo: state.metadata.isTodo ?? false,
      mcpHidden: state.metadata.mcpHidden ?? false,
      visibility: state.metadata.visibility,
      attachments: toAttachmentReferences(allAttachments),
      relations: state.metadata.relations,
      locations: state.metadata.locations,
      createTime: state.timestamps.createTime ? timestampFromDate(state.timestamps.createTime) : undefined,
      updateTime: state.timestamps.updateTime ? timestampFromDate(state.timestamps.updateTime) : undefined,
    });

    const memo = options.parentMemoName
      ? await memoServiceClient.createMemoComment({
          name: options.parentMemoName,
          comment: memoData,
        })
      : await memoServiceClient.createMemo({ memo: memoData });

    return { memoName: memo.name, hasChanges: true };
  },

  /**
   * Build the INIT_MEMO payload from an already-loaded Memo entity (no network
   * request). Returns only the fields the reducer's INIT_MEMO case consumes —
   * UI state (mode, loading flags, …) is owned by the reducer, not by memos.
   */
  fromMemo(memo: Memo, options: { detachImages?: boolean } = {}): Pick<EditorState, "content" | "metadata" | "timestamps"> {
    const locations = memoLocations(memo);
    const unreferenced = memo.attachments.filter(
      (attachment) => !memo.content.includes(attachment.name) && !memo.content.includes(getAttachmentUrl(attachment)),
    );
    // Image-grid memos keep unreferenced images in the editor's bottom grid instead of inlining them.
    const gridAttachments = options.detachImages ? unreferenced.filter((attachment) => isImage(attachment.type)) : [];
    return {
      content:
        memo.content +
        unreferenced
          .filter((attachment) => !gridAttachments.includes(attachment))
          .map(
            (attachment) => `

${fileMarkdown(getAttachmentUrl(attachment), FILE_TITLE + attachment.type, attachment.filename)}`,
          )
          .join("") +
        memo.relations
          .filter(
            (relation) =>
              relation.type === MemoRelation_Type.REFERENCE &&
              relation.memo?.name === memo.name &&
              relation.relatedMemo &&
              !memo.content.includes(`/${relation.relatedMemo.name}`),
          )
          .map(
            (relation) =>
              `\n\n${fileMarkdown(`/${relation.relatedMemo!.name}`, REFERENCE_TITLE, relation.relatedMemo!.snippet || "笔记引用")}`,
          )
          .join(""),
      metadata: {
        tags: memo.tags,
        gridAttachments: gridAttachments.map((attachment) => attachment.name),
        isTodo: memo.isTodo,
        mcpHidden: memo.mcpHidden,
        initialMcpHidden: memo.mcpHidden,
        visibility: memo.visibility,
        attachments: memo.attachments,
        relations: memo.relations,
        locations,
        initialLocations: locations,
      },
      timestamps: {
        createTime: memo.createTime ? timestampDate(memo.createTime) : undefined,
        updateTime: memo.updateTime ? timestampDate(memo.updateTime) : undefined,
      },
    };
  },
};
