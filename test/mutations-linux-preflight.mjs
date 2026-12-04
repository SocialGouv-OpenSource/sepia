// Diagnostic capability guards; no worker policy is enabled by this lot.
export const mutations = [
  {
    "name": "H0 preflight accepts missing NoNewPrivileges",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.NoNewPrivileges {\n\t\treturn refusal(\"no-new-privileges\")",
    "replace": "if false && !facts.NoNewPrivileges {\n\t\treturn refusal(\"no-new-privileges\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing CapabilitiesDropped",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.CapabilitiesDropped {\n\t\treturn refusal(\"capabilities\")",
    "replace": "if false && !facts.CapabilitiesDropped {\n\t\treturn refusal(\"capabilities\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing MarkerDenied",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.MarkerDenied {\n\t\treturn refusal(\"seccomp-marker\")",
    "replace": "if false && !facts.MarkerDenied {\n\t\treturn refusal(\"seccomp-marker\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing NestedUserDenied",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.NestedUserDenied {\n\t\treturn refusal(\"nested-user-namespace\")",
    "replace": "if false && !facts.NestedUserDenied {\n\t\treturn refusal(\"nested-user-namespace\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing PrivateEnvironment",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.PrivateEnvironment {\n\t\treturn refusal(\"environment\")",
    "replace": "if false && !facts.PrivateEnvironment {\n\t\treturn refusal(\"environment\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing PrivateWritable",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.PrivateWritable {\n\t\treturn refusal(\"private-writes\")",
    "replace": "if false && !facts.PrivateWritable {\n\t\treturn refusal(\"private-writes\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing ProbeReadOnly",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.ProbeReadOnly {\n\t\treturn refusal(\"read-only-runtime\")",
    "replace": "if false && !facts.ProbeReadOnly {\n\t\treturn refusal(\"read-only-runtime\")",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts missing namespaces",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "len(facts.Namespaces) != len(namespaceNames)",
    "replace": "false",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts inherited namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "facts.Namespaces[name] == parent[name]",
    "replace": "false",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts malformed namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "!namespaceIdentity(name, facts.Namespaces[name])",
    "replace": "false",
    "expect": "TestPreflightRejectsIncompleteEvidence",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts leading zero identity",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "strconv.FormatUint(inode, 10) == number",
    "replace": "true",
    "expect": "TestPreflightNamespaceIdentityGrammar",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts excess output",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "len(p) > 8192-b.Len()",
    "replace": "false",
    "expect": "TestPreflightBoundsDiagnosticOutput",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts unknown fields",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "decoder.DisallowUnknownFields()",
    "replace": "// unknown fields accepted",
    "expect": "TestPreflightStrictDiagnosticGrammar",
    "runner": "go"
  },
  {
    "name": "H0 preflight accepts trailing response",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "decoder.Decode(&extra) != io.EOF",
    "replace": "false && decoder.Decode(&extra) != io.EOF",
    "expect": "TestPreflightStrictDiagnosticGrammar",
    "runner": "go"
  },
  {
    "name": "H0 preflight drops its own deadline",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "context.WithTimeout(ctx, 5*time.Second)",
    "replace": "context.WithTimeout(ctx, 20*time.Second)",
    "expect": "TestPreflightOwnDeadline",
    "runner": "go"
  },
  {
    "name": "H0 preflight retains net namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--unshare-net\",",
    "replace": "",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight retains pid namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--unshare-pid\",",
    "replace": "",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight retains ipc namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--unshare-ipc\",",
    "replace": "",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight retains uts namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--unshare-uts\",",
    "replace": "",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight retains cgroup namespace",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--unshare-cgroup\",",
    "replace": "",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight omits diagnostic filter marker",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "K: 0x00050000 | uint32(syscall.EACCES)",
    "replace": "K: 0x7fff0000 | uint32(0)",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight mounts runtime writable",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "\"--ro-bind\", probe, \"/probe\"",
    "replace": "\"--bind\", probe, \"/probe\"",
    "expect": "TestPreflightRealNamespacesAndSeccomp",
    "runner": "go"
  },
  {
    "name": "H0 preflight acts before diagnostic boundary",
    "file": "carrier/isolation/preflight_linux_amd64.go",
    "find": "if !facts.MarkerDenied || !facts.NoNewPrivileges || !facts.CapabilitiesDropped || !facts.PrivateEnvironment {",
    "replace": "if false && (!facts.MarkerDenied || !facts.NoNewPrivileges || !facts.CapabilitiesDropped || !facts.PrivateEnvironment) {",
    "expect": "TestObserveRefusesOutsideDiagnosticBoundary",
    "runner": "go"
  }
];
