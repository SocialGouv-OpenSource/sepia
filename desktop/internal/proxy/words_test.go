package proxy

import (
	"net/http/httptest"
	"sepia/carrier/instance"
	"strings"
	"testing"
)

func TestViewsAndNativeLanguageFollowTheLiveChoice(t *testing.T) {
	for _, system := range []string{"en", "fr"} {
		p := New("system", "system", system)
		for _, choice := range []string{"system", "fr", "en", "system"} {
			if err := p.SetLanguage(choice); err != nil {
				t.Fatal(err)
			}
			spoken := choice
			if choice == "system" {
				spoken = system
			}
			if p.SpokenLanguage() != spoken {
				t.Fatal("native language ignored the live choice")
			}
			for name, key := range map[string]string{"starting.html": "desktop.starting", "broken.html": "desktop.broken", "ended.html": "desktop.ended", "refused.html": "desktop.refused"} {
				w := httptest.NewRecorder()
				p.view(w, 200, name)
				body := w.Body.String()
				if !strings.Contains(body, `lang="`+spoken+`"`) || !strings.Contains(body, instance.Text(spoken, key, nil)) || strings.Contains(body, "{{message}}") {
					t.Fatalf("%s/%s: %s", choice, name, body)
				}
			}
		}
	}
}
