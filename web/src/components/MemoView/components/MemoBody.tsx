import { useCallback, useMemo } from "react";
import ClampedSection from "@/components/ClampedSection";
import { Tag } from "@/components/MemoContent/Tag";
import MemoContentMask from "@/components/MemoContentMask";
import { LocationDisplayView, RelationListView } from "@/components/MemoMetadata";
import { isReferenceRelation } from "@/components/MemoMetadata/Relation/relationHelpers";
import { useAuth } from "@/contexts/AuthContext";
import { useMemoPrivacy } from "@/contexts/PrivateMemoVisibilityContext";
import { memoLocations, placeKey } from "@/lib/footprints";
import { FILE_TITLE, fileMarkdown } from "@/lib/inline-media";
import { splitMemoImages } from "@/lib/memo-image-grid";
import { collectMemoPreviewImages } from "@/lib/memo-preview-images";
import { referenceCards } from "@/lib/memo-references";
import { hasImageGridTag } from "@/lib/tag";
import { State } from "@/types/proto/api/v1/common_pb";
import { getAttachmentUrl, isImage } from "@/utils/attachment";
import { useTranslate } from "@/utils/i18n";
import type { PreviewMediaItem } from "@/utils/media-item";
import { visibleCharacterCount } from "@/utils/remark-plugins/remark-preview";
import MemoContent from "../../MemoContent";
import { MemoReactionListView } from "../../MemoReactionListView";
import { useMemoHandlers } from "../hooks";
import { useMemoViewContext } from "../MemoViewContext";
import type { MemoBodyProps } from "../types";
import MemoImageGrid from "./MemoImageGrid";

const MemoBody: React.FC<MemoBodyProps> = ({ compact, privacyEnabled = true }) => {
  const t = useTranslate();
  const { userGeneralSetting, userTagsSetting } = useAuth();
  const limit = userGeneralSetting?.previewCharacters ?? 0;
  const { memo, currentUser, parentPage, showBlurredContent, blurred, readonly, openEditor, openPreview, toggleBlurVisibility } =
    useMemoViewContext();

  const locations = memoLocations(memo);
  const privateMemo = privacyEnabled && memo.mcpHidden;
  const privacy = useMemoPrivacy({ ...memo, mcpHidden: Boolean(privateMemo) });
  const hidden = privateMemo ? privacy.hidden : blurred && !showBlurredContent;

  const canViewFootprints =
    privacyEnabled &&
    !!currentUser &&
    memo.creator === currentUser.name &&
    memo.state === State.NORMAL &&
    !memo.parent &&
    !memo.isTodo &&
    !blurred &&
    !hidden;

  const referencedMemos = useMemo(() => {
    const cards = referenceCards(memo.content);
    return memo.relations.filter(
      (relation) => isReferenceRelation(relation) && (relation.memo?.name !== memo.name || !cards.has(relation.relatedMemo?.name ?? "")),
    );
  }, [memo.content, memo.name, memo.relations]);
  // Image-grid tags only change presentation: images leave the body for a grid below it.
  const imageGrid = hasImageGridTag(memo.tags, userTagsSetting);
  const { body, images } = useMemo(
    () => (imageGrid ? splitMemoImages(memo.content, memo.attachments) : { body: memo.content, images: [] }),
    [imageGrid, memo.content, memo.attachments],
  );
  const content = useMemo(
    () =>
      body +
      memo.attachments
        .filter((file) => !memo.content.includes(file.name) && !memo.content.includes(getAttachmentUrl(file)))
        .filter((file) => !imageGrid || !isImage(file.type))
        .map(
          (file) => `

${fileMarkdown(getAttachmentUrl(file), FILE_TITLE + file.type, file.filename)}`,
        )
        .join(""),
    [body, imageGrid, memo.attachments, memo.content],
  );

  const gridPreviewItems = useMemo<PreviewMediaItem[]>(
    () =>
      images.map((image, index) => ({
        id: `grid:${index}:${image.key}`,
        kind: "image" as const,
        sourceUrl: image.src,
        posterUrl: image.thumbnail,
        filename: image.alt,
      })),
    [images],
  );

  const getPreviewImages = useCallback(() => {
    const bodyImages = collectMemoPreviewImages(content, memo.attachments);
    return imageGrid ? [...bodyImages, ...gridPreviewItems] : bodyImages;
  }, [content, gridPreviewItems, imageGrid, memo.attachments]);

  const { handleMemoContentClick, handleMemoContentDoubleClick } = useMemoHandlers({
    readonly,
    openEditor,
    openPreview,
    getPreviewImages,
    attachments: memo.attachments,
  });

  const textLength = useMemo(() => (limit > 0 ? visibleCharacterCount(content) : 0), [content, limit]);

  return (
    <MemoContentMask
      hidden={hidden}
      onReveal={privateMemo ? privacy.reveal : toggleBlurVisibility}
      label={t(privateMemo ? "memo.mcp-privacy.show-content" : "memo.click-to-show-sensitive-content")}
      showLabel={!privateMemo}
      className="w-full"
    >
      <div className="w-full flex flex-col justify-start items-start gap-2">
        {/* Compact bounds the whole body — attachments included — behind one Show more.
            Reactions stay outside so they never hide under the fade. */}
        <ClampedSection enabled={Boolean(compact)} defaultExpanded={memo.defaultExpanded} characterLimit={limit} textLength={textLength}>
          {(collapsed) => (
            <>
              {memo.tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {memo.tags.map((tag) => (
                    <Tag key={tag} data-tag={tag}>
                      {tag}
                    </Tag>
                  ))}
                </div>
              )}
              <MemoContent
                linkMetadata={memo.linkMetadata}
                memoName={memo.name}
                content={content}
                explicitTags={memo.explicitTags}
                displayedTags={memo.tags}
                maxCharacters={collapsed ? limit : 0}
                onClick={handleMemoContentClick}
                onDoubleClick={handleMemoContentDoubleClick}
                compact={Boolean(compact)}
              />
              <RelationListView relations={referencedMemos} currentMemoName={memo.name} parentPage={parentPage} />
            </>
          )}
        </ClampedSection>
        {/* Outside the clamp so collapsed long memos still show every image. */}
        <MemoImageGrid
          images={images}
          onOpen={(index) => {
            const bodyImages = collectMemoPreviewImages(content, memo.attachments);
            openPreview([...bodyImages, ...gridPreviewItems], bodyImages.length + index);
          }}
        />
        {locations.length > 0 && (
          <div className="flex w-full flex-wrap gap-2">
            {locations.map((location) => (
              <LocationDisplayView key={placeKey(location)} location={location} canViewFootprints={canViewFootprints} />
            ))}
          </div>
        )}
        <MemoReactionListView memo={memo} reactions={memo.reactions} />
      </div>
    </MemoContentMask>
  );
};

export default MemoBody;
