/**
 * Block (default) or inline image element.
 *
 * Sources go through the core URL policy, which reads an address the way
 * browsers do: javascript:, vbscript:, file:, credentials in a web address
 * and hidden characters are refused, and data: URLs need `allowBase64` and an image
 * media type. Checked in parseHTML, renderHTML, the node view, the
 * `setImage` command and the input rule (defense in depth).
 */

import { Node, PluginKey, checkUrl, splitListForInsert, localizedLabel, localizeMessage, coreMessages } from '@domternal/core';
import { registerClipboardImageDestination } from '@domternal/core/clipboard';
import type { Editor, CommandSpec, ToolbarItem, FloatingMenuItem, I18nService } from '@domternal/core';
import { Plugin, NodeSelection } from '@domternal/pm/state';
import type { EditorState, Transaction } from '@domternal/pm/state';
import { InputRule } from '@domternal/pm/inputrules';
import type { Node as PmNode } from '@domternal/pm/model';
import type { EditorView } from '@domternal/pm/view';
import { imageMessages } from './messages.js';
import { imageFileInsertion } from './imageUploadPlugin.js';
import { createImagePopover } from './imagePopover.js';
import { addImageHandles } from './imageResize.js';
import { imageTransformBox, imageTransformStyles, normalizeImageTransform, parseImageTransform } from './imageTransform.js';
import type { ImageTransform } from './imageTransform.js';

/** Float values for image text wrapping. */
export type ImageFloat = 'none' | 'left' | 'right' | 'center';

/**
 * Where a picture sits in the measure, WITHOUT text beside it: the Notion
 * behaviour, and the one that survives a page format unchanged, since
 * alignment is a paragraph property in both Word and the PDF while wrapping
 * is a layout the two formats support to different depths.
 */
export type ImageAlign = 'none' | 'left' | 'center' | 'right';

/** Position an inline picture against the surrounding text. */
export type ImageVerticalAlign = 'top' | 'middle' | 'bottom' | 'baseline';

function isVerticalAlign(value: unknown): value is ImageVerticalAlign {
  return value === 'top' || value === 'middle' || value === 'bottom' || value === 'baseline';
}

function verticalStyle(value: ImageVerticalAlign): string {
  return value === 'top' || value === 'bottom' ? 'text-' + value : value;
}

/**
 * Which placement control the image bubble menu offers.
 *
 * The two are mutually exclusive on a node, and deliberately separate
 * attributes rather than one attribute rendered differently per preset: the
 * document has to record which of the two the author actually saw, or an
 * export (which reads attributes, not presets) cannot tell a wrapped picture
 * from an aligned one.
 */
export type ImagePlacement = 'float' | 'align';

/**
 * Typed options for the setImage command.
 * src is required - it makes no sense to insert an image without a source URL.
 */
export interface SetImageOptions {
  src: string;
  /**
   * Alternative text. An empty string marks a decorative image and renders as `alt=""`;
   * leave it out for an image that has no description yet.
   */
  alt?: string;
  title?: string;
  width?: string | number;
  height?: string | number;
  loading?: 'lazy' | 'eager';
  crossorigin?: 'anonymous' | 'use-credentials';
  float?: ImageFloat;
  align?: ImageAlign;
  /** Applies to inline images only. */
  verticalAlign?: ImageVerticalAlign;
  /** Center an inline image inside an explicit width and height in pixels. */
  imageFit?: 'contain' | 'cover';
  /** Crop, then mirror and rotate. Requires Image.configure({ enableTransforms: true }). */
  imageTransform?: ImageTransform | null;
}

/** Missing intrinsic dimensions are read from the selected, loaded image. */
export type SetImageTransformOptions = Omit<ImageTransform, 'naturalWidth' | 'naturalHeight'>
  & Partial<Pick<ImageTransform, 'naturalWidth' | 'naturalHeight'>>;

declare module '@domternal/core' {
  interface RawCommands {
    setImage: CommandSpec<[attributes: SetImageOptions]>;
    setImageFloat: CommandSpec<[float: ImageFloat]>;
    setImageAlign: CommandSpec<[align: ImageAlign]>;
    setImageVerticalAlign: CommandSpec<[alignment: ImageVerticalAlign]>;
    setImageTransform: CommandSpec<[transform: SetImageTransformOptions | null]>;
    deleteImage: CommandSpec;
  }
}

/**
 * The spelling of an image source to store, render and load, as the core URL
 * policy's image profile reads it: any scheme except the script schemes and
 * `file:`, relative and network-path sources, and `data:image/...` only with
 * `allowBase64`. `null` means no source, which `null` and `''` stand for, and
 * `undefined` a refused source.
 */
function imageSource(value: unknown, allowBase64: boolean): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const check = checkUrl(value, { protocols: 'any', allowRelative: true, allowNetworkPath: true, allowDataImages: allowBase64 });
  return check.status === 'allowed' ? check.url : undefined;
}

