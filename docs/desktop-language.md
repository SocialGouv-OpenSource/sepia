# Desktop language

Sepia's application choice is `system`, `en`, or `fr`. The shared Go catalogue in
`carrier/instance/words*.go` uses English as its base and French translations with named
parameters. The desktop supplies its current choice when drawing its four local views,
questions, errors, folder dialog title and notification action. A choice made in Settings
therefore applies to the next native dialog without restarting the window.

New server processes receive the resolved language through `SEPIA_LANGUAGE`; already running
children keep their environment. The process resolver gives an explicit choice precedence over
the locale and uses English for an invalid environment value. User-facing selectors still reject
invalid choices. Operating-system errors and a server's journal remain the text their source gave.

Wails v2.14.0's Linux backend uses GTK's standard Yes/No and OK buttons. Their labels follow the
system locale, independently of Sepia's application choice; so do GTK's file chooser controls.
Sepia translates its dialog title and message. A French Sepia window on an English desktop may
thus show a French question with **Yes** and **No** buttons. Decisions use the fixed Wails response
IDs (`Yes`, `No`, `OK`, `Cancel`), never translated labels. This behavior was checked in the pinned
Wails source, `internal/frontend/desktop/linux/window.c`, `MessageDialog`.

Go tests cover English and French choices against a different system language, live changes,
the four proxy views, notification action IDs, refusal identity and future-child environments.
Desktop smoke scenario 26 exercises French then English in one real window in the isolated
desktop: folder title, notification action and the native close confirmation. Its system locale
is `C.UTF-8`; it does not claim to test GTK's French system labels.
