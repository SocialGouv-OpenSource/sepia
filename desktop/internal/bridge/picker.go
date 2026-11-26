package bridge

// The folder dialog of the system, one at a time: Wails' folder and file dialogs answer on one
// channel, so that two dialogs open at once could take each other's answer.

import "sync"

// Picker opens the system's folder dialog for the page.
type Picker struct {
	mu sync.Mutex
	// Open opens the dialog and answers the folder chosen, "" when it was cancelled.
	Open func() (string, error)
}

// Pick opens the dialog while no other is open, and holds what it answers to what the page writes
// as it is (PickedFolder).
func (picker *Picker) Pick() (string, error) {
	picker.mu.Lock()
	defer picker.mu.Unlock()
	chosen, err := picker.Open()
	if err != nil {
		return "", err
	}
	return PickedFolder(chosen)
}