/**
 * Sources already judged, by the attributes object of the node that holds
 * them and by `allowBase64`. An unchanged node keeps its attributes object,
 * so rendering a document again, as getHTML does on every change, does not
 * judge a long data image again, and the cache lets go of a source when its
 * node goes.
 */
const judgedWithData = new WeakMap<object, string | null | undefined>();
const judgedWithoutData = new WeakMap<object, string | null | undefined>();

/** The source of an image node's attributes, as {@link imageSource} judges it. */
function nodeSource(attrs: Record<string, unknown>, allowBase64: boolean): string | null | undefined {
  const judged = allowBase64 ? judgedWithData : judgedWithoutData;
  if (judged.has(attrs)) return judged.get(attrs);
  const src = imageSource(attrs['src'], allowBase64);
  judged.set(attrs, src);
  return src;
}

/** Whether a source may be stored: no source, or one the URL policy allows. */
function isValidImageSrc(value: unknown, allowBase64: boolean): boolean {
  return imageSource(value, allowBase64) !== undefined;
}

/** Loads the source into the node view's image only when the policy allows it. */
function applySource(img: HTMLImageElement, attrs: Record<string, unknown>, allowBase64: boolean): void {
  const src = nodeSource(attrs, allowBase64);
  if (typeof src === 'string') {
    if (img.getAttribute('src') !== src) img.src = src;
  } else {
    img.removeAttribute('src');
  }
}

/**
 * Writes the stored alt text onto the node view's image as getHTML() writes it: an empty one
 * marks a decorative image and is written as alt="", and a missing one (null) removes the
 * attribute, so an image without a description never looks decorative.
 */
function applyAlt(img: HTMLImageElement, value: unknown): void {
  if (typeof value === 'string') {
    if (img.getAttribute('alt') !== value) img.setAttribute('alt', value);
  } else {
    img.removeAttribute('alt');
  }
}

/**
 * Reads a pixel dimension, accepting every spelling the
 * `width` attribute legally carries: a number from a fresh resize, a numeric
 * string after a getHTML/setContent round trip, and a px-suffixed string
 * from `setImage({ width: '300px' })` or pasted markup (the option type is
 * `string | number`).
 *
 * Interpolating the raw value produced "300pxpx" for that last spelling,
 * which CSSOM rejects outright, so the picture silently fell back to its
 * intrinsic size on screen while both export backends sized it at 300. Same
 * document, half the width on paper.
 */
function imagePixels(value: unknown): number {
  const px =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseFloat(/^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(value)?.[1] ?? '')
        : Number.NaN;
  return Number.isFinite(px) && px > 0 ? px : 0;
}

function applyWidth(img: HTMLElement, value: unknown): void {
  const px = imagePixels(value);
  img.style.width = px ? `${String(px)}px` : '';
}

function isImageFit(value: unknown): value is 'contain' | 'cover' {
  return value === 'contain' || value === 'cover';
}

/** Leave legacy width-only resizes alone, even when a stale height is still stored. */
function imageFitStyle(attrs: Record<string, unknown>): string {
  const fit = attrs['imageFit'];
  if (!isImageFit(fit) || (attrs['float'] ?? 'none') !== 'none' || (attrs['align'] ?? 'none') !== 'none') return '';
  const width = imagePixels(attrs['width']);
  const height = imagePixels(attrs['height']);
  if (width < 1 || height < 1 || width > 1_000_000 || height > 1_000_000) return '';
  return `width:${String(width)}px;max-width:100%;height:auto;aspect-ratio:${String(width)} / ${String(height)};object-fit:${fit};object-position:center;`;
}

/**
 * Places an image node at the selection of `tr`, as setImage does: not inside a code block, and a
 * block image in the label of a list or task item at the top level after the item, with an empty
 * paragraph after it, splitting the list around the item. Returns false when it places nothing,
 * 'list' when it placed the image after a list item, and true otherwise.
 */
function placeImage(state: EditorState, tr: Transaction, node: PmNode, inline: boolean): boolean | 'list' {
  if (tr.selection.$from.parent.type.spec.code) return false;
  // Block-level images belong at the top level, not nested inside the list item. The util splits
  // the parent list around the current item (an empty label is consumed). Inline images keep the
  // insert-at-cursor behavior.
  if (!inline) {
    const paragraphType = state.schema.nodes['paragraph'];
    const trailingParagraph = paragraphType?.create();
    const nodes = trailingParagraph ? [node, trailingParagraph] : [node];
    const listRange = splitListForInsert(state, tr);
    if (listRange) {
      tr.replaceWith(listRange.from, listRange.to, nodes);
      return 'list';
    }
  }
  tr.replaceSelectionWith(node);
  return true;
}

/** Reads a File as a base64 data URL. */
function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { resolve(reader.result as string); };
    reader.onerror = () => { reject(reader.error ?? new Error('FileReader error')); };
    reader.readAsDataURL(file);
  });
}

