package bridge

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestOneFolderDialogIsOpenAtATime(t *testing.T) {
	var open, most atomic.Int32
	release := make(chan struct{})
	picker := &Picker{Open: func() (string, error) {
		now := open.Add(1)
		defer open.Add(-1)
		if now > most.Load() {
			most.Store(now)
		}
		<-release
		return "/home/u/projet", nil
	}}
	var both sync.WaitGroup
	answers := make(chan string, 2)
	for range 2 {
		both.Add(1)
		go func() {
			defer both.Done()
			chosen, _ := picker.Pick()
			answers <- chosen
		}()
	}
	time.Sleep(200 * time.Millisecond)
	close(release)
	both.Wait()
	if most.Load() != 1 || <-answers != "/home/u/projet" || <-answers != "/home/u/projet" {
		t.Errorf("%d dialogs were open at once", most.Load())
	}
}

func TestAFolderTheDialogGivesIsHeldToWhatThePageWrites(t *testing.T) {
	for given, want := range map[string]bool{"": true, "/a b": true, "relative": false, "/a\u202eb": false} {
		picker := &Picker{Open: func() (string, error) { return given, nil }}
		if _, err := picker.Pick(); (err == nil) != want {
			t.Errorf("%q: %v", given, err)
		}
	}
}
