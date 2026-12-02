export interface SlideSource {
  source: string;
  body: string;
  cls: string;
}

/** What `renderDeck` reads of a slide: the file it came from, its kind, its markup, and what goes to the speaker notes. */
export interface RenderedSlide {
  source: string;
  cls: string;
  html: string;
  notes?: string[];
  exempt?: string;
}

/** What `renderSlideBody` asks of a drawing source: the drawing of a fenced block's text, or null when the block is code. */
export interface DiagramRenderer {
  render(code: string, source: string, heading?: string): { html: string; absorbs: string[] } | null;
}

/** What `loadDiagramKit` returns: the renderer, and the stylesheet and the one function of behavior that `renderDeck` writes into the page. */
export interface DiagramKit extends DiagramRenderer {
  css: string;
  behavior: string;
  drawn: { flows: number; trees: number };
}

export interface RenderSlideBodyOptions {
  diagrams?: DiagramRenderer | null;
  source?: string;
  notes?: string[] | null;
  project?: boolean;
}

export declare const MAX_LISTING_LINES: number;
export declare const MAX_LISTING_WORDS: number;
export declare const SLIDE_WORD_LIMIT: number;

export declare function stripFrontmatter(raw: string): string;
export declare function splitScreens(body: string): string[];
export declare function paginateListing(body: string): string[];
export declare function loadSlideSources(slidesDir?: string): SlideSource[];
export declare function readWorkshopTitle(curriculumPath?: string): string;
export declare function renderSlideBody(
  highlighter: { codeToHtml(code: string, opts: { lang: string; theme?: string }): string },
  body: string,
  options?: RenderSlideBodyOptions,
): Promise<string>;
export declare function sentencesOf(text: string): string[];
export declare function referenceReason(source: string, body: string): string;
export declare function loadDiagramKit(options?: {
  kitDir?: string;
  specsPath?: string;
  deckPath?: string;
}): Promise<DiagramKit | null>;
export declare function renderDeck(options: {
  slides: RenderedSlide[];
  title: string;
  selfHosted: boolean;
  diagrams?: Pick<DiagramKit, 'css' | 'behavior'> | null;
}): string;
