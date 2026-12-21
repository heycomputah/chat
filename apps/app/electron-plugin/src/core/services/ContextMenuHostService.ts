import {
	app,
	BrowserWindow,
	type ContextMenuParams,
	clipboard,
	Menu,
	type MenuItemConstructorOptions,
	shell,
	type WebContents,
	webContents,
} from "electron";

/** Links the system opens; anything else is only copied. */
const external = /^(https?|mailto):/i;

export const ContextMenuHostService = {
	/**
	 * A right-click's menu in every window, as a browser tab has: Electron
	 * shows none of its own. Spelling, links, images and the selection, then
	 * what an editable field can do, and Inspect while unpackaged.
	 */
	install: () => {
		const attach = (contents: WebContents) => {
			console.log("[ctxdebug] attach", contents.getType());
			if (contents.getType() !== "window") return;
			contents.on("context-menu", (_, params) => {
				console.log("[ctxdebug] event", params.isEditable, params.x, params.y);
				const template = ContextMenuHostService.template(contents, params);
				if (template.length === 0) return;
				Menu.buildFromTemplate(template).popup({
					window: BrowserWindow.fromWebContents(contents) ?? undefined,
				});
			});
		};
		for (const contents of webContents.getAllWebContents()) attach(contents);
		app.on("web-contents-created", (_, contents) => attach(contents));
	},

	template: (
		contents: WebContents,
		params: ContextMenuParams,
	): MenuItemConstructorOptions[] => {
		const { editFlags, isEditable, linkURL, mediaType, srcURL } = params;
		const selection = params.selectionText.trim();
		const mac = process.platform === "darwin";
		const groups: MenuItemConstructorOptions[][] = [];

		if (isEditable && params.misspelledWord) {
			groups.push([
				...params.dictionarySuggestions.map((word) => ({
					label: word,
					click: () => contents.replaceMisspelling(word),
				})),
				...(params.dictionarySuggestions.length === 0
					? [{ label: "No Guesses Found", enabled: false }]
					: []),
				{
					label: "Learn Spelling",
					click: () =>
						contents.session.addWordToSpellCheckerDictionary(
							params.misspelledWord,
						),
				},
			]);
		}

		if (linkURL && !linkURL.startsWith("javascript:")) {
			groups.push([
				...(external.test(linkURL)
					? [
							{
								label: "Open Link",
								click: () => void shell.openExternal(linkURL),
							},
						]
					: []),
				{
					label: "Copy Link",
					click: () => void clipboard.writeText(linkURL),
				},
			]);
		}

		if (mediaType === "image" && srcURL) {
			groups.push([
				{
					label: "Copy Image",
					click: () => contents.copyImageAt(params.x, params.y),
				},
				...(srcURL.startsWith("data:")
					? []
					: [
							{
								label: "Copy Image Address",
								click: () => void clipboard.writeText(srcURL),
							},
						]),
			]);
		}

		if (selection && mac) {
			const short =
				selection.length > 24 ? `${selection.slice(0, 24)}…` : selection;
			groups.push([
				{
					label: `Look Up “${short}”`,
					click: () => contents.showDefinitionForSelection(),
				},
			]);
		}

		if (isEditable) {
			groups.push([
				{ role: "cut", enabled: editFlags.canCut },
				{ role: "copy", enabled: editFlags.canCopy },
				{ role: "paste", enabled: editFlags.canPaste },
				...(mac
					? [
							{
								role: "pasteAndMatchStyle",
								enabled: editFlags.canPaste,
							} as const,
						]
					: []),
				{ role: "selectAll", enabled: editFlags.canSelectAll },
			]);
		} else if (selection) {
			groups.push([{ role: "copy", enabled: editFlags.canCopy }]);
		}

		if (!app.isPackaged) {
			groups.push([
				{
					label: "Inspect Element",
					click: () => contents.inspectElement(params.x, params.y),
				},
			]);
		}

		return groups.flatMap((group, i) =>
			i === 0 ? group : [{ type: "separator" } as const, ...group],
		);
	},
} as const;
