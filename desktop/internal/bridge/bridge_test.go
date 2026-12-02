package bridge

import (
	"bytes"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestAnExternalAddressIsHttpWithAHostAndNoUser(t *testing.T) {
	for _, good := range []string{"https://example.com/a?b=c#d", "http://127.0.0.1:8080/x"} {
		if _, err := ExternalURL(good); err != nil {
			t.Errorf("%q is refused: %v", good, err)
		}
	}
	for _, bad := range []string{
		"", "javascript:alert(1)", "file:///etc/passwd", "wails://wails/", "https://user:pass@example.com/",
		"https://user@example.com/", "https:///x", "http:example.com", "https://exa mple.com/",
		"https://example.com/\u202e", "https://example.com/\x00", "-https://example.com/",
		"https://example.com/" + strings.Repeat("a", MostURL),
	} {
		if got, err := ExternalURL(bad); err == nil {
			t.Errorf("%q is taken, as %q", bad, got)
		}
	}
}

func TestANotificationIsBoundedSpelledOutAndEscaped(t *testing.T) {
	note, err := Notification("sepia-abc", "sepia · Fil 2 · <b>x</b>\u202e", "a & <i>b</i>\n")
	if err != nil {
		t.Fatal(err)
	}
	if note.Title != "sepia · Fil 2 · <b>x</b>\\u202e" {
		t.Errorf("title %q", note.Title)
	}
	if note.Body != `a &amp; &lt;i&gt;b&lt;/i&gt;\x0a` {
		t.Errorf("body %q", note.Body)
	}
	for _, bounds := range [][3]int{{MostTag + 1, 1, 1}, {1, MostTitle + 1, 1}, {1, 1, MostBody + 1}} {
		tag := "sepia-" + strings.Repeat("t", bounds[0])
		if bounds[0] == 1 {
			tag = "sepia"
		}
		if _, err := Notification(tag, strings.Repeat("é", bounds[1]), strings.Repeat("é", bounds[2])); err == nil {
			t.Errorf("a text past its bound is taken (%v)", bounds)
		}
	}
	if _, err := Notification("sepia-"+strings.Repeat("t", MostTag-6), strings.Repeat("é", MostTitle), strings.Repeat("é", MostBody)); err != nil {
		t.Errorf("texts at their bounds are refused: %v", err)
	}
	if _, err := Notification("sepia", "", "x"); err == nil {
		t.Error("a notification without a title is taken")
	}
}

func TestATagNamesAThreadOrNone(t *testing.T) {
	note, err := Notification("sepia-6f1c", "t", "b")
	if err != nil || note.Thread != "6f1c" || note.Tag != "sepia-6f1c" {
		t.Errorf("sepia-6f1c gives %+v, %v", note, err)
	}
	note, err = Notification("sepia", "t", "b")
	if err != nil || note.Thread != "" {
		t.Errorf("sepia gives %+v, %v", note, err)
	}
	for _, bad := range []string{"", "sepia-", "other-1", "sepia-a\u200bb", "sepia-a\nb", "x"} {
		if note, err := Notification(bad, "t", "b"); err == nil {
			t.Errorf("tag %q is taken, as %+v", bad, note)
		}
	}
}

func TestAThemeIsOneThePageDraws(t *testing.T) {
	for _, good := range []string{"system", "light", "dark"} {
		if got, err := Theme(good); err != nil || got != good {
			t.Errorf("%q gives %q, %v", good, got, err)
		}
	}
	for _, bad := range []string{"", "Dark", "dark ", "blue", "système"} {
		if _, err := Theme(bad); err == nil {
			t.Errorf("%q is taken", bad)
		}
	}
}

func TestALanguageIsOneOfTheChoices(t *testing.T) {
	for _, good := range []string{"system", "en", "fr"} {
		if got, err := Language(good); err != nil || got != good {
			t.Errorf("%q gives %q, %v", good, got, err)
		}
	}
	for _, bad := range []string{"", "FR", "fr ", "fr-FR", "fr_FR", "de", "english", "Système", "fr\x00"} {
		if _, err := Language(bad); err == nil {
			t.Errorf("%q is taken", bad)
		}
	}
}

func TestACodeHasThePageShape(t *testing.T) {
	for _, good := range []string{"", "abc-_09XYZ", strings.Repeat("a", MostCode)} {
		if !Code(good) {
			t.Errorf("%q is refused", good)
		}
	}
	for _, bad := range []string{strings.Repeat("a", MostCode+1), "a b", "a#b", "é", "a/b"} {
		if Code(bad) {
			t.Errorf("%q is taken", bad)
		}
	}
}

func TestAPickedFolderIsAbsoluteAndShowsAsItself(t *testing.T) {
	for _, good := range []string{"", "/home/u/projet", "/tmp/50 %"} {
		if got, err := PickedFolder(good); err != nil || got != good {
			t.Errorf("%q gives %q, %v", good, got, err)
		}
	}
	for _, bad := range []string{"relative", "/a\nb", "/a\u202eb", "/" + strings.Repeat("a", MostPath), "/\xff"} {
		if _, err := PickedFolder(bad); err == nil {
			t.Errorf("%q is taken", bad)
		}
	}
}

func TestADialogTextDoublesEveryPercent(t *testing.T) {
	if got := DialogText("50 % de /x%sy\nligne\u202e"); got != "50 %% de /x%%sy\nligne\\u202e" {
		t.Errorf("got %q", got)
	}
}

func TestADialogTextBreaksARunWiderThanADialog(t *testing.T) {
	long := strings.Repeat("x", 3*MostRun+7)
	percents := "a" + strings.Repeat("%", 2*MostRun+1)
	spelled := strings.Repeat("\u202e", MostRun/2)
	text := "ligne du journal : " + long + "\n" + percents + " é" + strings.Repeat("é", MostRun) + " " + spelled
	got := DialogText(text)
	for _, line := range strings.Split(got, "\n") {
		for _, run := range strings.Split(line, " ") {
			if width := utf8.RuneCountInString(strings.ReplaceAll(run, "%%", "%")); width > MostRun {
				t.Errorf("a run of %d characters is shown on one line: %q", width, run)
			}
		}
		if strings.Count(line, "%")%2 != 0 {
			t.Errorf("a %% is cut from its double: %q", line)
		}
	}
	if back := strings.ReplaceAll(strings.ReplaceAll(got, "%%", "%"), "\n", ""); back != Printable(strings.ReplaceAll(text, "\n", "")) {
		t.Errorf("the text is not kept whole: %q", got)
	}
	if exact := DialogText(strings.Repeat("y", MostRun)); exact != strings.Repeat("y", MostRun) {
		t.Errorf("a run of MostRun characters is broken: %q", exact)
	}
}

// TestShownSpellsOutThenCutsBetweenTwoCharacters: a line of someone else's output is spelled out
// before it is cut, the cut falls between two of its characters (a spelling is never cut), and a
// cut line is the bound's characters at most, `…` ending it.
func TestShownSpellsOutThenCutsBetweenTwoCharacters(t *testing.T) {
	for _, tc := range []struct{ line, want string }{
		{"", ""},
		{"court", "court"},
		// At the bound a line is whole; one character more, it is cut to the bound, `…` ending it.
		{strings.Repeat("x", 240), strings.Repeat("x", 240)},
		{strings.Repeat("x", 241), strings.Repeat("x", 239) + "…"},
		{strings.Repeat("x", 1<<20), strings.Repeat("x", 239) + "…"},
		// Spelled out before the cut: 60 control characters are 240 characters, whole; one more is
		// cut after 59, a spelling never in two. A format character is six.
		{strings.Repeat("\x01", 60), strings.Repeat(`\x01`, 60)},
		{strings.Repeat("\x01", 61), strings.Repeat(`\x01`, 59) + "…"},
		{strings.Repeat("\u202e", 40), strings.Repeat("\\u202e", 40)},
		{strings.Repeat("\u202e", 41), strings.Repeat("\\u202e", 39) + "…"},
		{"ligne \x1b[2J " + strings.Repeat("é", 226), "ligne \\x1b[2J " + strings.Repeat("é", 226)},
		{"ligne \x1b[2J " + strings.Repeat("é", 227), "ligne \\x1b[2J " + strings.Repeat("é", 225) + "…"},
		// What shows as itself is cut as a letter is: an ideograph, an emoji, a combining mark.
		{strings.Repeat("中", 241), strings.Repeat("中", 239) + "…"},
		{strings.Repeat("\U0001F600", 241), strings.Repeat("\U0001F600", 239) + "…"},
		{strings.Repeat("e\u0301", 200), strings.Repeat("e\u0301", 119) + "e…"},
		// A byte that is no UTF-8 is one character, U+FFFD, as Printable reads it.
		{"a\xff" + strings.Repeat("x", 300), "a�" + strings.Repeat("x", 237) + "…"},
		{"a\xff\xff" + strings.Repeat("x", 300), "a�" + strings.Repeat("x", 237) + "…"},
	} {
		if got := Shown(tc.line, 240); got != tc.want {
			t.Errorf("%.16q… gives %d characters ending %q: %d ending %q were looked for", tc.line, utf8.RuneCountInString(got), ending(got), utf8.RuneCountInString(tc.want), ending(tc.want))
		}
	}
	// A bound of one character.
	for _, tc := range []struct{ line, want string }{{"", ""}, {"x", "x"}, {"xy", "…"}, {"\x01", "…"}} {
		if got := Shown(tc.line, 1); got != tc.want {
			t.Errorf("%.8q within one character gives %q: %q were looked for", tc.line, got, tc.want)
		}
	}
}

// ending is how a compared text ends.
func ending(text string) string {
	chars := []rune(text)
	if len(chars) > 8 {
		return string(chars[len(chars)-8:])
	}
	return text
}

func TestFoldersOfACommandLine(t *testing.T) {
	got, err := FoldersOf([]string{"--flag", "/a/b/", "rel", ""}, "/w")
	if err != nil || !reflect.DeepEqual(got, []string{"/a/b", "/w/rel"}) {
		t.Errorf("got %v, %v", got, err)
	}
	if _, err := FoldersOf([]string{"rel"}, ""); err == nil {
		t.Error("a relative folder without a known working directory is taken")
	}
	if _, err := FoldersOf([]string{"/a\x00b"}, "/"); err == nil {
		t.Error("a folder with a null byte is taken")
	}
	many := make([]string, MostFolders+1)
	for at := range many {
		many[at] = "/f"
	}
	if _, err := FoldersOf(many, "/"); err == nil {
		t.Error("more folders than the bound are taken")
	}
}

func TestTheLoggerSpellsOutAndCutsEveryLine(t *testing.T) {
	var out bytes.Buffer
	logger := NewLogger(&out)
	logger.Error("a\x1b[2Jb\nc\rd\u202e")
	logger.Info(strings.Repeat("x", 1<<20))
	lines := strings.Split(strings.TrimSuffix(out.String(), "\n"), "\n")
	if len(lines) != 2 {
		t.Fatalf("%d lines, where 2 are written: %q", len(lines), out.String())
	}
	if lines[0] != `sepia-desktop: error: a\x1b[2Jb\x0ac\x0dd\u202e` {
		t.Errorf("a line of control characters is written %q", lines[0])
	}
	if count := utf8.RuneCountInString(lines[1]); count > len("sepia-desktop: info: ")+MostLogLine {
		t.Errorf("a line of 1 MiB is written with %d characters", count)
	}
}

func TestTheLoggersFatalWritesItsLineAndReturns(t *testing.T) {
	var out bytes.Buffer
	NewLogger(&out).Fatal("x\x07")
	if out.String() != "sepia-desktop: fatal: x\\x07\n" {
		t.Errorf("Fatal writes %q", out.String())
	}
}

// TestTheLoggerHasTheMethodsOfWailsLogger reads the interface Wails names its logger by, in the
// module the desktop requires, and holds the logger's methods to it.
func TestTheLoggerHasTheMethodsOfWailsLogger(t *testing.T) {
	out, err := exec.Command("go", "env", "GOMODCACHE").Output()
	if err != nil {
		t.Fatalf("go env GOMODCACHE: %v", err)
	}
	file := filepath.Join(strings.TrimSpace(string(out)), "github.com", "wailsapp", "wails", "v2@v2.14.0", "pkg", "logger", "logger.go")
	if _, err := os.Stat(file); err != nil {
		t.Fatalf("Wails' logger is not in the module cache: %v", err)
	}
	parsed, err := parser.ParseFile(token.NewFileSet(), file, nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var wanted []string
	ast.Inspect(parsed, func(node ast.Node) bool {
		if spec, ok := node.(*ast.TypeSpec); ok && spec.Name.Name == "Logger" {
			for _, method := range spec.Type.(*ast.InterfaceType).Methods.List {
				kind := method.Type.(*ast.FuncType)
				if len(kind.Params.List) != 1 || kind.Results != nil {
					t.Errorf("Wails' %s is no func(string)", method.Names[0].Name)
				}
				wanted = append(wanted, method.Names[0].Name)
			}
		}
		return true
	})
	var have []string
	kind := reflect.TypeOf(&Logger{})
	for at := 0; at < kind.NumMethod(); at++ {
		method := kind.Method(at)
		if method.Type.NumIn() == 2 && method.Type.In(1).Kind() == reflect.String && method.Type.NumOut() == 0 {
			have = append(have, method.Name)
		}
	}
	sort.Strings(wanted)
	sort.Strings(have)
	if len(wanted) == 0 || !reflect.DeepEqual(wanted, have) {
		t.Errorf("Wails' logger has %v, the desktop's %v", wanted, have)
	}
}
