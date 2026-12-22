/**
 * @domternal/core
 * Framework-agnostic ProseMirror editor engine
 */

export const VERSION = '1.8.3';

export { migrateDocument, DocumentMigrationError } from './helpers/migrateDocument.js';
export type { DocumentMigrationOptions, MigrationErrorCode, VersionedDocument } from './helpers/migrateDocument.js';

export { ListLabels, type ListLabelsOptions } from './extensions/ListLabels.js';
export type { ExtendedListLabel, ListLabel, CounterListLabel, TextListLabel, ImageListLabel, CompoundListLabel, CompoundListLabelCounter, ListLabelAncestor, ListLabelFormat } from './types/ListLabel.js';
export { formatListLabel, parseExtendedListLabel, readExtendedListLabel, formatExtendedListLabel, readListLabel } from './utils/listLabel.js';
export { nodeListLabel as getNodeListLabel, nodeExtendedListLabel as getNodeExtendedListLabel } from './utils/listLabelAttribute.js';
export { getListLabelStyleSheet } from './utils/listLabelStyles.js';

export * from './i18n/index.js';
export type { MessageParameters, SearchableMessages } from './i18n/types.js';
export { coreMessages } from './messages/core.js';
export { observeI18nPresentation } from './utils/observeI18nPresentation.js';
export { resolveColorName, resolveColorSwatch, resolveEmojiCategory, resolveEmojiLabel, matchesEmojiPresentation } from './utils/pickerLabels.js';
export type { PickerLabel, EmojiPresentationItem } from './utils/pickerLabels.js';
export { localizeMessage, localizedLabel } from './utils/localizeMessage.js';

// === Type exports ===
export type {
  // Content types
  JSONAttribute,
  JSONMark,
  JSONContent,
  Content,
  Range,
  ContentDiagnostic,
  // Editor options
  AnyExtension,
  FocusPosition,
  EditorOptions,
  EditorPreset,
  // Editor events
  EditorInstance,
  TransactionEventProps,
  FocusEventProps,
  CreateEventProps,
  ContentErrorProps,
  ContentDiagnosticProps,
  MountEventProps,
  AdoptEventProps,
  EditorEvents,
  EditorEventName,
  // Command types
  CommandEditor,
  CommandProps,
  Command,
  CommandSpec,
  CommandMap,
  RawCommands,
  SingleCommands,
  ChainedCommands,
  ChainFailure,
  CanCommands,
  CanChainedCommands,
  KeyboardShortcutCommand,
  // Extension config types
  ExtensionEditor,
  AnyExtensionConfig,
  GlobalAttributeSpec,
  GlobalAttributes,
  ExtensionConfig,
  // Exported so a package that OWNS a new extension hook can declare it here
  // by module augmentation, keeping the hook's types in the package that
  // renders them instead of in core. `ExtensionConfig`, `NodeConfig` and
  // `MarkConfig` are type aliases over this interface, so they all pick it up.
  ExtensionConfigBase,
  // Attribute types
  AttributeSpec,
  AttributeSpecs,
  // Node config types
  NodeParseRule,
  NodeRenderHTMLProps,
  NodeConfig,
  // Mark config types
  MarkParseRule,
  MarkRenderHTMLProps,
  MarkConfig,
  // Toolbar types
  IconSet,
  ToolbarButton,
  ToolbarDropdown,
  ToolbarSeparator,
  ToolbarItem,
  ToolbarLayoutDropdown,
  ToolbarLayoutEntry,
  // Floating menu types
  FloatingMenuItem,
  FloatingMenuItemsOverride,
} from './types/index.js';

// === ProseMirror re-exports (for framework wrappers) ===
export { PluginKey } from '@domternal/pm/state';

// === Core classes ===
export { EventEmitter } from './EventEmitter.js';
export { Editor } from './Editor.js';
export { ExtensionConfigurationError } from './ExtensionConfigurationError.js';
export {
  ExtensionManager,
  type ExtensionManagerOptions,
  type ExtensionManagerEditor,
  type NodeViewContext,
} from './ExtensionManager.js';
export {
  CommandManager,
  type SetContentOptions,
  type ClearContentOptions,
  type CommandManagerEditor,
} from './CommandManager.js';

