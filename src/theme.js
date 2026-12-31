(function() {
	let settings = {};
	try {
		settings = JSON.parse(localStorage.mathbeatSettings || '{}');
	} catch(err) {}
	if(settings.themeStyle) {
		document.documentElement.dataset.playerTheme = settings.themeStyle;
		document.documentElement.dataset.themeType = settings.themeStyle.endsWith('Light') ? 'light' : 'dark';
	}
	if(settings.codeStyle) {
		document.documentElement.dataset.syntax = settings.codeStyle;
		document.documentElement.dataset.syntaxType = settings.codeStyle.endsWith('Light') ? 'light' : 'dark';
	}
	// Prevent iPhones from zooming in the page on each tap on a text field.
	// Zooming with two fingers still works there, but not on other devices, so don't use it for them
	if(/iPhone|iPad|iPod/.test(navigator.userAgent) ||
		navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
	) {
		document.querySelector('meta[name="viewport"]')?.setAttribute('content',
			'width=device-width, initial-scale=1, maximum-scale=1');
	}
})();
