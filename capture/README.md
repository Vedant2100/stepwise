# Save the current page as a PDF

Run `node capture/build.mjs /path/to/dock/extension /new/unpacked/directory` from Stepwise with a Dock 0.7.8 source directory. Load the resulting directory as an unpacked extension in an isolated Brave profile to test. A separate installation has its own Dock storage. Keep the original profile and workspaces intact.

The page command first checks for a signed-in Stepwise deployment with PDF support. It uses the broad debugger permission to print the selected tab with screen styles and backgrounds. The extension scrolls the page, waits for images and fonts, checks for navigation, and detaches after printing. A right-click on a link still saves just the link.

Only send pages you are comfortable sharing in full. The PDF may include account information, comments and other material outside the article. Stepwise stores it with your Library item and sends it to hosted Claude for reading, including scheduled Pro reads. The PDF link downloads the original. Removing the item or deleting your account removes its file.

Stepwise checks extracted PDF text against the visible article text in order. This cannot prove that every graphic printed correctly, detect an unseen paywall or recover collapsed sections, virtualized content, embedded documents or video. Expand the article before saving. Inspect the download if layout matters. Captures require 100 to 300,000 visible characters, up to 100 PDF pages and a combined request under 4.2 MB including base64 and text. Failed verification leaves the previous save intact. Send an unread link again to upgrade it. Already distilled items keep their existing sources.
