/** U4 carrier: language selection, error identity and unchanged wire protocol. */
export const mutations = [
{
  "name": "u4-store display cap drops hidden causes",
  "file": "carrier/main.go",
  "find": "causes = append(causes, hidden.what)",
  "replace": "_ = hidden",
  "expect": "TestStoreRefusalKeepsAllCausesWhileBoundingPrintedDetails",
  "runner": "go"
},
  {
    "name": "u4-carrier catalogue is not registered",
    "file": "carrier/instance/words.go",
    "find": "[]map[string]Translation{desktopWords, carrierWords, storeWords}",
    "replace": "[]map[string]Translation{desktopWords, storeWords}",
    "expect": "TestCarrierMessagesFollowTheProcessChoice",
    "runner": "go"
  },
  {
    "name": "u4-carrier gui error ignores the process choice",
    "file": "carrier/gui.go",
    "find": "\t\treturn \"\", instance.Error(\"carrier.guiEmbedded\", map[string]any{\"value1\": chosen.Mode})\n",
    "replace": "\t\treturn \"\", fmt.Errorf(\"%s\", instance.Text(\"en\", \"carrier.guiEmbedded\", map[string]any{\"value1\": chosen.Mode}))\n",
    "expect": "TestCarrierMessagesFollowTheProcessChoice",
    "runner": "go"
  },
  {
    "name": "u4-carrier picker title is always English",
    "file": "carrier/launch.go",
    "find": "words := []string{\"--file-selection\", \"--directory\", \"--title\", instance.ProcessText(\"carrier.pickerTitle\", nil)}",
    "replace": "words := []string{\"--file-selection\", \"--directory\", \"--title\", instance.Text(\"en\",\"carrier.pickerTitle\", nil)}",
    "expect": "TestCarrierMessagesFollowTheProcessChoice",
    "runner": "go"
  },
  {
    "name": "u4-carrier localized errors lose their cause",
    "file": "carrier/instance/words-carrier.go",
    "find": "return &MessageError{Key: key, Params: params, source: cause}",
    "replace": "return &MessageError{Key: key, Params: params}",
    "expect": "TestInstanceErrorsCanFollowALiveChoiceWithoutLosingTheirCause",
    "runner": "go"
  },
  {
    "name": "u4-carrier private refusal loses its typed cause",
    "file": "carrier/instance/files.go",
    "find": "\t\treturn nil, WrappedError(\"carrier.privateStopped\", map[string]any{\"value1\": refused.parts[\"what\"], \"value2\": refused.parts[\"remedy\"]}, refused)\n",
    "replace": "\t\treturn nil, Error(\"carrier.privateStopped\", map[string]any{\"value1\": refused.parts[\"what\"], \"value2\": refused.parts[\"remedy\"]})\n",
    "expect": "TestInstanceErrorsCanFollowALiveChoiceWithoutLosingTheirCause",
    "runner": "go"
  },
  {
    "name": "u4-carrier nested file kind freezes the old language",
    "file": "carrier/instance/files.go",
    "find": "what = Error(\"carrier.folderKind\", nil)",
    "replace": "what = fmt.Errorf(\"%s\", ProcessText(\"carrier.folderKind\", nil))",
    "expect": "TestInstanceErrorsCanFollowALiveChoiceWithoutLosingTheirCause",
    "runner": "go"
  },
  {
    "name": "u4-carrier known protocol replies stay untranslated",
    "file": "carrier/instance/words-carrier.go",
    "find": "return Text(language, key, nil)",
    "replace": "return reply",
    "expect": "TestReopenRepliesAreTranslatedOnlyForPresentation",
    "runner": "go"
  },
  {
    "name": "u4-carrier self commands ignore their process language",
    "file": "carrier/main.go",
    "find": "\treturn say(instance.ProcessText(\"carrier.unknownCommand\", map[string]any{\"value1\": fmt.Sprintf(\"%q\", words[0]), \"value2\": ownCommandList()}))\n",
    "replace": "\treturn say(instance.Text(\"en\",\"carrier.unknownCommand\", map[string]any{\"value1\": fmt.Sprintf(\"%q\", words[0]), \"value2\": ownCommandList()}))\n",
    "expect": "TestCarrierProcessLanguageReachesSelfCommands",
    "runner": "go"
  },
  {
    "name": "u4-carrier reopen wire reason follows the process language",
    "file": "carrier/instance/reopen.go",
    "find": "InLanguage(err, \"fr\")",
    "replace": "err",
    "expect": "TestOpenLatestKeepsItsWireReasonFrenchAndItsDiagnosticLocal",
    "runner": "go"
  },
  {
    "name": "u4-store catalogue is not registered",
    "file": "carrier/instance/words.go",
    "find": "[]map[string]Translation{desktopWords, carrierWords, storeWords}",
    "replace": "[]map[string]Translation{desktopWords, carrierWords}",
    "expect": "TestStoreErrorsFollowLanguageAndKeepTheirCauses",
    "runner": "go"
  },
  {
    "name": "u4-store errors are frozen in English",
    "file": "carrier/store_words.go",
    "find": "return instance.Error(\"store.\"+key, storeParams(values...))",
    "replace": "return fmt.Errorf(\"%s\", instance.Text(\"en\", \"store.\"+key, storeParams(values...)))",
    "expect": "TestStoreErrorsFollowLanguageAndKeepTheirCauses",
    "runner": "go"
  },
  {
    "name": "u4-store exit errors lose their underlying cause",
    "file": "carrier/hold.go",
    "find": "cause, _ := e.message.(error)",
    "replace": "cause, _ := any(nil).(error)",
    "expect": "TestStoreErrorsFollowLanguageAndKeepTheirCauses",
    "runner": "go"
  },
  {
    "name": "u4-store verification details freeze their first language",
    "file": "carrier/verify.go",
    "find": "return storeCause(\"problem\", p.what, fmt.Sprintf(\"%q\", p.path), p.what)",
    "replace": "return storeCause(\"problem\", p.what, fmt.Sprintf(\"%q\", p.path), p.what.Error())",
    "expect": "TestStoreVerificationAndStartDiagnosticsUseOneLanguage",
    "runner": "go"
  },
  {
    "name": "u4-store kind presentation is always English",
    "file": "carrier/store_words.go",
    "find": "return storeError(\"kind.\" + kind)",
    "replace": "return fmt.Errorf(\"%s\", instance.Text(\"en\", \"store.kind.\"+kind, nil))",
    "expect": "TestStoreVerificationAndStartDiagnosticsUseOneLanguage",
    "runner": "go"
  },
  {
    "name": "u4-store gc reports a held store only in English",
    "file": "carrier/gc.go",
    "find": "return false, storeCause(\"running\", err)",
    "replace": "return false, errors.New(\"in use: a pi runs from it\")",
    "expect": "TestStoreGCReportsItsHeldStoreInBothLanguages",
    "runner": "go"
  },
  {
    "name": "u4-store direct diagnostics ignore the process language",
    "file": "carrier/store_words.go",
    "find": "return instance.ProcessText(\"store.\"+key, storeParams(values...))",
    "replace": "return instance.Text(\"en\", \"store.\"+key, storeParams(values...))",
    "expect": "TestStoreOptionsVersionsAndDefaultsAreLocalized",
    "runner": "go"
  },
  {
    "name": "u4-store defaults hide the original file error",
    "file": "carrier/defaults.go",
    "find": "storeCause(\"defaultsRead\", err, from, err)",
    "replace": "storeError(\"defaultsRead\", from, err)",
    "expect": "TestStoreOptionsVersionsAndDefaultsAreLocalized",
    "runner": "go"
  },
  {
    "name": "u4-store archive read errors lose their sentinel",
    "file": "carrier/extract.go",
    "find": "storeCause(\"archiveRead\", err, err)",
    "replace": "storeError(\"archiveRead\", err)",
    "expect": "TestStoreNestedErrorsKeepArchiveAndJSONIdentity",
    "runner": "go"
  },
  {
    "name": "u4-store validation uses a translated file ID",
    "file": "carrier/verify.go",
    "find": "return \"file\"",
    "replace": "return \"fichier\"",
    "expect": "TestStoreVerificationAndStartDiagnosticsUseOneLanguage",
    "runner": "go"
  }
];