// === Floating UI ===
export {
  positionFloating,
  positionFloatingOnce,
  type PositionFloatingOptions,
} from './utils/positionFloating.js';

// === Inline Styles ===
export {
  inlineStyles,
  applyInlineStyles,
  type InlineStyleOverrides,
} from './utils/inlineStyles.js';

// === Clipboard ===
// Paste and copy coordination is published on the experimental @domternal/core/clipboard
// subpath (see clipboard.ts), not here.
export { writeToClipboard } from './utils/clipboard.js';

// === Content normalization: whether loading JSON content keeps a value ===
export {
  isSupportedAttributeValue,
  resolveAttributeValue,
  registerAttributeNormalizer,
  type AttributeNormalizer,
} from './utils/normalizedAttributes.js';
export { pastedAttributesPlugin } from './utils/pastedAttributes.js';

// === Theme cascade for portaled elements ===
export { copyThemeClass } from './utils/copyThemeClass.js';

// === Screen-reader status announcements ===
export { announce } from './utils/announce.js';

// === Post-command editor refocus (yields to popover inputs) ===
export { refocusEditorAfterCommand } from './utils/refocusEditorAfterCommand.js';
export { createAdoptablePluginView } from './utils/createAdoptablePluginView.js';

// === Bubble menu defaults ===
export { defaultBubbleContexts } from './utils/defaultBubbleContexts.js';
export { collapseSeparators } from './utils/collapseSeparators.js';
export {
  buildBubbleItemMaps,
  resolveBubbleNames,
  getBubbleFormatItems,
  detectBubbleContext,
  filterBubbleItemsBySchema,
  isInsideTableCell,
  resolveBubbleMenuItems,
  createBubbleShouldShow,
} from './utils/bubbleMenuResolver.js';
export type {
  BubbleMenuItem,
  BubbleMenuSeparator,
  BubbleItemMaps,
  BubbleContexts,
  ResolveBubbleMenuItemsOptions,
  SelectionShape,
  ResolvedPosShape,
} from './utils/bubbleMenuResolver.js';

// === Single-copy enforcement for the identity-sensitive ProseMirror modules ===
export {
  registerProseMirrorCopy,
  assertSingleProseMirrorCopy,
  warnOnDuplicateProseMirrorCopy,
} from './utils/prosemirrorSingleton.js';
export type { ProseMirrorCopyConflict } from './utils/prosemirrorSingleton.js';

// === List utilities ===
export {
  insertAsListItemChild,
  type InsertAsListItemChildArgs,
  type InsertAsListItemChildResult,
} from './utils/insertAsListItemChild.js';
export {
  getListItemCursorContext,
  type ListItemCursorContext,
} from './utils/listItemCursorContext.js';
export {
  liftEmptyChildrenZoneParagraph,
} from './utils/liftEmptyChildrenZoneParagraph.js';
export {
  insertChildrenZoneSibling,
} from './utils/insertChildrenZoneSibling.js';
export {
  liftCurrentListItem,
} from './utils/liftCurrentListItem.js';
export {
  splitListForInsert,
  type SplitListForInsertRange,
} from './utils/splitListForInsert.js';
export {
  findListItemAncestorDepth,
  isInsideListItem,
  isInListItemLabel,
  LIST_ITEM_TYPE_NAMES,
} from './utils/listItemAncestor.js';

