export const mutations = [
 {name:"S1 cumulative worker token ceiling",file:"supervisor/worker-config.ts",find:"model.maxTokens > 1_000_000",replace:"false",expect:"worker configuration rejects token caps outside broker admission",tests:["test/worker-config.test.ts"]},
 {name:"S1 cumulative worker null model",file:"supervisor/worker-config.ts",find:'if (!model || typeof model !== "object") return bad();',replace:'',expect:"worker configuration rejects token caps outside broker admission",tests:["test/worker-config.test.ts"]},
 {name:"S1 cumulative bootstrap canonical authority",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:'!filepath.IsAbs(name) || filepath.Clean(name) != name',replace:'(!filepath.IsAbs(name) || filepath.Clean(name) != name) && false',runner:"go",expect:"TestBootstrapAuthoritiesStayOutsideOvermounts"},
 {name:"S1 cumulative bootstrap control characters",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:'strings.ContainsAny(name, "\\x00\\r\\n")',replace:'false',runner:"go",expect:"TestBootstrapAuthoritiesStayOutsideOvermounts"},
 {name:"S1 cumulative bootstrap hidden authority",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:'name == root || strings.HasPrefix(name, root+"/")',replace:'name == root && strings.HasPrefix(name, root+"/")',runner:"go",expect:"TestBootstrapAuthoritiesStayOutsideOvermounts"},

  {
    "name": "S1 auto delegation 1 value != \"auto\"",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "value != \"auto\"",
    "replace": "false",
    "runner": "go",
    "expect": "TestAutomaticDelegationOnlyResolvesExplicitAuto"
  },
  {
    "name": "S1 auto delegation 2 len(fields) != 4",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "len(fields) != 4",
    "replace": "false",
    "runner": "go",
    "expect": "TestAutomaticDelegationOnlyResolvesExplicitAuto"
  },
  {
    "name": "S1 auto delegation 3 string(fields[\"version\"]) != \"1\"",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "string(fields[\"version\"]) != \"1\"",
    "replace": "false",
    "runner": "go",
    "expect": "TestAutomaticDelegationOnlyResolvesExplicitAuto"
  },
  {
    "name": "S1 auto delegation 4 []uint32{pid}",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "[]uint32{pid}",
    "replace": "[]uint32{pid+1}",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 5 dbus.MakeVariant(true)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "dbus.MakeVariant(true)",
    "replace": "dbus.MakeVariant(false)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 6 uint64(4 << 30)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(4 << 30)",
    "replace": "uint64(8 << 30)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 7 uint64(0)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(0)",
    "replace": "uint64(1)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 8 uint64(1024)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(1024)",
    "replace": "uint64(2048)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 9 uint64(2_000_000)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(2_000_000)",
    "replace": "uint64(4_000_000)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 10 uint64(100_000)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(100_000)",
    "replace": "uint64(200_000)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 11 uint64(3_600_000_000)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uint64(3_600_000_000)",
    "replace": "uint64(7_200_000_000)",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 12 if bus.CallWithContext(ctx, \"org.freedesktop.DBus.GetC",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "if bus.CallWithContext(ctx, \"org.freedesktop.DBus.GetConnectionUnixProcessID\", 0, names[0]).Store(&pid) != nil || pid != uint32(os.Getpid())",
    "replace": "if bus.CallWithContext(ctx, \"org.freedesktop.DBus.GetConnectionUnixProcessID\", 0, names[0]).Store(&pid) != nil || false",
    "runner": "go",
    "expect": "TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority"
  },
  {
    "name": "S1 auto delegation 13 uid != uint32(os.Getuid())",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "uid != uint32(os.Getuid())",
    "replace": "false",
    "runner": "go",
    "expect": "TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority"
  },
  {
    "name": "S1 auto delegation 14 delegated.Value() != true",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "delegated.Value() != true",
    "replace": "(delegated.Value() != true) && false",
    "runner": "go",
    "expect": "TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority"
  },
  {
    "name": "S1 auto delegation 15 transient.Value() != true",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "transient.Value() != true",
    "replace": "(transient.Value() != true) && false",
    "runner": "go",
    "expect": "TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority"
  },
  {
    "name": "S1 auto delegation 16 active.Value() == \"active\"",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "active.Value() == \"active\"",
    "replace": "active.Value() != \"failed\"",
    "runner": "go",
    "expect": "TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority"
  },
  {
    "name": "S1 auto delegation 17 procs != id",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "procs != id",
    "replace": "false",
    "runner": "go",
    "expect": "TestDelegationNeverMovesOthersOrEnablesAncestor"
  },
  {
    "name": "S1 auto delegation 18 !hasControllers(controllers)",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "!hasControllers(controllers)",
    "replace": "(!hasControllers(controllers)) && false",
    "runner": "go",
    "expect": "TestDelegationNeverMovesOthersOrEnablesAncestor"
  },
  {
    "name": "S1 auto delegation 19 kind != \"domain\"",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "kind != \"domain\"",
    "replace": "(kind != \"domain\") && false",
    "runner": "go",
    "expect": "TestDelegationNeverMovesOthersOrEnablesAncestor"
  },
  {
    "name": "S1 auto delegation 20 got != want",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "got != want",
    "replace": "got != want && false",
    "runner": "go",
    "expect": "TestDelegationNeverMovesOthersOrEnablesAncestor"
  },
  {
    "name": "S1 auto delegation 21 procs != \"\"",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "procs != \"\"",
    "replace": "false",
    "runner": "go",
    "expect": "TestDelegationNeverMovesOthersOrEnablesAncestor"
  },
  {
    "name": "S1 auto delegation 22 filepath.Clean(relative) == relative",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "filepath.Clean(relative) == relative",
    "replace": "true",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 23 filepath.Base(relative) == unit",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "filepath.Base(relative) == unit",
    "replace": "true",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 24 !strings.ContainsAny(relative, \"\\x00\\r\\n\")",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "!strings.ContainsAny(relative, \"\\x00\\r\\n\")",
    "replace": "true",
    "runner": "go",
    "expect": "TestScopePlanMovesOnlyOwnerWithFiniteBudgets"
  },
  {
    "name": "S1 auto delegation 25 if result != \"\" {",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "if result != \"\" {",
    "replace": "if false {",
    "runner": "go",
    "expect": "TestUnifiedMembershipAcceptsHybridButNotAmbiguousHierarchy"
  },
  {
    "name": "S1 auto delegation 26 strings.HasPrefix(line, \"0::\")",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "strings.HasPrefix(line, \"0::\")",
    "replace": "strings.Contains(line, \":\")",
    "runner": "go",
    "expect": "TestUnifiedMembershipAcceptsHybridButNotAmbiguousHierarchy"
  },
  {
    "name": "S1 auto delegation 27 len(b) > 4096",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "len(b) > 4096",
    "replace": "false",
    "runner": "go",
    "expect": "TestDelegationControlReadsAreBoundedAndNeverFollowLinks"
  },
  {
    "name": "S1 auto delegation 30 final control inode without symlink resolution",
    "file": "carrier/delegation/delegation_linux_amd64.go",
    "find": "func openControl(root *os.Root, name string, flags int) (*os.File, error) {\n\tbefore, e := root.Lstat(name)\n\tif e != nil || !before.Mode().IsRegular() {\n\t\treturn nil, ErrUnavailable\n\t}\n\tf, e := root.OpenFile(name, flags|syscall.O_NOFOLLOW, 0)\n\tif e != nil {\n\t\treturn nil, e\n\t}\n\tafter, e := f.Stat()\n\tif e != nil || !os.SameFile(before, after) {\n\t\tf.Close()\n\t\treturn nil, ErrUnavailable\n\t}\n\treturn f, nil\n}\n",
    "replace": "func openControl(root *os.Root,name string,flags int)(*os.File,error){return root.OpenFile(name,flags,0)}\n",
    "runner": "go",
    "expect": "TestDelegationControlReadsAreBoundedAndNeverFollowLinks"
  }
];
