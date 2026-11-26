package instance

// What the server prints: each line to the journal with the code of an address cut, and the
// latest one-time address held in memory alone.

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
	"sync"
)

// ServerOutput is the reading of the server's two outputs: each line goes to the journal with
// the code of an address cut, and an address the server prints is held as the latest, the
// first one told to the launcher without waiting.
type ServerOutput struct {
	sync.Mutex
	Journal *os.File
	Latest  *CurrentAddress
	First   chan string
}

// Read reads one output of the server to its end. addresses says whether its lines may be the
// addresses of the interface: the server prints them on its standard output alone.
func (output *ServerOutput) Read(source io.Reader, addresses bool) {
	lines := bufio.NewReaderSize(source, 64*1024)
	for {
		line, cut, err := nextLine(lines)
		if cut {
			fmt.Fprintf(os.Stderr, "sepia: une ligne de plus de %d octets est sortie du serveur ; elle est tronquée dans le journal, et la suite est lue quand même\n", maxLine)
		}
		if line != "" || err == nil {
			output.Lock()
			fmt.Fprintln(output.Journal, Redacted(line))
			output.Unlock()
		}
		if addresses && SepiaAddress.MatchString(line) {
			output.Latest.Hold(line)
			select {
			case output.First <- line:
			default:
			}
		}
		if err != nil {
			return
		}
	}
}

// CurrentAddress is the one-time address a supervisor holds: the last one the server printed,
// which a page has not used yet. Guarded by a mutex: the tee fills it, the reopening socket reads
// it, and a supervisor whose server ended clears it, so that no `open` reaches a dead server.
type CurrentAddress struct {
	sync.Mutex
	line string
}

func (current *CurrentAddress) Hold(line string) {
	current.Lock()
	defer current.Unlock()
	current.line = line
}

func (current *CurrentAddress) Held() string {
	current.Lock()
	defer current.Unlock()
	return current.line
}

// Clear forgets the address held: the server that printed it has ended.
func (current *CurrentAddress) Clear() {
	current.Lock()
	defer current.Unlock()
	current.line = ""
}

// nextLine reads one line of the server's output, whatever its length: what a line holds past
// the bound is said by cut, and dropped, and the reading goes on at the line's end. Only the
// end of the output, or its breaking, ends what the caller reads.
func nextLine(source *bufio.Reader) (line string, cut bool, err error) {
	var kept []byte
	for {
		chunk, readErr := source.ReadSlice('\n')
		if len(kept)+len(chunk) > maxLine {
			cut = true
			if room := maxLine - len(kept); room > 0 {
				if room > len(chunk) {
					room = len(chunk)
				}
				kept = append(kept, chunk[:room]...)
			}
		} else {
			kept = append(kept, chunk...)
		}
		if readErr == bufio.ErrBufferFull {
			continue
		}
		return strings.TrimRight(string(kept), "\n"), cut, readErr
	}
}

// oneTimeCode is a code of the server wherever it stands in a line: `#` and the 43 characters
// of base64url that secret() makes of 32 bytes, or more.
var oneTimeCode = regexp.MustCompile(`#[A-Za-z0-9_-]{43,}`)

// Redacted keeps the shape of a one-time address a line holds, and cuts the code a page
// trades for its key, wherever it stands: the journal must stay useful to read, and give
// nothing away.
func Redacted(line string) string {
	line = oneTimeCode.ReplaceAllString(line, "#…")
	if at := strings.Index(line, "/#"); at >= 0 {
		return line[:at+2] + "…"
	}
	return line
}