// === Helpers ===
export {
  createDocument,
  normalizeContent,
  isNodeEmpty,
  isDocumentEmpty,
  callOrReturn,
  markInputRule,
  markInputRulePatterns,
  wrappingInputRule,
  textblockTypeInputRule,
  textInputRule,
  nodeInputRule,
  isValidUrl,
  checkUrl,
  isSafeCssValue,
  surfaceTone,
  surfaceToneAttributes,
  type SurfaceTone,
  type SurfaceToneAttributes,
  createSchema,
  generateHTML,
  generateJSON,
  generateText,
  type CreateDocumentOptions,
  type NormalizeContentOptions,
  type IsNodeEmptyOptions,
  type MarkInputRuleOptions,
  type WrappingInputRuleOptions,
  type TextblockTypeInputRuleOptions,
  type TextInputRuleOptions,
  type NodeInputRuleOptions,
  type IsValidUrlOptions,
  type UrlCheck,
  type UrlPolicyOptions,
  type GenerateHTMLOptions,
  type GenerateJSONOptions,
  type GenerateTextOptions,
  getMarkRange,
  type MarkRange,
  findParentNode,
  type FindParentNodeResult,
  findChildren,
  type FindChildResult,
  defaultBlockAt,
} from './helpers/index.js';

// === Extension System ===
export { Extension } from './Extension.js';
export { Node } from './Node.js';

// === Toolbar ===
export {
  ToolbarController,
  type ToolbarControllerEditor,
  type ToolbarGroup,
} from './ToolbarController.js';

// === Floating Menu Controller ===
export {
  FloatingMenuController,
  FLOATING_MENU_NO_FOCUS,
  type FloatingMenuGroup,
} from './FloatingMenuController.js';

// === Floating Menu plugin ===
// Used directly by the framework wrappers; the FloatingMenu extension in
// @domternal/extension-block-controls wraps the same factory.
export {
  createFloatingMenuPlugin,
  floatingMenuPluginKey,
  showFloatingMenu,
  hideFloatingMenu,
  defaultFloatingMenuShouldShow,
  FLOATING_MENU_META,
  type FloatingMenuOptions,
  type CreateFloatingMenuPluginOptions,
  type FloatingMenuKeymap,
} from './FloatingMenuPlugin.js';

// === Shared helpers ===
export { groupFloatingMenuItems } from './utils/groupFloatingMenuItems.js';

// === Icons ===
export { defaultIcons } from './icons/index.js';

export { Mark } from './Mark.js';

// === Command System ===
export {
  ChainBuilder,
  createChainBuilder,
  type ChainBuilderEditor,
  type ChainBuilderOptions,
} from './ChainBuilder.js';
export {
  CanChecker,
  createCanChecker,
  type CanCheckerEditor,
  type CanCheckerOptions,
} from './CanChecker.js';
export {
  buildCommandProps,
  createAccumulatingDispatch,
  type CommandPropsEditor,
  type BuildCommandPropsOptions,
} from './commandPropsBuilder.js';
export {
  builtInCommands,
  // Basic commands
  focus,
  blur,
  setContent,
  clearContent,
  insertText,
  deleteSelection,
  selectAll,
  // Mark commands
  toggleMark,
  setMark,
  unsetMark,
  unsetAllMarks,
  // Block commands
  setBlockType,
  toggleBlockType,
  // Wrap commands
  wrapIn,
  toggleWrap,
  lift,
  // List commands
  toggleList,
  normalizeContentAttributes,
  type NormalizeContentAttributesOptions,
  // Insert commands
  insertContent,
  // Selection commands
  selectNodeBackward,
  // Attribute commands
  updateAttributes,
  resetAttributes,
} from './commands/index.js';

// === Nodes ===
export {
  Document,
  Text,
  Paragraph,
  type ParagraphOptions,
  Heading,
  type HeadingOptions,
  Blockquote,
  type BlockquoteOptions,
  CodeBlock,
  type CodeBlockOptions,
  BulletList,
  type BulletListOptions,
  OrderedList,
  type OrderedListOptions,
  ListItem,
  type ListItemOptions,
  HorizontalRule,
  type HorizontalRuleOptions,
  HardBreak,
  type HardBreakOptions,
  TaskList,
  type TaskListOptions,
  TaskItem,
  type TaskItemOptions,
} from './nodes/index.js';

