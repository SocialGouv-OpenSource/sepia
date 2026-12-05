package main

import (
	"fmt"
	"os"
	"strconv"
	"syscall"
)

func main() {
	if len(os.Args) > 1 {
		n, e := strconv.Atoi(os.Args[1])
		if e != nil {
			os.Exit(3)
		}
		_, _, err := syscall.Syscall(syscall.SYS_FCNTL, uintptr(n), syscall.F_GETFD, 0)
		if err != syscall.EBADF {
			os.Exit(4)
		}
	}
	fmt.Println("sealed-original")
}
