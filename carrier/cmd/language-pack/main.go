package main

import (
	"os"
	"sepia/carrier/languageassets"
)

func main() {
	if len(os.Args) != 3 {
		os.Stderr.WriteString("usage: language-pack <pinned pyright archive> <new output directory>\n")
		os.Exit(2)
	}
	f, err := os.Open(os.Args[1])
	if err != nil {
		os.Exit(1)
	}
	defer f.Close()
	if languageassets.ExtractPyright(f, os.Args[2]) != nil {
		os.Stderr.WriteString("language asset refused\n")
		os.Exit(1)
	}
}