// === Marks ===
export {
  Bold,
  type BoldOptions,
  Italic,
  type ItalicOptions,
  Underline,
  type UnderlineOptions,
  Strike,
  type StrikeOptions,
  Code,
  type CodeOptions,
  Link,
  type LinkOptions,
  type LinkAttributes,
  type LinkProtocolOptions,
  Subscript,
  type SubscriptOptions,
  Superscript,
  type SuperscriptOptions,
  TextStyle,
  type TextStyleOptions,
  // Link helpers
  linkClickPlugin,
  linkClickPluginKey,
  type LinkClickPluginOptions,
  linkPastePlugin,
  linkPastePluginKey,
  type LinkPastePluginOptions,
  autolinkPlugin,
  autolinkPluginKey,
  type AutolinkPluginOptions,
  linkExitPlugin,
  linkExitPluginKey,
  type LinkExitPluginOptions,
} from './marks/index.js';

// === Extensions ===
export {
  // Core functionality
  BaseKeymap,
  type BaseKeymapOptions,
  History,
  type HistoryOptions,
  Dropcursor,
  type DropcursorOptions,
  Gapcursor,
  TrailingNode,
  type TrailingNodeOptions,
  Placeholder,
  placeholderPluginKey,
  type PlaceholderOptions,
  // List & Count
  ListKeymap,
  type ListKeymapOptions,
  ListIndent,
  indentBlockAsListChild,
  outdentBlockFromListItem,
  CharacterCount,
  characterCountPluginKey,
  type CharacterCountOptions,
  type CharacterCountStorage,
  // Styling
  Typography,
  type TypographyOptions,
  TextAlign,
  type TextAlignOptions,
  Focus,
  focusPluginKey,
  type FocusOptions,
  LineHeight,
  type LineHeightOptions,
  // Block Attributes
  UniqueID,
  uniqueIDPluginKey,
  type UniqueIDOptions,
  BlockColor,
  DEFAULT_BLOCK_COLORS,
  DEFAULT_BLOCK_COLOR_TYPES,
  stripInlineColorConflicts,
  type BlockColorOptions,
  // Selection & Editor Utilities
  Selection,
  type SelectionOptions,
  type SelectionStorage,
  SelectionDecoration,
  selectionDecorationPluginKey,
  type SelectionDecorationOptions,
  InvisibleChars,
  invisibleCharsPluginKey,
  type InvisibleCharsOptions,
  type InvisibleCharsStorage,
  // Text Style Extensions
  TextColor,
  DEFAULT_TEXT_COLORS,
  type TextColorOptions,
  type TextColorStorage,
  type TextColorPreview,
  type TextColorPreviewMark,
  Highlight,
  DEFAULT_HIGHLIGHT_COLORS,
  type HighlightOptions,
  FontFamily,
  type FontFamilyOptions,
  FontSize,
  type FontSizeOptions,
  NotionColorPicker,
  DEFAULT_NOTION_COLOR_PALETTE,
  type NotionColorPickerOptions,
  type NotionColorPickerStorage,
  // Formatting Utilities
  ClearFormatting,
  // Output
  Print,
  type PrintOptions,
  type PrintStorage,
  type PrintResourceOptions,
  type PrintPreparationResult,
  // Link UI
  LinkPopover,
  type LinkPopoverOptions,
  // Menu Extensions
  BubbleMenu,
  createBubbleMenuPlugin,
  bubbleMenuPluginKey,
  type BubbleMenuOptions,
  type CreateBubbleMenuPluginOptions,
  // Bundle
  StarterKit,
  type StarterKitOptions,
} from './extensions/index.js';

export { DocumentNotes, type InsertDocumentNoteOptions, type DocumentNoteTarget } from './extensions/DocumentNotes.js';
export { DocumentNote } from './nodes/DocumentNote.js';
export { DocumentNoteReference } from './nodes/DocumentNoteReference.js';
export { getDocumentNoteTypes, getDocumentNotes, type DocumentNoteKind, type DocumentNoteIdentity, type DocumentNoteTypes, type DocumentNotesSnapshot, type DocumentNoteBodyRecord, type DocumentNoteReferenceRecord } from './utils/documentNotes.js';
export { annotateDocumentNotes } from './utils/documentNotesDOM.js';

export { defineBlock, type BlockViewProps, type BlockViewRenderer } from './helpers/defineBlock.js';
