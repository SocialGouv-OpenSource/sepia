package instance

// Texts shared by the carrier and the desktop. The language is supplied by the caller so a
// desktop can follow its live choice without changing the environment of running children.
import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
)

type Translation struct{ EN, FR string }

var catalogues = []map[string]Translation{desktopWords, carrierWords, storeWords}
var placeholders = regexp.MustCompile(`\{[a-zA-Z][a-zA-Z0-9]*\}`)

// ProcessLanguage resolves an explicit process choice before its locale, without global state.
func ProcessLanguage(environment []string) string {
	language, err := LanguageOf(lookup(environment, "SEPIA_LANGUAGE"), environment)
	if err != nil {
		return "en"
	}
	return language
}

// ProcessText is for a launcher's own output; a live desktop supplies its choice to Text instead.
func ProcessText(key string, params map[string]any) string {
	return Text(ProcessLanguage(os.Environ()), key, params)
}

// MessageError keeps a refusal's identity until its UI chooses the language.
type MessageError struct {
	Key      string
	Params   map[string]any
	language string
	source   error
}

func (e *MessageError) Unwrap() error { return e.source }
func (e *MessageError) Error() string {
	language := e.language
	if language == "" {
		language = ProcessLanguage(os.Environ())
	}
	return Text(language, e.Key, e.Params)
}
func Error(key string, params map[string]any) error { return &MessageError{Key: key, Params: params} }
func InLanguage(err error, language string) error {
	var message *MessageError
	if errors.As(err, &message) {
		copy := *message
		copy.language = language
		copy.source = err
		return &copy
	}
	return err
}

// WithLanguage gives only future children the resolved choice, preserving the caller's slice.
func WithLanguage(environment []string, language string) []string {
	if language != "fr" {
		language = "en"
	}
	result := make([]string, 0, len(environment)+1)
	for _, entry := range environment {
		if !strings.HasPrefix(entry, "SEPIA_LANGUAGE=") {
			result = append(result, entry)
		}
	}
	return append(result, "SEPIA_LANGUAGE="+language)
}

// Text renders named parameters once: braces in a supplied value are not interpreted again.
// English is the base and fallback. An unknown key stays visible for diagnosis.
func Text(language, key string, params map[string]any) string {
	var text string
	for _, catalog := range catalogues {
		if entry, found := catalog[key]; found {
			text = entry.EN
			if language == "fr" && entry.FR != "" {
				text = entry.FR
			}
			break
		}
	}
	if text == "" {
		return key
	}
	return placeholders.ReplaceAllStringFunc(text, func(mark string) string {
		if value, found := params[mark[1:len(mark)-1]]; found {
			if err, ok := value.(error); ok {
				value = InLanguage(err, language)
			}
			return fmt.Sprint(value)
		}
		return mark
	})
}