export interface ImageOptions {
  /**
   * Add the imageTransform schema attribute and enable crop, rotation and mirroring.
   * Leave disabled to retain the existing image JSON schema. Every collaborating
   * editor that uses transformed images must enable the same option.
   * @default false
   */
  enableTransforms?: boolean;
  /**
   * Whether images are inline (within paragraphs) or block-level (default: false)
   * When true, images can appear alongside text within a paragraph.
   */
  inline: boolean;
  /**
   * Allow base64 data:image/ URLs (default: true)
   * When false, only http:// and https:// URLs are allowed
   */
  allowBase64: boolean;
  HTMLAttributes: Record<string, unknown>;
  /**
   * Async function that uploads a file and returns the URL. Pasted, dropped
   * and chosen image files are stored through it. When null (default), they
   * are read as data URLs if `allowBase64` allows it, and not stored at all
   * otherwise. A handler that returns the URL itself, not a promise, is read
   * as `await` reads it.
   */
  uploadHandler: ((file: File) => Promise<string>) | null;
  /**
   * Allowed MIME types for upload.
   * @default ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'image/avif']
   */
  allowedMimeTypes: string[];
  /**
   * Maximum file size in bytes. 0 = unlimited.
   * @default 0
   */
  maxFileSize: number;
  /**
   * The most image files one paste, drop or file choice inserts: the first
   * ones of an accepted type and size, in the order they came; the others are
   * left out. Every file is read or uploaded at once, and without an
   * `uploadHandler` each is stored in the document as a data URL, so dropping a
   * folder of photos would otherwise add them all. 0 inserts every file.
   * Optional in the type, so an options object written in full for 1.2 still
   * compiles.
   * @default 10
   */
  maxFiles?: number;
  /**
   * Called when upload starts for a file. An error it throws is reported
   * through the editor's `error` event (context `Image.onUploadStart`) and
   * does not stop the upload.
   */
  onUploadStart: ((file: File) => void) | null;
  /**
   * Called when storing a file fails: an upload that rejects or throws, a file
   * that cannot be read, or a source setImage would refuse. Receives the error
   * and the file. It runs after the other images of the paste or drop are
   * placed; an error it throws is reported through the editor's `error` event
   * (context `Image.onUploadError`).
   */
  onUploadError: ((error: Error, file: File) => void) | null;
  /**
   * Which placement control the image bubble menu offers: `float`, where text
   * wraps around the picture, or `align`, where the picture only moves within
   * the measure and the text stays below it (the Notion behaviour).
   *
   * `null` (the default) follows the editor: the Notion preset offers align,
   * everything else offers float. Set explicitly to pin one regardless of
   * preset. Both attributes exist on the node either way, so a document
   * written under one setting keeps its layout when opened under the other.
   *
   * @default null
   */
  placement: ImagePlacement | null;
}

/** Bubble-menu placement controls; exactly one set is offered, see `placement`. */
const imageFloatItems = (i18n?: I18nService): ToolbarItem[] => {
  const group = localizeMessage(i18n, imageMessages.floatGroup);
  return [
  { type: 'button', name: 'imageFloatNone', command: 'setImageFloat', commandArgs: ['none'], icon: 'textIndent', ...localizedLabel(i18n, imageMessages.floatNone), group: 'image-float', groupLabel: group.text, groupLabelLanguage: group.language, priority: 100, isActive: { name: 'image', attributes: { float: 'none' } }, toolbar: false, bubbleMenu: 'image' },
  { type: 'button', name: 'imageFloatLeft', command: 'setImageFloat', commandArgs: ['left'], icon: 'textAlignLeft', ...localizedLabel(i18n, imageMessages.floatLeft), group: 'image-float', groupLabel: group.text, groupLabelLanguage: group.language, priority: 90, isActive: { name: 'image', attributes: { float: 'left' } }, toolbar: false, bubbleMenu: 'image' },
  { type: 'button', name: 'imageFloatCenter', command: 'setImageFloat', commandArgs: ['center'], icon: 'textAlignCenter', ...localizedLabel(i18n, imageMessages.floatCenter), group: 'image-float', groupLabel: group.text, groupLabelLanguage: group.language, priority: 80, isActive: { name: 'image', attributes: { float: 'center' } }, toolbar: false, bubbleMenu: 'image' },
  { type: 'button', name: 'imageFloatRight', command: 'setImageFloat', commandArgs: ['right'], icon: 'textAlignRight', ...localizedLabel(i18n, imageMessages.floatRight), group: 'image-float', groupLabel: group.text, groupLabelLanguage: group.language, priority: 70, isActive: { name: 'image', attributes: { float: 'right' } }, toolbar: false, bubbleMenu: 'image' },
  ];
};

