/** Guards of GUI lot L8 (the launcher and the Debian package), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
export const mutations = [
	{
		"name": "the launcher holds the first address, not the last",
		"file": "carrier/launch.go",
		"find": "\t\t\toutput.latest.hold(line)\n",
		"replace": "",
		"expect": "TestLaunchReopensTheLastAddress",
		"runner": "go"
	},
	{
		"name": "the launcher drains the addresses and holds none of the later ones",
		"file": "carrier/launch.go",
		"find": "\t\tif addresses && sepiaAddress.MatchString(line) {\n\t\t\toutput.latest.hold(line)",
		"replace": "\t\tif addresses && sepiaAddress.MatchString(line) {\n\t\t\tif output.latest.held() == \"\" {\n\t\t\t\toutput.latest.hold(line)\n\t\t\t}",
		"expect": "TestLaunchReopensTheLastAddress",
		"runner": "go"
	},
	{
		"name": "the launcher stops draining the addresses of the server",
		"file": "carrier/launch.go",
		"find": "\t\t\tselect {\n\t\t\tcase output.first <- line:\n\t\t\tdefault:\n\t\t\t}",
		"replace": "\t\t\toutput.first <- line",
		"expect": "TestTheJournalKeepsUpWithTheServer",
		"runner": "go"
	},
	{
		"name": "the launcher does not answer a second shortcut",
		"file": "carrier/launch.go",
		"find": "\t\tgo serveReopens(reopens, real, reading.latest)",
		"replace": "\t\t_ = reopens",
		"expect": "TestLaunchReopensTheLastAddress",
		"runner": "go"
	},
	{
		"name": "a lock another process holds is taken for a free one",
		"file": "carrier/launch.go",
		"find": "\tcase syscall.EWOULDBLOCK:\n\t\tlock.Close()\n\t\treturn nil, true, nil",
		"replace": "\tcase syscall.EWOULDBLOCK:\n\t\tlock.Close()\n\t\treturn nil, false, nil",
		"expect": "TestLaunchReopensTheLastAddress",
		"runner": "go"
	},
	{
		"name": "the lock is not handed to the server",
		"file": "carrier/launch.go",
		"find": "\tchild.ExtraFiles = []*os.File{lock}",
		"replace": "\tchild.ExtraFiles = nil",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a journal readable by others is written anyway",
		"file": "carrier/launch.go",
		"find": "\tif info.Mode().Perm()&0o077 != 0 {\n\t\tfile.Close()",
		"replace": "\tif false {\n\t\tfile.Close()",
		"expect": "TestLaunchRefusesWhatAnotherUserCouldRead",
		"runner": "go"
	},
	{
		"name": "a runtime folder readable by others is run in",
		"file": "carrier/launch.go",
		"find": "\tapps := filepath.Join(root, \"sepia\")\n\tif err := privateFolder(apps); err != nil {\n\t\tsay(err.Error())\n\t\treturn \"\", false\n\t}\n\tif err := os.MkdirAll(apps, 0o700); err != nil {\n\t\tsay(fmt.Sprintf(\"%s ne peut pas être fait : %v\", apps, err))\n\t\treturn \"\", false\n\t}\n\tif err := privateFolder(apps); err != nil {\n\t\tsay(err.Error())\n\t\treturn \"\", false\n\t}",
		"replace": "\tapps := filepath.Join(root, \"sepia\")\n\tif err := os.MkdirAll(apps, 0o700); err != nil {\n\t\tsay(fmt.Sprintf(\"%s ne peut pas être fait : %v\", apps, err))\n\t\treturn \"\", false\n\t}",
		"expect": "TestLaunchRefusesWhatAnotherUserCouldRead",
		"runner": "go"
	},
	{
		"name": "an instance folder made loose since it was looked at is run in",
		"file": "carrier/launch.go",
		"find": "\tbetweenTheLooks(dir)\n\t// Another launch may have made it, or made it loose, since the look above.\n\tif err := privateFolder(dir); err != nil {\n\t\treturn \"\", err\n\t}",
		"replace": "\tbetweenTheLooks(dir)",
		"expect": "TestLaunchRefusesWhatAnotherUserCouldRead",
		"runner": "go"
	},
	{
		"name": "the launcher forgets the folder it opened",
		"file": "carrier/launch.go",
		"find": "\tif _, err := written.WriteString(real + \"\\n\"); err != nil {",
		"replace": "\tif _, err := written.WriteString(\"\"); err != nil {",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a fifo at the place of the last project is written into",
		"file": "carrier/launch.go",
		"find": "\tif info, err := written.Stat(); err != nil || !info.Mode().IsRegular() {",
		"replace": "\tif _, err := written.Stat(); err != nil {",
		"expect": "TestALastProjectThatIsNoRegularFileIsRefused",
		"runner": "go"
	},
	{
		"name": "the last project is written through a link put in its place",
		"file": "carrier/launch.go",
		"find": "os.OpenFile(file, os.O_WRONLY|os.O_CREATE|noFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)",
		"replace": "os.OpenFile(file, os.O_WRONLY|os.O_CREATE|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)",
		"expect": "TestLaunchRefusesALastProjectThatIsALink",
		"runner": "go"
	},
	{
		"name": "the last project is read through a link",
		"file": "carrier/launch.go",
		"find": "os.OpenFile(filepath.Join(data, lastProject), os.O_RDONLY|noFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)",
		"replace": "os.OpenFile(filepath.Join(data, lastProject), os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)",
		"expect": "TestLaunchRefusesALastProjectThatIsALink",
		"runner": "go"
	},
	{
		"name": "the launcher's lock leaks to what it opens afterwards",
		"file": "carrier/launch.go",
		"find": "\tchild.ExtraFiles = []*os.File{lock}",
		"replace": "\tchild.ExtraFiles = []*os.File{lock}\n\t_, _, _ = syscall.Syscall(syscall.SYS_FCNTL, lock.Fd(), syscall.F_SETFD, 0)",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a pid this user may not signal is said to be over",
		"file": "carrier/launch.go",
		"find": "\tcase nil, syscall.EPERM:\n\t\treturn true",
		"replace": "\tcase nil:\n\t\treturn true",
		"expect": "TestQuitSaysWhatItMayNotSignal",
		"runner": "go"
	},
	{
		"name": "every failure of a picker is the user's cancel",
		"file": "carrier/launch.go",
		"find": "\t\t\tif status := exitStatus(runErr); status == 1 && len(strings.TrimSpace(string(out))) == 0 && !pickerComplained(runErr) {",
		"replace": "\t\t\tif true {",
		"expect": "TestLaunchTellsAPickerFailureFromACancel",
		"runner": "go"
	},
	{
		"name": "the address the server prints is not opened",
		"file": "carrier/launch.go",
		"find": "\t\tif err := openAddress(address, func(status string) {",
		"replace": "\t\tif err := openAddress(\"\", func(status string) {",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "the tee does not tell the launcher of an address",
		"file": "carrier/launch.go",
		"find": "\t\tcase address = <-reading.first:",
		"replace": "\t\tcase <-reading.first:",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "an address is written whole in the journal",
		"file": "carrier/launch.go",
		"find": "\t\t\tfmt.Fprintln(output.journal, redacted(line))",
		"replace": "\t\t\tfmt.Fprintln(output.journal, line)",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a line the launcher cannot hold ends its reading",
		"file": "carrier/launch.go",
		"find": "\t\tif readErr == bufio.ErrBufferFull {\n\t\t\tcontinue\n\t\t}",
		"replace": "\t\tif readErr == bufio.ErrBufferFull {\n\t\t\treturn string(kept), cut, readErr\n\t\t}",
		"expect": "TestTheJournalKeepsWhatALineTooLongCannotEnd",
		"runner": "go"
	},
	{
		"name": "the pid of the server is not written in the lock",
		"file": "carrier/launch.go",
		"find": "\t} else if _, err := fmt.Fprintf(lock, \"%d\\n%s\\n\", pid, real); err != nil {",
		"replace": "\t} else if _, err := fmt.Fprintf(lock, \"999999\\n%s\\n\", real); err != nil {",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a shape of address is matched loosely",
		"file": "carrier/launch.go",
		"find": "sepiaAddress = regexp.MustCompile(`^http://127\\.0\\.0\\.1:[0-9]+/#[A-Za-z0-9_-]+$`)",
		"replace": "sepiaAddress = regexp.MustCompile(`^http`)",
		"expect": "TestTheAddressOfTheServerIsTheOneTheLauncherOpens",
		"runner": "go"
	},
	{
		"name": "quit ends whatever a lock names",
		"file": "carrier/launch.go",
		"find": "\tif !looksLikeSepiaServer(strings.Split(string(cmdline), \"\\x00\")) {",
		"replace": "\tif false {",
		"expect": "TestQuitEndsOnlyTheServersOfTheShortcut",
		"runner": "go"
	},
	{
		"name": "the interface is not known by its command line",
		"file": "carrier/launch.go",
		"find": "\treturn len(cmdline) >= 2 && filepath.Base(cmdline[0]) == \"node\" && strings.HasSuffix(cmdline[1], \"/gui/server.ts\")",
		"replace": "\treturn true",
		"expect": "TestLooksLikeSepiaServer",
		"runner": "go"
	},
	{
		"name": "quit does not ask the server to end",
		"file": "carrier/launch.go",
		"find": "\tif err := syscall.Kill(pid, syscall.SIGTERM); err != nil {",
		"replace": "\tif false {",
		"expect": "TestQuitEndsOnlyTheServersOfTheShortcut",
		"runner": "go"
	},
	{
		"name": "quit refuses every process the locks name",
		"file": "carrier/launch.go",
		"find": "\tif uid, ok := processUid(pid); !ok || uid != os.Getuid() {",
		"replace": "\tif true {",
		"expect": "TestQuitEndsOnlyTheServersOfTheShortcut",
		"runner": "go"
	},
	{
		"name": "the pid a lock names is read whole",
		"file": "carrier/launch.go",
		"find": "\tpid, err := strconv.Atoi(strings.TrimSpace(lines[0]))",
		"replace": "\tpid, err := strconv.Atoi(strings.TrimSpace(string(body)))",
		"expect": "TestQuitEndsOnlyTheServersOfTheShortcut",
		"runner": "go"
	},
	{
		"name": "a version that is not the manifest's is packaged anyway",
		"file": "scripts/deb.mjs",
		"find": "  if (given !== upstream) {",
		"replace": "  if (false) {",
		"expect": "refuses a version that is not the manifest's",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the package is staged at the time of the build",
		"file": "scripts/deb.mjs",
		"find": "  const epoch = Date.parse(date[1]);",
		"replace": "  const epoch = Date.now();",
		"expect": "is staged at one time, the one the changelog says",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the sums of the package are written for nothing",
		"file": "scripts/deb.mjs",
		"find": "    if (fs.statSync(walked).isDirectory()) continue;",
		"replace": "    if (true) continue;",
		"expect": "keeps the sums of what it installs",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the binary of the package may not be run",
		"file": "scripts/deb.mjs",
		"find": " || walked === place(tree, \"usr\", \"bin\", \"sepia\") ? 0o755 : 0o644);",
		"replace": " || false ? 0o755 : 0o644);",
		"expect": "carries the binary, the shortcut, the icon and the docs, with their modes",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the package is said to be of every machine",
		"file": "scripts/deb.mjs",
		"find": "    .replaceAll(\"@ARCH@\", arch)",
		"replace": "    .replaceAll(\"@ARCH@\", \"all\")",
		"expect": "says what it is, and nothing is left to fill in",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the sizes of the icon are not rendered",
		"file": "scripts/deb.mjs",
		"find": "  const program = renderer();",
		"replace": "  const program = undefined;",
		"expect": "carries the binary, the shortcut, the icon and the docs, with their modes",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the tree of the package is staged at the mercy of the umask",
		"file": "scripts/deb.mjs",
		"find": "  for (const walked of walk(tree)) fs.chmodSync(walked, fs.statSync(walked).isDirectory() || walked === place(tree, \"usr\", \"bin\", \"sepia\") ? 0o755 : 0o644);",
		"replace": "  for (const walked of walk(tree)) fs.statSync(walked);",
		"expect": "stages the tree at its modes whatever the umask",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the root of the tree is staged at the mercy of the umask",
		"file": "scripts/deb.mjs",
		"find": "  fs.chmodSync(tree, 0o755);\n",
		"replace": "",
		"expect": "stages the tree at its modes whatever the umask",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "the scratch folder of the icons is assumed to be there",
		"file": "scripts/deb.mjs",
		"find": "  const scratch = path.join(base, \".scratch\");\n  fs.mkdirSync(scratch, { recursive: true });\n  const out = fs.mkdtempSync(path.join(scratch, \"deb-icon-\"));",
		"replace": "  const scratch = path.join(base, \".scratch\");\n  const out = fs.mkdtempSync(path.join(scratch, \"deb-icon-\"));",
		"expect": "makes the scratch folder of the icons where it does not exist",
		"tests": [
			"test/package/deb.test.ts"
		]
	},
	{
		"name": "what the opener says is forwarded",
		"file": "carrier/launch.go",
		"find": "\topener := exec.Command(program, address)\n",
		"replace": "\topener := exec.Command(program, address)\n\topener.Stderr = os.Stderr\n",
		"expect": "TestTheCodeIsSaidNowhere",
		"runner": "go"
	},
	{
		"name": "a code that stands elsewhere than behind /# is kept",
		"file": "carrier/launch.go",
		"find": "\tline = oneTimeCode.ReplaceAllString(line, \"#…\")\n",
		"replace": "",
		"expect": "TestRedactedCutsEveryCode",
		"runner": "go"
	},
	{
		"name": "the launcher prints the address whole",
		"file": "carrier/launch.go",
		"find": "fmt.Printf(\"sepia écoute pour %s : %s\\n\", real, redacted(address))",
		"replace": "fmt.Printf(\"sepia écoute pour %s : %s\\n\", real, address)",
		"expect": "TestTheCodeIsSaidNowhere",
		"runner": "go"
	},
	{
		"name": "a failure of the opener is not told",
		"file": "carrier/launch.go",
		"find": "\t\t\topenFailed.Store(true)\n\t\t\topenerFailed(real, status)\n",
		"replace": "\t\t\topenFailed.Store(true)\n\t\t\t_ = status\n",
		"expect": "TestTheCodeIsSaidNowhere",
		"runner": "go"
	},
	{
		"name": "the launcher waits on the browser",
		"file": "carrier/launch.go",
		"find": "\tif err := opener.Start(); err != nil {",
		"replace": "\tif err := opener.Run(); err != nil {",
		"expect": "TestABlockingOpenerHoldsNothing",
		"runner": "go"
	},
	{
		"name": "zenity without a display is a cancel",
		"file": "carrier/launch.go",
		"find": " && !pickerComplained(runErr) {",
		"replace": " {",
		"expect": "TestLaunchTellsAPickerFailureFromACancel",
		"runner": "go"
	},
	{
		"name": "the last project waits on a fifo",
		"file": "carrier/launch.go",
		"find": "os.O_RDONLY|noFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)",
		"replace": "os.O_RDONLY|noFollow|syscall.O_CLOEXEC, 0)",
		"expect": "TestALastProjectThatIsAFifoIsNotWaitedOn",
		"runner": "go"
	},
	{
		"name": "what a fifo is fed is read as the last project",
		"file": "carrier/launch.go",
		"find": "\tif info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {\n\t\treturn \"\"\n\t}\n",
		"replace": "",
		"expect": "TestALastProjectThatIsAFifoIsNotWaitedOn",
		"runner": "go"
	},
	{
		"name": "the last project is read from a loose folder",
		"file": "carrier/launch.go",
		"find": "\tif err := privateFolder(data); err != nil {\n\t\tfmt.Fprintf(os.Stderr, \"sepia: le dernier dossier utilisé n'est pas lu : %v\\n\", err)",
		"replace": "\tif err := error(nil); err != nil {\n\t\tfmt.Fprintf(os.Stderr, \"sepia: le dernier dossier utilisé n'est pas lu : %v\\n\", err)",
		"expect": "TestALastProjectInALooseFolderIsNotRead",
		"runner": "go"
	},
	{
		"name": "a loose last project is left loose",
		"file": "carrier/launch.go",
		"find": "\tif err := written.Chmod(0o600); err != nil {",
		"replace": "\tif err := error(nil); err != nil {",
		"expect": "TestTheLastProjectIsKeptPrivateAndWhole",
		"runner": "go"
	},
	{
		"name": "the last project keeps what it held",
		"file": "carrier/launch.go",
		"find": "\tif err := written.Truncate(0); err != nil {",
		"replace": "\tif err := error(nil); err != nil {",
		"expect": "TestTheLastProjectIsKeptPrivateAndWhole",
		"runner": "go"
	},
	{
		"name": "the journal keeps what a run before wrote",
		"file": "carrier/launch.go",
		"find": "\tif err := journal.Truncate(0); err != nil {",
		"replace": "\tif err := error(nil); err != nil {",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a link at the place of the journal is written through",
		"file": "carrier/launch.go",
		"find": "\tfile, err := os.OpenFile(path, flags|noFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)",
		"replace": "\tfile, err := os.OpenFile(path, flags|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)",
		"expect": "TestLaunchRefusesAJournalThatIsALink",
		"runner": "go"
	},
	{
		"name": "the socket of a second shortcut is made loose",
		"file": "carrier/launch.go",
		"find": "\tprevious := syscall.Umask(0o177)\n",
		"replace": "\tprevious := syscall.Umask(0o022)\n",
		"expect": "TestLaunchStartsAndOpens",
		"runner": "go"
	},
	{
		"name": "a hidden pid this user may not signal is said to be over",
		"file": "carrier/launch.go",
		"find": "\t\tcase syscall.EPERM:\n\t\t\tfmt.Fprintf(os.Stderr, \"sepia: je n'y touche pas : le pid %d que le verrou %s nomme n'est pas de cet utilisateur.\\n\", pid, lockPath)\n\t\t\treturn 1\n",
		"replace": "\t\tcase syscall.EPERM:\n\t\t\tfmt.Printf(\"déjà terminé : %s (pid %d)\\n\", where, pid)\n\t\t\treturn 0\n",
		"expect": "TestQuitUnderHidepid",
		"runner": "go"
	},
	{
		"name": "quit waits on a fifo at the place of a lock",
		"file": "carrier/launch.go",
		"find": "\theld, err := openPrivate(lockPath, os.O_RDONLY)",
		"replace": "\theld, err := os.Open(lockPath)",
		"expect": "TestQuitDoesNotWaitOnAFifoLock",
		"runner": "go"
	},
	{
		"name": "what the server writes on its error output is journaled whole",
		"file": "carrier/launch.go",
		"find": "\t\treading.read(errRead, false)",
		"replace": "\t\t_, _ = io.Copy(journal, errRead)",
		"expect": "TestTheCodeIsSaidNowhere",
		"runner": "go"
	},
	// scripts/deb.mjs is a program that asks whether node runs it: reached through a link it runs, and alone it says its usage.
	{ name: "L8 the package's build runs only by its own path", file: "scripts/deb.mjs", find: "if (process.argv[1] !== undefined && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {", replace: "if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {", expect: "runs a script of this repository reached through a link, as it runs by its own path", tests: ["test/entry-points.test.ts"] },
	{ name: "L8 the package's build says no usage", file: "scripts/deb.mjs", find: "    console.error(\"usage: node scripts/deb.mjs build [--output DIR] [--binary PATH]\");\n    process.exit(2);\n", replace: "    process.exit(0);\n", expect: "runs a script of this repository reached through a link, as it runs by its own path", tests: ["test/entry-points.test.ts"] },
];
