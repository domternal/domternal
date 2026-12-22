import { DEMO_I18N, type DemoLanguage } from './demo-i18n.js';
import { EditorDemo } from './EditorDemo.js';
import type { NotionDemo } from './NotionDemo.js';
import { MultiEditorDemo } from './MultiEditorDemo.js';
import { TabIndentDemo } from './TabIndentDemo.js';
import { demoPasteFormatting } from './demo-paste-cleanup.js';

type Mode = 'default' | 'custom' | 'notion' | 'notion-scrollable' | 'multi' | 'tab';

/** Modes that share a single persistent EditorDemo (toolbar layout swap only). */
function isPlainMode(mode: Mode): boolean {
  return mode === 'default' || mode === 'custom';
}

/**
 * Top-level demo router. Manages mode state (default / custom / notion),
 * theme toggle, and delegates rendering to the appropriate demo class.
 * Destroys + recreates the active demo on mode switch.
 */
export class App {
  #language: DemoLanguage = 'en';
  #host: HTMLElement;
  #mode: Mode = 'default';
  #isDark = false;

  #editorDemo: EditorDemo | null = null;
  #notionDemo: NotionDemo | null = null;
  #multiDemo: MultiEditorDemo | null = null;
  #tabDemo: TabIndentDemo | null = null;

  #modeButtons = new Map<Mode, HTMLButtonElement>();
  #themeToggleBtn: HTMLButtonElement | null = null;
  #demoMount: HTMLElement;

  constructor(host: HTMLElement) {
    this.#host = host;
    // `#renderShell` returns the mount point so we don't need to query for
    // it via `querySelector` (which would force a non-null assertion).
    this.#demoMount = this.#renderShell();
    this.#mountCurrentMode();
  }

  #renderShell(): HTMLElement {
    // .demo wrapper
    const demo = document.createElement('div');
    demo.className = 'demo';

