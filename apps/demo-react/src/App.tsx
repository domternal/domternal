import { lazy, Suspense, useState, type ReactNode } from 'react';
import { DEMO_I18N, type DemoLanguage } from './demo-i18n.js';
import { DemoI18nContext } from './demo-language.js';
import { EditorDemo } from './EditorDemo.js';
import { MultiEditorDemo } from './MultiEditorDemo.js';
import { TabIndentDemo } from './TabIndentDemo.js';
import { NodeViewDemo } from './NodeViewDemo.js';
import { CompoundDemo } from './CompoundDemo.js';

type Mode = 'default' | 'custom' | 'nodeview' | 'compound' | 'notion' | 'notion-scrollable' | 'multi' | 'tab';

const NotionDemo = lazy(async () => ({ default: (await import('./NotionDemo.js')).NotionDemo }));

export function App(): ReactNode {
  const [isDark, setIsDark] = useState(false);
  const [language, setLanguage] = useState<DemoLanguage>('en');
  const [mode, setMode] = useState<Mode>('default');

  const toggleTheme = (): void => {
    setIsDark((v) => !v);
    document.body.classList.toggle('dm-theme-dark');
  };

  const isNotion = mode === 'notion' || mode === 'notion-scrollable';

  return (
    <DemoI18nContext.Provider value={DEMO_I18N[language]}>
      <div className="demo">
        <h1>
          Domternal React Demo
          <button className="theme-toggle" onClick={toggleTheme} title={isDark ? 'Switch to light' : 'Switch to dark'}>
            {isDark ? '☀️' : '🌙'}
          </button>
          <select
            className="language-select"
            aria-label="Editor language"
            data-testid="demo-language"
            value={language}
            onChange={(event) => { setLanguage(event.target.value === 'de' ? 'de' : 'en'); }}
          >
            <option value="en" lang="en">English</option>
            <option value="de" lang="de">Deutsch</option>
          </select>
        </h1>

        <div className="toolbar-mode-toggle">
          <button data-testid="mode-default" className={mode === 'default' ? 'active' : ''} onClick={() => { setMode('default'); }}>
            Default toolbar
          </button>
          <button data-testid="mode-custom" className={mode === 'custom' ? 'active' : ''} onClick={() => { setMode('custom'); }}>
            Custom layout
          </button>
          <button data-testid="mode-nodeview" className={mode === 'nodeview' ? 'active' : ''} onClick={() => { setMode('nodeview'); }}>
            NodeView
          </button>
          <button data-testid="mode-compound" className={mode === 'compound' ? 'active' : ''} onClick={() => { setMode('compound'); }}>
            Compound
          </button>
          <button data-testid="mode-notion" className={mode === 'notion' ? 'active' : ''} onClick={() => { setMode('notion'); }}>
            Notion style
          </button>
          <button data-testid="mode-notion-scrollable" className={mode === 'notion-scrollable' ? 'active' : ''} onClick={() => { setMode('notion-scrollable'); }}>
            Notion scrollable
          </button>
          <button data-testid="mode-multi" className={mode === 'multi' ? 'active' : ''} onClick={() => { setMode('multi'); }}>
            Multiple editors
          </button>
          <button data-testid="mode-tab" className={mode === 'tab' ? 'active' : ''} onClick={() => { setMode('tab'); }}>
            Tab + lists
          </button>
        </div>

        {isNotion ? (
          <Suspense fallback={<p role="status">Loading the Notion demo...</p>}>
            <NotionDemo key={mode} scrollable={mode === 'notion-scrollable'} />
          </Suspense>
        ) : mode === 'multi' ? (
          <MultiEditorDemo />
        ) : mode === 'tab' ? (
          <TabIndentDemo />
        ) : mode === 'nodeview' ? (
          <NodeViewDemo />
        ) : mode === 'compound' ? (
          <CompoundDemo />
        ) : (
          <div className="app-editor-demo">
            <EditorDemo useLayout={mode === 'custom'} />
          </div>
        )}
      </div>
    </DemoI18nContext.Provider>
  );
}
