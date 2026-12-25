import { useEffect, useLayoutEffect, type ReactNode } from 'react'
import { useEditor, useSvgExportContext, type Editor } from 'tldraw'

/** Only the board preview exports at this ratio; copies and downloads use tldraw's 2, or none for SVG. */
export const PREVIEW_PIXEL_RATIO = 1

let rules: string | undefined
/** The rules tldraw's exported text follows, as they are in the page. */
function textRules() {
	return rules ??= [...document.styleSheets]
		.flatMap((sheet) => { try { return [...sheet.cssRules] } catch { return [] /* Another site's stylesheet. */ } })
		.filter((rule) => rule instanceof CSSStyleRule && /^(\.tl-theme__(light|dark) )?\.tl-rich-text|^\.tl-text__/.test(rule.selectorText))
		.map((rule) => rule.cssText).join('\n')
}
function textStyle(editor: Editor) {
	const container = getComputedStyle(editor.getContainer())
	const variables = ['--tl-text-outline', '--tl-color-primary', '--tl-font-mono', '--tl-color-text-highlight'].map((name) => `${name}:${container.getPropertyValue(name)}`)
	return `${textRules()}\nforeignObject *{box-sizing:border-box}\nsvg{${variables.join(';')}}`
}

/**
 * tldraw reads every computed style of every exported text, about 5 ms each, so the preview of a full board blocked the
 * pencil for a second. All texts follow the same few rules: the preview carries those once and skips the reading.
 */
export function PreviewExport({ children }: { children: ReactNode }) {
	const editor = useEditor(), context = useSvgExportContext(), preview = context?.pixelRatio === PREVIEW_PIXEL_RATIO
	useEffect(() => {
		if (preview) context.addExportDef({ key: 'preview-text', getElement: () => <style nonce={editor.options.nonce}>{textStyle(editor)}</style> })
	}, [editor, context, preview])
	// Shapes arrive in a later render than this component, so this runs after each one.
	useLayoutEffect(() => {
		if (preview) for (const text of editor.getContainer().querySelectorAll('foreignObject.tl-rich-text.tl-export-embed-styles')) text.classList.remove('tl-export-embed-styles')
	})
	return children
}
