import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/features/register.all';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { conf, language } from 'monaco-editor/languages/definitions/typescript/typescript';
import { tslNames } from './tsl.ts';
import { allWords } from './words.ts';
import { KEYWORDS } from './wgsl.ts';

/** Monaco with one language: TypeScript that knows the shaders inside of its template strings. */
export { monaco };
export const LANGUAGE = 'genesis';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

const names = (kind: string): string[] => allWords().filter((w) => w.kind === kind).map((w) => w.name.replace('@', '')), base = language as monaco.languages.IMonarchLanguage;
monaco.languages.register({ id: LANGUAGE });
monaco.languages.setLanguageConfiguration(LANGUAGE, conf);
monaco.languages.setMonarchTokensProvider(LANGUAGE, {
  ...base, wgslKeys: [...KEYWORDS], wgslCalls: names('function'), wgslTypes: names('type'),
  tokenizer: {
    ...base.tokenizer,
    common: [[/(\/\*\s*wgsl\s*\*\/)(\s*)(`)/, ['comment', '', { token: 'string', next: '@shader' }]], ...(base.tokenizer.common as monaco.languages.IMonarchLanguageRule[])],
    shader: [
      [/`/, 'string', '@pop'],
      [/\$\{/, { token: 'delimiter.bracket', next: '@bracketCounting' }],
      [/\/\/((?!`|\$\{).)*/, 'comment'], [/\/\*/, 'comment', '@shaderComment'],
      [/@[a-z_]\w*/, 'attribute.wgsl'],
      [/(\.)([a-zA-Z_]\w*)/, ['delimiter', 'identifier']],
      [/[a-zA-Z_]\w*/, { cases: { '@wgslKeys': 'keyword', '@wgslTypes': 'type.wgsl', '@wgslCalls': 'known.wgsl', '@default': 'identifier' } }],
      [/0[xX][0-9a-fA-F]+[iu]?|(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?[fhiu]?/, 'number'],
      [/[{}()[\]]/, '@brackets'], [/[-+*/%<>=!&|^~,;:.]/, 'delimiter'], [/\s+/, ''], [/./, ''],
    ],
    shaderComment: [[/\*\//, 'comment', '@pop'], [/`/, { token: '@rematch', next: '@pop' }], [/./, 'comment']],
  },
} as monaco.languages.IMonarchLanguage);

/** A sketch is JavaScript whose words come from TSL. */
export const TSL = 'tsl', WGSL = 'wgsl-result';
monaco.languages.register({ id: TSL });
monaco.languages.setLanguageConfiguration(TSL, conf);
monaco.languages.setMonarchTokensProvider(TSL, { ...base, tslNames: tslNames().filter((n) => n !== 'shape'), tokenizer: { ...base.tokenizer, common: [[/[a-zA-Z_$][\w$]*/, { cases: { '@tslNames': 'known.wgsl', '@keywords': 'keyword', '@default': 'identifier' } }], ...(base.tokenizer.common as monaco.languages.IMonarchLanguageRule[])] } } as monaco.languages.IMonarchLanguage);
/** The shader that a sketch became. It is only read. */
monaco.languages.register({ id: WGSL });
monaco.languages.setMonarchTokensProvider(WGSL, {
  defaultToken: '', brackets: base.brackets, wgslKeys: [...KEYWORDS], wgslCalls: names('function'), wgslTypes: names('type'),
  tokenizer: { root: [[/\/\/.*/, 'comment'], [/@[a-z_]\w*/, 'attribute.wgsl'], [/(\.)([a-zA-Z_]\w*)/, ['delimiter', 'identifier']], [/[a-zA-Z_]\w*/, { cases: { '@wgslKeys': 'keyword', '@wgslTypes': 'type.wgsl', '@wgslCalls': 'known.wgsl', '@default': 'identifier' } }], [/(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?[fhiu]?/, 'number'], [/[{}()[\]]/, '@brackets'], [/[-+*/%<>=!&|^~,;:.]/, 'delimiter']] },
} as monaco.languages.IMonarchLanguage);

// The same greys as the rest of the studio, so the eye judges colour in the picture and nowhere else.
monaco.editor.defineTheme('genesis', {
  base: 'vs-dark', inherit: false,
  rules: [
    { token: '', foreground: 'dedede' }, { token: 'comment', foreground: '7d7d7d', fontStyle: 'italic' }, { token: 'keyword', foreground: 'ffffff', fontStyle: 'bold' }, { token: 'string', foreground: 'a9a9a9' }, { token: 'regexp', foreground: 'a9a9a9' },
    { token: 'number', foreground: 'ffffff' }, { token: 'type', foreground: 'bcbcbc' }, { token: 'known.wgsl', foreground: 'ffffff' }, { token: 'attribute.wgsl', foreground: 'bcbcbc' }, { token: 'delimiter', foreground: '9a9a9a' }, { token: 'delimiter.bracket', foreground: 'b4b4b4' },
  ],
  colors: {
    'editor.background': '#1d1d1d', 'editor.foreground': '#dedede', 'editorLineNumber.foreground': '#6a6a6a', 'editorLineNumber.activeForeground': '#cfcfcf', 'editor.lineHighlightBackground': '#262626', 'editor.lineHighlightBorder': '#00000000', 'editorCursor.foreground': '#ffffff',
    'editor.selectionBackground': '#4a4a4a', 'editor.inactiveSelectionBackground': '#3a3a3a', 'editor.wordHighlightBackground': '#3c3c3c', 'editor.wordHighlightStrongBackground': '#464646', 'editor.selectionHighlightBackground': '#3c3c3c', 'editor.findMatchBackground': '#6a6a6a', 'editor.findMatchHighlightBackground': '#4d4d4d', 'editor.hoverHighlightBackground': '#363636',
    'editorBracketMatch.background': '#555555', 'editorBracketMatch.border': '#00000000', 'editorIndentGuide.background1': '#2a2a2a', 'editorIndentGuide.activeBackground1': '#444444', 'editorBracketHighlight.foreground1': '#b4b4b4', 'editorBracketHighlight.foreground2': '#b4b4b4', 'editorBracketHighlight.foreground3': '#b4b4b4', 'editorBracketHighlight.unexpectedBracket.foreground': '#ffb35c',
    'editorError.foreground': '#ffb35c', 'editorWarning.foreground': '#a6a6a6', 'editorInfo.foreground': '#8a8a8a', 'editorOverviewRuler.errorForeground': '#ffb35c', 'editorOverviewRuler.warningForeground': '#8a8a8a', 'editorOverviewRuler.border': '#00000000', 'editorMarkerNavigationError.background': '#ffb35c', 'editorLightBulb.foreground': '#ececec', 'editorLightBulbAutoFix.foreground': '#ececec',
    'editorWidget.background': '#2f2f2f', 'editorWidget.border': '#474747', 'editorWidget.foreground': '#ececec', 'editorHoverWidget.background': '#2f2f2f', 'editorHoverWidget.border': '#474747', 'editorHoverWidget.statusBarBackground': '#363636', 'editorSuggestWidget.background': '#2f2f2f', 'editorSuggestWidget.border': '#474747', 'editorSuggestWidget.selectedBackground': '#505050', 'editorSuggestWidget.highlightForeground': '#ffffff', 'editorSuggestWidget.focusHighlightForeground': '#ffffff',
    'input.background': '#1d1d1d', 'input.foreground': '#ececec', 'inputOption.activeBackground': '#555555', 'inputOption.activeBorder': '#8a8a8a', focusBorder: '#ececec', 'list.hoverBackground': '#3a3a3a', 'list.activeSelectionBackground': '#505050', 'list.focusBackground': '#505050', 'list.highlightForeground': '#ffffff', 'widget.shadow': '#00000066', 'textLink.foreground': '#ececec', 'textLink.activeForeground': '#ffffff', 'textCodeBlock.background': '#1d1d1d', 'menu.background': '#2f2f2f', 'menu.foreground': '#ececec', 'menu.selectionBackground': '#505050', 'quickInput.background': '#2f2f2f', 'quickInputList.focusBackground': '#505050',
    'scrollbarSlider.background': '#4a4a4a88', 'scrollbarSlider.hoverBackground': '#5a5a5a', 'scrollbarSlider.activeBackground': '#6a6a6a', 'editorStickyScroll.background': '#222222', 'editorGutter.foldingControlForeground': '#8a8a8a', ...Object.fromEntries(['constant', 'field', 'function', 'keyword', 'property', 'struct', 'text', 'variable', 'class', 'method', 'value', 'snippet'].map((k) => [`symbolIcon.${k}Foreground`, '#a6a6a6'])), 'editorInlayHint.background': '#00000000', 'editorInlayHint.foreground': '#7d7d7d',
  },
});
export const OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  theme: 'genesis', language: LANGUAGE, automaticLayout: true, fontFamily: 'Consolas, "Cascadia Mono", monospace', fontSize: 13, lineHeight: 19, minimap: { enabled: false }, scrollBeyondLastLine: false, smoothScrolling: true,
  fixedOverflowWidgets: true, tabSize: 2, renderLineHighlight: 'all', overviewRulerLanes: 1, hover: { delay: 350, above: false }, bracketPairColorization: { enabled: false }, stickyScroll: { enabled: false }, lightbulb: { enabled: 'on' as monaco.editor.ShowLightbulbIconMode },
  wordBasedSuggestions: 'currentDocument', suggest: { showStatusBar: false, preview: false }, padding: { top: 6, bottom: 6 }, folding: true, unicodeHighlight: { ambiguousCharacters: false }, ariaLabel: 'Code',
};
