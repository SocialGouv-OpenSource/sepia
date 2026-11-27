//go:build desktop && !webkit2_41

package main

// The navigation policy of the window (navigation.go) is written against WebKitGTK 4.1, the one the
// desktop links (`task desktop`, `desktop:check`): a build without the tag webkit2_41 stops here.
var _ = theDesktopIsBuiltWithTheTagWebkit2_41