const imageAlignItems = (i18n?: I18nService): ToolbarItem[] => {
  const group = localizeMessage(i18n, imageMessages.alignGroup);
  return [
  { type: 'button', name: 'imageAlignLeft', command: 'setImageAlign', commandArgs: ['left'], icon: 'textAlignLeft', ...localizedLabel(i18n, imageMessages.alignLeft), group: 'image-align', groupLabel: group.text, groupLabelLanguage: group.language, priority: 90, isActive: { name: 'image', attributes: { align: 'left' } }, toolbar: false, bubbleMenu: 'image' },
  { type: 'button', name: 'imageAlignCenter', command: 'setImageAlign', commandArgs: ['center'], icon: 'textAlignCenter', ...localizedLabel(i18n, imageMessages.alignCenter), group: 'image-align', groupLabel: group.text, groupLabelLanguage: group.language, priority: 80, isActive: { name: 'image', attributes: { align: 'center' } }, toolbar: false, bubbleMenu: 'image' },
  { type: 'button', name: 'imageAlignRight', command: 'setImageAlign', commandArgs: ['right'], icon: 'textAlignRight', ...localizedLabel(i18n, imageMessages.alignRight), group: 'image-align', groupLabel: group.text, groupLabelLanguage: group.language, priority: 70, isActive: { name: 'image', attributes: { align: 'right' } }, toolbar: false, bubbleMenu: 'image' },
  ];
};

