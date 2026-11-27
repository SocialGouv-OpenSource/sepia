package bridge

// The desktop's logger: what Wails hands its logger, a page's own logs included (any script of
// the main frame reaches the runtime's log at every level), written to the desktop's error
// output one line each, spelled out and cut. It has the method set of Wails' logger.Logger and
// imports nothing of Wails.

import (
	"io"
	"sync"
	"unicode/utf8"
)

// MostLogLine bounds a line the logger writes, in characters, once spelled out.
const MostLogLine = 512

// Logger writes each message on one line of its output.
type Logger struct {
	mu  sync.Mutex
	out io.Writer
}

// NewLogger is a logger that writes to out.
func NewLogger(out io.Writer) *Logger { return &Logger{out: out} }

// LogLine is a message as the logger writes it: its level, the message spelled out (a line end
// of the message too, so that a message is one line) and cut at MostLogLine characters.
func LogLine(level, message string) string {
	said := Printable(message)
	if utf8.RuneCountInString(said) > MostLogLine {
		runes := []rune(said)
		said = string(runes[:MostLogLine-1]) + "…"
	}
	return "sepia-desktop: " + level + ": " + said + "\n"
}

func (logger *Logger) write(level, message string) {
	logger.mu.Lock()
	defer logger.mu.Unlock()
	_, _ = io.WriteString(logger.out, LogLine(level, message))
}

func (logger *Logger) Print(message string) { logger.write("print", message) }

// Trace writes nothing: Wails writes at that level the result of every binding the page calls (a
// one-time code, a folder picked), and any script of the main frame may set the level to trace
// (`LS1`, limit (g) of ADR 0002).
func (logger *Logger) Trace(message string) {}

func (logger *Logger) Debug(message string)   { logger.write("debug", message) }
func (logger *Logger) Info(message string)    { logger.write("info", message) }
func (logger *Logger) Warning(message string) { logger.write("warning", message) }
func (logger *Logger) Error(message string)   { logger.write("error", message) }

// Fatal writes its line and returns: Wails ends the process with status 1 once it returns, with
// no handler of the desktop's run (limit (g) of ADR 0002).
func (logger *Logger) Fatal(message string) { logger.write("fatal", message) }
