import { closeBrackets } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentLess, insertNewline, redo } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentUnit, StreamLanguage, syntaxHighlighting }
	from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import {
	Decoration, EditorView, highlightActiveLine, highlightSpecialChars, keymap, lineNumbers, ViewPlugin,
	WidgetType
} from '@codemirror/view';
import { tagHighlighter, tags } from '@lezer/highlight';
import { builtins, constants, outputNames, specialForms } from './formula.mjs';
import { operatorSigns, operatorsRegExp } from './utils.mjs';

// Syntax highlighting of formulas
const mathLanguage = StreamLanguage.define({
	name: 'math',
	startState: () => ({ depth: 0, isLineStart: true }),
	copyState: state => ({ ...state }),
	token(stream, state) {
		if(stream.sol()) {
			state.isLineStart = !state.depth;
		}
		if(stream.eatSpace()) {
			return null;
		}
		const { isLineStart } = state;
		state.isLineStart = false;
		if(stream.match(/^(?:#|\/\/).*/)) {
			return 'comment';
		}
		if(stream.match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+(?![\p{L}_]))?/u)) {
			return 'number';
		}
		if(stream.match(/^[π∞]/)) {
			return 'bool';
		}
		const match = stream.match(/^[\p{L}_][\p{L}\p{N}_'′]*/u);
		if(match) {
			const [name] = match;
			// The name before "=" at the beginning of a line
			if(isLineStart && stream.match(/^\s*(?:\([^()=]*\)\s*)?=(?!=)/, false)) {
				return outputNames.includes(name) || /^(?:y|vol)_?\d+$/.test(name) ? 'keyword' :
					'variableName.definition';
			}
			if(stream.match(/^\s*\(/, false) || name in builtins) {
				return specialForms.includes(name) ? 'keyword' : 'variableName.function';
			}
			return name === 'x' ? 'propertyName' : name in constants ? 'bool' : 'variableName';
		}
		const ch = stream.next();
		if('([{⌊⌈（［｛'.includes(ch)) {
			state.depth++;
			return 'punctuation';
		}
		if(')]}⌋⌉）］｝'.includes(ch)) {
			state.depth = Math.max(0, state.depth - 1);
			return 'punctuation';
		}
		if(ch === ';') {
			state.isLineStart = !state.depth;
		}
		return ',;:'.includes(ch) ? 'punctuation' : 'operator';
	},
	languageData: { closeBrackets: { brackets: ['(', '[', '{'] }, commentTokens: { line: '//' } }
});

class SignWidget extends WidgetType {
	constructor(sign) {
		super();
		this.sign = sign;
	}
	eq(other) {
		return other.sign === this.sign;
	}
	toDOM() {
		const elem = document.createElement('span');
		elem.className = 'tok-operator';
		elem.textContent = this.sign;
		return elem;
	}
}
const signDecorations = Object.fromEntries(Object.entries(operatorSigns).map(([op, sign]) =>
	[op, Decoration.replace({ widget: new SignWidget(sign) })]));

// Show "*" as "·", "-" as "−", "<=" as "≤" and so on, without changing the text
const mathSigns = ViewPlugin.fromClass(class {
	constructor(view) {
		this.decorations = this.build(view);
	}
	build({ state, visibleRanges }) {
		const ranges = [];
		const { head } = state.selection.main;
		for(const { from, to } of visibleRanges) {
			for(let pos = from; pos <= to;) {
				const line = state.doc.lineAt(pos);
				const commentIdx = line.text.search(/#|\/\//);
				for(const { 0: op, index } of line.text.matchAll(operatorsRegExp)) {
					const start = line.from + index;
					const end = start + op.length;
					if(commentIdx >= 0 && index >= commentIdx) {
						break;
					}
					// Don't hide the cursor inside of "<="
					if(op.length < 2 || head <= start || head >= end) {
						ranges.push(signDecorations[op].range(start, end));
					}
				}
				pos = line.to + 1;
			}
		}
		return Decoration.set(ranges);
	}
	update(update) {
		if(update.docChanged || update.viewportChanged || update.selectionSet) {
			this.decorations = this.build(update.view);
		}
	}
}, { decorations: plugin => plugin.decorations });

export class Editor {
	constructor() {
		this.container = null;
		this.defaultValue = 'y = tan(x*abs(x)/4 - 4*sin(x/2))/2';
		this.errorElem = null;
		this.signs = new Compartment();
		this.view = null;
	}
	get value() {
		return this.view ? this.view.state.doc.toString() : this.defaultValue;
	}
	init() {
		document.getElementById('editor-default').remove();
		this.container = document.getElementById('editor-container');
		this.errorElem = document.getElementById('error');
		this.view = new EditorView({
			parent: this.container,
			state: EditorState.create({
				doc: this.defaultValue,
				extensions: [
					bracketMatching(),
					closeBrackets(),
					EditorState.tabSize.of(3),
					EditorView.contentAttributes.of({ 'aria-label': 'Formula' }),
					EditorView.lineWrapping,
					EditorView.updateListener.of(view => {
						if(view.docChanged) {
							globalThis.mathbeat.setFunction(view.state.doc.toString());
						}
					}),
					foldGutter(),
					highlightActiveLine(),
					highlightSelectionMatches(),
					highlightSpecialChars(),
					history(),
					indentUnit.of('\t'),
					mathLanguage,
					this.signs.of(mathSigns),
					keymap.of([
						{ key: 'Ctrl-Y', run: redo },
						{ key: 'Enter', run: insertNewline },
						{
							key: 'Tab',
							run: view => view.dispatch(view.state.replaceSelection('\t')) || true,
							shift: indentLess
						},
						...historyKeymap,
						...searchKeymap,
						...defaultKeymap
					]),
					lineNumbers(),
					syntaxHighlighting(tagHighlighter([
						{ tag: tags.bool, class: 'tok-bool' },
						{ tag: tags.comment, class: 'tok-comment' },
						{ tag: tags.definition(tags.variableName), class: 'tok-definition' },
						{ tag: tags.function(tags.variableName), class: 'tok-function' },
						{ tag: tags.keyword, class: 'tok-keyword' },
						{ tag: tags.number, class: 'tok-number' },
						{ tag: tags.operator, class: 'tok-operator' },
						{ tag: tags.propertyName, class: 'tok-property' },
						{ tag: tags.punctuation, class: 'tok-punctuation' },
						{ tag: tags.variableName, class: 'tok-variable' }
					]))
				]
			})
		});
	}
	setValue(code) {
		this.view?.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: code } });
	}
	toggleSigns(isEnable) {
		this.view.dispatch({ effects: this.signs.reconfigure(isEnable ? mathSigns : []) });
	}
}