export const Image = Node.create<ImageOptions>({
  name: 'image',
  group() {
    return this.options.inline ? 'inline' : 'block';
  },
  inline() {
    return this.options.inline;
  },
  draggable: true,
  atom: true,

  addOptions() {
    return {
      enableTransforms: false,
      inline: false,
      allowBase64: true,
      HTMLAttributes: {},
      uploadHandler: null,
      allowedMimeTypes: [
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
        'image/svg+xml',
        'image/avif',
      ],
      maxFileSize: 0,
      maxFiles: 10,
      onUploadStart: null,
      onUploadError: null,
      placement: null,
    };
  },

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          // A refused source is not stored; an allowed one in its cleaned spelling.
          return imageSource(element.getAttribute('src'), this.options.allowBase64) ?? null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['src']) return {};
          return { src: attributes['src'] as string };
        },
      },
      alt: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('alt'),
        renderHTML: (attributes: Record<string, unknown>) => {
          const alt = attributes['alt'];
          // An empty alt marks a decorative image, so it is written as alt=""; a missing one writes nothing.
          return typeof alt === 'string' ? { alt } : {};
        },
      },
      title: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('title'),
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['title']) return {};
          return { title: attributes['title'] as string };
        },
      },
      width: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('width'),
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['width']) return {};
          return { width: attributes['width'] as string };
        },
      },
      ...(this.options.enableTransforms === true ? {
        imageTransform: {
          default: null,
          parseHTML: (element: HTMLElement) => parseImageTransform(element.getAttribute('data-dm-image-transform')),
          renderHTML: (attributes: Record<string, unknown>) => {
            const transform = normalizeImageTransform(attributes['imageTransform']);
            return transform ? { 'data-dm-image-transform': JSON.stringify(transform) } : {};
          },
        },
      } : {}),
      height: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('height'),
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['height']) return {};
          return { height: attributes['height'] as string };
        },
      },
      loading: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('loading'),
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['loading']) return {};
          return { loading: attributes['loading'] as string };
        },
      },
      crossorigin: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('crossorigin'),
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['crossorigin']) return {};
          return { crossorigin: attributes['crossorigin'] as string };
        },
      },
      float: {
        default: 'none',
        parseHTML: (element: HTMLElement) => {
          if (parseImageTransform(element.getAttribute('data-dm-image-transform'))) {
            const stored = element.getAttribute('data-dm-image-float');
            if (stored === 'left' || stored === 'right' || stored === 'center') return stored;
          }
          const style = element.style;
          if (style.float === 'left') return 'left';
          if (style.float === 'right') return 'right';
          if (style.marginLeft === 'auto' && style.marginRight === 'auto') return 'center';
          const align = element.getAttribute('align');
          if (align === 'left') return 'left';
          if (align === 'right') return 'right';
          if (align === 'center' || (align === 'middle' && !this.options.inline)) return 'center';
          return 'none';
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const float = attributes['float'] as string;
          if (!float || float === 'none') return {};
          if (float === 'left') return { style: 'float: left; margin: 0 1em 1em 0;' };
          if (float === 'right') return { style: 'float: right; margin: 0 0 1em 1em;' };
          if (float === 'center') return { style: 'display: block; margin-left: auto; margin-right: auto;' };
          return {};
        },
      },
      ...(this.options.inline ? {
        imageFit: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute('data-dm-image-fit');
            return isImageFit(value) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const fit = attributes['imageFit'];
            return isImageFit(fit) ? { 'data-dm-image-fit': fit } : {};
          },
        },
        verticalAlign: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute('data-dm-image-vertical') ?? (element.style.verticalAlign || element.getAttribute('align'));
            if (value === 'text-top') return 'top';
            if (value === 'text-bottom') return 'bottom';
            return isVerticalAlign(value) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes['verticalAlign'];
            return isVerticalAlign(value)
              ? { 'data-dm-image-vertical': value, style: 'vertical-align: ' + verticalStyle(value) + ';' }
              : {};
          },
        },
      } : {}),
      align: {
        default: 'none',
        // Read from the data attribute alone, never from the style: the
        // centered form of the two is written with the same auto margins, and
        // a document that already carries `float: center` must keep meaning
        // that rather than acquire an alignment as well.
        parseHTML: (element: HTMLElement) => {
          const value = element.getAttribute('data-align');
          return value === 'left' || value === 'center' || value === 'right' ? value : 'none';
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const align = attributes['align'] as string;
          if (!align || align === 'none') return {};
          // The attribute is what parses back; the style is what makes the
          // same HTML land in the right place in a plain browser, with no
          // theme loaded. Never `float`, so no text comes up beside it.
          const margins =
            align === 'left'
              ? 'margin-right: auto;'
              : align === 'right'
                ? 'margin-left: auto;'
                : 'margin-left: auto; margin-right: auto;';
          return { 'data-align': align, style: `display: block; width: fit-content; ${margins}` };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const src = nodeSource(node.attrs, this.options.allowBase64);

    // Checked again for a source stored by JSON or a collaborator.
    const attrs: Record<string, unknown> = { ...this.options.HTMLAttributes, ...HTMLAttributes,
      ...(src === null ? {} : { src: src ?? '' }) };
    const transform = this.options.enableTransforms === true ? normalizeImageTransform(node.attrs['imageTransform']) : null;
    if (!transform) {
      const style = node.isInline ? imageFitStyle(node.attrs) : '';
      if (style) attrs['style'] = (typeof attrs['style'] === 'string' ? attrs['style'].replace(/;?\s*$/, ';') : '') + style;
      return ['img', attrs];
    }
    const styles = imageTransformStyles(transform);
    const box = imageTransformBox(transform);
    const value: unknown = node.attrs['width'];
    const width = typeof value === 'number' ? value
      : typeof value === 'string' && /^\s*\d+(?:\.\d+)?(?:px)?\s*$/.test(value) ? Number.parseFloat(value) : box.width;
    const size = Number.isFinite(width) && width > 0 ? Math.min(width, 1_000_000) : box.width;
    const placement = typeof attrs['style'] === 'string' ? attrs['style'] : '';
    return ['span', { 'data-dm-image-viewport': '', style: `${styles.viewport}${placement};width:${String(size)}px;` },
      ['span', { style: styles.crop },
        ['img', { ...attrs, 'data-dm-image-float': typeof node.attrs['float'] === 'string' ? node.attrs['float'] : 'none', style: styles.image }]]];
  },

  leafText(node) {
    return (node.attrs['alt'] as string | null) ?? '';
  },

  addInputRules() {
    const { nodeType, options } = this;
    if (!nodeType) return [];

    return [
      new InputRule(
        /(?:^|\s)(!\[(.+|:?)]\((\S+)(?:(?:\s+)["'\u201C\u201D\u2018\u2019]([^"'\u201C\u201D\u2018\u2019]+)["'\u201C\u201D\u2018\u2019])?\))$/,
        (state, match, start, end) => {
          const [fullMatch, wrapper, alt, src, title] = match;
          if (!src || !wrapper) return null;

          // The same check as every other entry, in markdown syntax too.
          const allowed = imageSource(src, options.allowBase64);
          if (typeof allowed !== 'string') return null;

          const { tr } = state;
          const attrs: Record<string, unknown> = {
            src: allowed,
            // An empty ![](src) is an image not yet described, as the Markdown parser reads it;
            // only content or a command marks an image decorative with an empty alt.
            alt: alt === undefined || alt === '' ? null : alt,
            title: title ?? null,
          };

          // Adjust start for leading whitespace before ![
          const offset = fullMatch.length - wrapper.length;
          const from = start + offset;

          tr.replaceWith(from, end, nodeType.create(attrs));
          return tr;
        }
      ),
    ];
  },

  addToolbarItems(): ToolbarItem[] {
    const i18n = this.editor?.i18n;
    const group = localizeMessage(i18n, coreMessages.groupInsert);
    const actionsGroup = localizeMessage(i18n, imageMessages.actionsGroup);
    return [
      // Main toolbar insert button
      {
        type: 'button',
        name: 'image',
        command: 'setImage',
        commandArgs: [{ src: '' }],
        icon: 'image',
        ...localizedLabel(i18n, imageMessages.insertToolbar),
        group: 'insert',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 150,
        emitEvent: 'insertImage',
      },
      // Bubble menu only: ONE placement control. The explicit `placement`
      // option wins; otherwise the editor preset decides (Notion places a
      // picture, classic wraps text around it). Offering both would ask the
      // author to choose between two things that look the same until the
      // text beside the picture is long enough to tell them apart.
      ...((this.options.placement ?? (this.editor?.preset === 'notion' ? 'align' : 'float')) === 'align'
        ? imageAlignItems(i18n)
        : imageFloatItems(i18n)),
      // Bubble menu only: edit alt text. Highlights as active when the selected
      // image already has a non-empty alt (resolveActive passes the real editor).
      {
        type: 'button', name: 'editImage', command: 'setImage', commandArgs: [{ src: '' }],
        icon: 'textAa', ...localizedLabel(i18n, imageMessages.editAlt), group: 'image-actions', groupLabel: actionsGroup.text, groupLabelLanguage: actionsGroup.language, priority: 60,
        toolbar: false, bubbleMenu: 'image', emitEvent: 'editImage',
        isActiveFn: (editor) => {
          // A selected image is a NodeSelection, so read its node directly. The
          // editor here is the real instance; getAttributes walks $from's
          // ancestors and would miss the selected atom.
          const sel = (editor as unknown as {
            state: { selection: { node?: { type: { name: string }; attrs: Record<string, unknown> } } };
          }).state.selection;
          return Boolean(sel.node?.type.name === 'image' && sel.node.attrs['alt']);
        },
      },
      // Bubble menu only: delete
      { type: 'button', name: 'deleteImage', command: 'deleteImage', icon: 'trash', ...localizedLabel(i18n, imageMessages.delete), group: 'image-actions', groupLabel: actionsGroup.text, groupLabelLanguage: actionsGroup.language, priority: 50, toolbar: false, bubbleMenu: 'image' },
    ];
  },

  addFloatingMenuItems(): FloatingMenuItem[] {
    const i18n = this.editor?.i18n;
    const description = localizeMessage(i18n, imageMessages.description);
    const group = localizeMessage(i18n, coreMessages.groupMedia);
    return [
      {
        name: 'image',
        ...localizedLabel(i18n, imageMessages.insert),
        description: description.text, descriptionLanguage: description.language,
        icon: 'image',
        group: 'Media',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 200,
        keywords: [...(i18n?.getSearchAliases(imageMessages.insert) ?? ['image', 'picture', 'photo', 'img'])],
        // Open the image URL popover. Matches the toolbar's `emitEvent` flow:
        // subscribers listen for `insertImage` to mount the popover UI.
        command: (editor) => {
          (editor as unknown as { emit: (event: string, payload: unknown) => void }).emit(
            'insertImage',
            {},
          );
        },
      },
    ];
  },

  addNodeView() {
    // Read live, as parsing does, so a changed option applies to the next update.
    const allowBase64 = (): boolean => this.options.allowBase64;
    return (node: PmNode, view: EditorView, getPos: () => number | undefined) => {
      const dom = document.createElement('div');
      dom.className = 'dm-image-resizable';
      dom.draggable = true;

      const applyPlacement = (float: unknown, align: unknown, vertical: unknown): void => {
        if (typeof float === 'string' && float !== '' && float !== 'none') {
          dom.setAttribute('data-float', float);
        } else {
          dom.removeAttribute('data-float');
        }
        if (typeof align === 'string' && align !== '' && align !== 'none') {
          dom.setAttribute('data-align', align);
        } else {
          dom.removeAttribute('data-align');
        }
        const inline = node.isInline && isVerticalAlign(vertical) && !dom.hasAttribute('data-align') && !dom.hasAttribute('data-float');
        dom.style.display = inline ? 'inline-block' : '';
        dom.style.marginBlock = inline ? '0' : '';
        dom.style.verticalAlign = inline ? verticalStyle(vertical) : '';
      };
      applyPlacement(node.attrs['float'], node.attrs['align'], node.attrs['verticalAlign']);

      const img = document.createElement('img');
      applySource(img, node.attrs, allowBase64());
      applyAlt(img, node.attrs['alt']);
      if (node.attrs['title']) img.title = node.attrs['title'] as string;
      let viewport: HTMLSpanElement | undefined;
      let crop: HTMLSpanElement | undefined;
      let geometryKey: string | undefined;
      const applyGeometry = (attrs: Record<string, unknown>): void => {
        const transform = this.options.enableTransforms === true ? normalizeImageTransform(attrs['imageTransform']) : null;
        const fit = node.isInline && !transform ? imageFitStyle(attrs) : '';
        const key = JSON.stringify([transform ?? null, fit, typeof attrs['width'] === 'string' || typeof attrs['width'] === 'number' ? attrs['width'] : null]);
        if (key === geometryKey) return;
        geometryKey = key;
        if (!transform) {
          img.style.cssText = fit;
          if (!fit) applyWidth(img, attrs['width']);
          dom.insertBefore(img, dom.firstChild);
          viewport?.remove();
          viewport = undefined;
          crop = undefined;
          return;
        }
        const styles = imageTransformStyles(transform);
        viewport ??= document.createElement('span');
        crop ??= document.createElement('span');
        viewport.dataset['dmImageViewport'] = '';
        viewport.style.cssText = styles.viewport;
        const storedWidth: unknown = attrs['width'];
        const parsedWidth = typeof storedWidth === 'string'
          ? Number.parseFloat(/^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(storedWidth)?.[1] ?? '') : storedWidth;
        const width = typeof parsedWidth === 'number' && Number.isFinite(parsedWidth) ? Math.min(parsedWidth, 1_000_000) : null;
        applyWidth(viewport, width);
        if (!viewport.style.width) applyWidth(viewport, imageTransformBox(transform).width);
        crop.style.cssText = styles.crop;
        img.style.cssText = styles.image;
        crop.appendChild(img);
        viewport.appendChild(crop);
        dom.insertBefore(viewport, dom.firstChild);
      };
      applyGeometry(node.attrs);

      // Click-to-select: floated images confuse ProseMirror's posAtCoords,
      // so we explicitly create a NodeSelection on mousedown.
      dom.addEventListener('mousedown', (e) => {
        if ((e.target as HTMLElement).closest('.dm-image-handle')) return;
        const pos = getPos();
        if (pos === undefined) return;
        const { selection } = view.state;
        // Already selected → let default (drag) proceed
        if (selection instanceof NodeSelection && selection.from === pos) {
          if (viewport) view.focus();
          return;
        }
        e.preventDefault();
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
        view.focus();
      });

      const handles = addImageHandles(this.editor as unknown as Editor, view, dom, () => viewport ?? img, getPos);

      return {
        dom,
        destroy: handles.destroy,
        // Our mousedown selects the image. Do not start ProseMirror's
        // coordinate-based click handling on the transformed crop wrapper.
        // Native dragstart still reaches ProseMirror with that NodeSelection.
        stopEvent(event: Event) {
          return viewport !== undefined && event.type === 'mousedown';
        },
        update(updatedNode: PmNode) {
          if (updatedNode.type.name !== 'image') return false;
          if (updatedNode !== node) handles.cancel();
          applySource(img, updatedNode.attrs, allowBase64());
          applyAlt(img, updatedNode.attrs['alt']);
          // A null title would be written as the literal string "null".
          img.title = (updatedNode.attrs['title'] as string | null) ?? '';
          applyGeometry(updatedNode.attrs);
          applyPlacement(updatedNode.attrs['float'], updatedNode.attrs['align'], updatedNode.attrs['verticalAlign']);
          node = updatedNode;
          handles.update();
          return true;
        },
        selectNode() {
          dom.classList.add('ProseMirror-selectednode');
          handles.select();
        },
        deselectNode() {
          dom.classList.remove('ProseMirror-selectednode');
          handles.deselect();
        },
      };
    };
  },

  addCommands() {
    return {
      setImage:
        (attributes: SetImageOptions) =>
        ({ state, tr, dispatch }) => {
          // Do not report success after dropping geometry from a schema that cannot retain it.
          if (attributes.imageTransform !== undefined && this.options.enableTransforms !== true) return false;
          if (attributes.verticalAlign !== undefined && (!this.nodeType?.isInline || !isVerticalAlign(attributes.verticalAlign))) return false;
          if (attributes.imageFit !== undefined && (!this.nodeType?.isInline || !imageFitStyle({ ...attributes }))) return false;
          // The same check as every other entry; an allowed source is stored cleaned.
          const src = imageSource(attributes.src, this.options.allowBase64);
          if (src === undefined) {
            return false;
          }

          if (!this.nodeType) return false;

          // Refuse insertion inside code blocks
          if (tr.selection.$from.parent.type.spec.code) return false;

          const imageTransform = normalizeImageTransform(attributes.imageTransform);
          if (imageTransform === undefined) return false;
          const node = this.nodeType.create({ ...attributes, src: src ?? attributes.src,
            ...(this.options.enableTransforms === true ? { imageTransform } : {}) });
          if (!dispatch) return true;
          // A chosen file's image goes through the same placement, see placeImage.
          if (placeImage(state, tr, node, this.options.inline) === 'list') tr.scrollIntoView();
          dispatch(tr);
          return true;
        },

      setImageVerticalAlign:
        (alignment: ImageVerticalAlign) =>
        ({ tr, dispatch }) => {
          const { selection } = tr;
          if (!(selection instanceof NodeSelection) || selection.node.type !== this.nodeType ||
            !selection.node.isInline || !isVerticalAlign(alignment)) return false;
          if (dispatch) {
            // Return a floated or horizontally placed picture to the text line.
            const { attrs } = selection.node;
            if (attrs['float'] !== 'none') tr.setNodeAttribute(selection.from, 'float', 'none');
            if (attrs['align'] !== 'none') tr.setNodeAttribute(selection.from, 'align', 'none');
            if (attrs['verticalAlign'] !== alignment) tr.setNodeAttribute(selection.from, 'verticalAlign', alignment);
            dispatch(tr);
          }
          return true;
        },

      setImageTransform:
        (transform: SetImageTransformOptions | null) =>
        ({ editor, tr, dispatch }) => {
          if (this.options.enableTransforms !== true) return false;
          const { selection } = tr;
          if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return false;
          const node = selection.node;
          let imageTransform: ReturnType<typeof normalizeImageTransform> = null;
          if (transform !== null) {
            if (typeof transform !== 'object' || Array.isArray(transform)) return false;
            const current = normalizeImageTransform(node.attrs['imageTransform']);
            const dom = (editor.view as EditorView).nodeDOM(selection.from);
            const img = dom instanceof HTMLElement ? (dom instanceof HTMLImageElement ? dom : dom.querySelector('img')) : null;
            imageTransform = normalizeImageTransform({ ...transform,
              naturalWidth: transform.naturalWidth ?? current?.naturalWidth ?? img?.naturalWidth,
              naturalHeight: transform.naturalHeight ?? current?.naturalHeight ?? img?.naturalHeight });
            if (imageTransform === undefined) return false;
          }
          if (dispatch) {
            tr.setNodeMarkup(selection.from, undefined, { ...node.attrs, imageTransform });
            dispatch(tr);
          }
          return true;
        },

      deleteImage:
        () =>
        ({ tr, dispatch }) => {
          if (!(tr.selection instanceof NodeSelection) || tr.selection.node.type !== this.nodeType) return false;
          if (dispatch) {
            tr.deleteSelection();
            dispatch(tr);
          }
          return true;
        },

      setImageFloat:
        (float: ImageFloat) =>
        ({ tr, state, dispatch }) => {
          if (!['none', 'left', 'right', 'center'].includes(float)) return false;

          const { selection } = state;
          const node = state.doc.nodeAt(selection.from);
          if (node?.type.name !== 'image') return false;

          if (dispatch) {
            tr.setNodeMarkup(selection.from, undefined, {
              ...node.attrs,
              float,
              // The two placements are one choice, so the other is cleared
              // here rather than left behind: a node carrying both would look
              // like whichever the stylesheet happens to apply last, and
              // would export as whichever the serializer reads first.
              align: 'none',
            });
            dispatch(tr);
          }
          return true;
        },

      setImageAlign:
        (align: ImageAlign) =>
        ({ tr, state, dispatch }) => {
          if (!['none', 'left', 'center', 'right'].includes(align)) return false;

          const { selection } = state;
          const node = state.doc.nodeAt(selection.from);
          if (node?.type.name !== 'image') return false;

          if (dispatch) {
            tr.setNodeMarkup(selection.from, undefined, {
              ...node.attrs,
              align,
              float: 'none',
            });
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const plugins: Plugin[] = [];
    const editor = this.editor as unknown as Editor;
    const nodeType = this.nodeType;
    const options = this.options;
    const storage = this.storage as Record<string, unknown>;
    const live = (): ImageOptions => this.options;
    // One path for pasted, dropped and chosen files: an uploadHandler stores them, otherwise
    // they are read as data URLs when allowBase64 allows it, and without either nothing is stored.
    const files = nodeType ? imageFileInsertion({
      i18n: editor.i18n,
      nodeType,
      store: () => {
        const { uploadHandler, allowBase64 } = live();
        return uploadHandler ?? (allowBase64 ? readFileAsDataURL : null);
      },
      accepts: file => {
        const { allowedMimeTypes, maxFileSize } = live();
        return allowedMimeTypes.includes(file.type) && (maxFileSize <= 0 || file.size <= maxFileSize);
      },
      maxFiles: () => live().maxFiles ?? 10,
      allowsSource: src => isValidImageSrc(src, live().allowBase64),
      onUploadStart: () => (live().uploadHandler ? live().onUploadStart : null),
      onUploadError: () => live().onUploadError,
      // An application callback that throws is reported like an extension hook, through the editor's error event.
      reportError: (error, context) => { editor.emit('error', { editor, error, context }); },
      // A chosen file's image goes where setImage places the image of an address.
      placeAsCommand: (state, tr, node) => placeImage(state, tr, node, live().inline) !== false,
    }) : undefined;

    // Image popover + drag overlay + paste/drop plugin
    if (nodeType && files) {
      plugins.push(new Plugin({
        key: new PluginKey('imageClipboardDestination'),
        view: view => ({
          destroy: registerClipboardImageDestination(view, () => {
            const liveOptions = this.options;
            return {
              nodeTypeName: nodeType.name,
              sourceAttribute: 'src',
              inline: nodeType.isInline,
              allowEmbedded: liveOptions.allowBase64,
              allowedMimeTypes: liveOptions.allowedMimeTypes,
              maxFileBytes: liveOptions.maxFileSize === 0 ? Number.MAX_SAFE_INTEGER : liveOptions.maxFileSize,
              policyVersion: 'builtin:1',
            };
          // Core hands over a paste's image files when they are the paste, for PasteCleanup and Link too.
          }, insertion => files.insert(view, insertion.files,
            insertion.position === undefined ? { at: 'selection' } : { at: 'position', pos: insertion.position }, insertion.alt)),
        }),
      }));

      plugins.push(createImagePopover(editor, nodeType, files, options, storage,
        src => isValidImageSrc(src, live().allowBase64)));
    }

    // Placeholders of pasted, dropped and chosen files.
    if (files) plugins.push(files.plugin);

    return plugins;
  },
});
