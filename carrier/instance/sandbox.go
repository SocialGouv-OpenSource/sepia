package instance

// SandboxAdmission is evaluated before startup side effects or GUI reuse.
// Only absence selects the historical runtime. A required policy cannot be
// satisfied by the component probes or by an unprovisioned product runtime.
// This is an admission refusal, not an enabled sandbox or a user authorization.
func SandboxAdmission(value string, present bool) error {
	if !present {
		return nil
	}
	if value != "required" {
		return Error("sandbox.selection", nil)
	}
	return Error("sandbox.unavailable", nil)
}