    // <h1>Title + theme toggle</h1>
    const h1 = document.createElement('h1');
    h1.textContent = 'Domternal Vanilla Demo';
    const themeBtn = document.createElement('button');
    themeBtn.className = 'theme-toggle';
    themeBtn.textContent = '🌙';
    themeBtn.title = 'Switch to dark';
    themeBtn.addEventListener('click', () => { this.#toggleTheme(); });
    h1.appendChild(themeBtn);
    this.#themeToggleBtn = themeBtn;
    const languageSelect = document.createElement('select');
    languageSelect.className = 'language-select';
    languageSelect.setAttribute('aria-label', 'Editor language');
    languageSelect.dataset.testid = 'demo-language';
    for (const [value, label] of [['en', 'English'], ['de', 'Deutsch']] as const) {
      const option = document.createElement('option');
      option.value = value;
      option.lang = value;
      option.textContent = label;
      languageSelect.appendChild(option);
    }
    languageSelect.value = this.#language;
    languageSelect.addEventListener('change', () => { this.#setLanguage(languageSelect.value); });
    h1.appendChild(languageSelect);

    demo.appendChild(h1);

    // Mode toggle
    const modeToggle = document.createElement('div');
    modeToggle.className = 'toolbar-mode-toggle';

    const modes: { id: Mode; label: string }[] = [
      { id: 'default', label: 'Default toolbar' },
      { id: 'custom', label: 'Custom layout' },
      { id: 'notion', label: 'Notion style' },
      { id: 'notion-scrollable', label: 'Notion scrollable' },
      { id: 'multi', label: 'Multiple editors' },
      { id: 'tab', label: 'Tab + lists' },
    ];

    for (const m of modes) {
      const btn = document.createElement('button');
      btn.textContent = m.label;
      btn.dataset.testid = `mode-${m.id}`;
      if (this.#mode === m.id) btn.classList.add('active');
      btn.addEventListener('click', () => { this.#setMode(m.id); });
      modeToggle.appendChild(btn);
      this.#modeButtons.set(m.id, btn);
    }
    demo.appendChild(modeToggle);
    if (demoPasteFormatting !== undefined) demo.appendChild(demoPasteFormatting.element);

    // Demo mount point - replaced on mode switch
    const mount = document.createElement('div');
    mount.className = 'app-demo-mount';
    demo.appendChild(mount);

    this.#host.appendChild(demo);
    return mount;
  }

  #setLanguage(value: string): void {
    if (value !== 'en' && value !== 'de') return;
    this.#language = value;
    const i18n = DEMO_I18N[value];
    this.#editorDemo?.setI18n(i18n);
    this.#notionDemo?.setI18n(i18n);
    this.#multiDemo?.setI18n(i18n);
    this.#tabDemo?.setI18n(i18n);
  }

  #setMode(mode: Mode): void {
    if (mode === this.#mode) return;
    const prev = this.#mode;
    this.#mode = mode;
    if (demoPasteFormatting !== undefined) demoPasteFormatting.element.hidden = mode === 'tab';

    // Preserve editor state on default ↔ custom toggle: only swap the
    // toolbar's layout, do NOT destroy + recreate the editor. Matches
    // the React demo's conditional render behaviour (same component
    // instance, prop change). Every other transition (notion, multi)
    // tears down the active demo and mounts the new one.
    if (isPlainMode(prev) && isPlainMode(mode) && this.#editorDemo) {
      this.#editorDemo.setUseLayout(mode === 'custom');
    } else {
      this.#destroyCurrentDemo();
      this.#mountCurrentMode();
    }

    for (const [id, btn] of this.#modeButtons) {
      btn.classList.toggle('active', id === mode);
    }
  }

  #mountCurrentMode(): void {
    this.#demoMount.replaceChildren();

    if (this.#mode === 'notion' || this.#mode === 'notion-scrollable') {
      void this.#loadNotion(this.#mode === 'notion-scrollable');
      return;
    }

    if (this.#mode === 'multi') {
      const multiWrapper = document.createElement('div');
      multiWrapper.className = 'app-multi-editor-demo-mount';
      this.#demoMount.appendChild(multiWrapper);
      this.#multiDemo = new MultiEditorDemo(multiWrapper, DEMO_I18N[this.#language]);
      return;
    }

    if (this.#mode === 'tab') {
      const tabWrapper = document.createElement('div');
      tabWrapper.className = 'app-tab-indent-demo-mount';
      this.#demoMount.appendChild(tabWrapper);
      this.#tabDemo = new TabIndentDemo(tabWrapper, DEMO_I18N[this.#language]);
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'app-editor-demo';
    this.#demoMount.appendChild(wrapper);
    this.#editorDemo = new EditorDemo(wrapper, {
      useLayout: this.#mode === 'custom',
      i18n: DEMO_I18N[this.#language],
    });
  }

  async #loadNotion(scrollable: boolean): Promise<void> {
    const loading = document.createElement('p');
    loading.setAttribute('role', 'status');
    loading.textContent = 'Loading the Notion demo...';
    this.#demoMount.appendChild(loading);
    const module = await import('./NotionDemo.js').catch(() => {
      loading.textContent = 'Could not load the Notion demo. Reload the page to retry.';
      return null;
    });
    // A fast mode switch removes this request's placeholder, even when
    // the user switches back to the same mode before the import resolves.
    if (!module || !loading.parentElement) return;
    loading.remove();
    this.#notionDemo = new module.NotionDemo(this.#demoMount, {
      scrollable, i18n: DEMO_I18N[this.#language],
    });
  }

  #destroyCurrentDemo(): void {
    this.#editorDemo?.destroy();
    this.#editorDemo = null;
    this.#notionDemo?.destroy();
    this.#notionDemo = null;
    this.#multiDemo?.destroy();
    this.#multiDemo = null;
    this.#tabDemo?.destroy();
    this.#tabDemo = null;
  }

  #toggleTheme(): void {
    this.#isDark = !this.#isDark;
    document.body.classList.toggle('dm-theme-dark');
    if (this.#themeToggleBtn) {
      this.#themeToggleBtn.textContent = this.#isDark ? '☀️' : '🌙';
      this.#themeToggleBtn.title = this.#isDark
        ? 'Switch to light'
        : 'Switch to dark';
    }
  }
}
