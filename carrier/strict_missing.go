//go:build !sepia_strict || !linux || !amd64

package main

const strictAvailable = false

func strictLaunch([]string) int { return 78 }
