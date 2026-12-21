package main

import (
	"errors"
	"os"
	"unsafe"

	"golang.org/x/sys/windows"
)

func arm() (func(), error) {
	// Only this process holds the unnamed job handle. The engine is still
	// waiting at its startup barrier, so every worker will inherit the job.
	engine, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(os.Getppid()))
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(engine)
	var start, parent, exit, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(engine, &parent, &exit, &kernel, &user); err != nil {
		return nil, err
	}
	if err := windows.GetProcessTimes(windows.CurrentProcess(), &start, &exit, &kernel, &user); err != nil {
		return nil, err
	}
	if parent.Nanoseconds() >= start.Nanoseconds() {
		return nil, errors.New("engine identity changed")
	}
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, err
	}
	end := func() { windows.CloseHandle(job) }
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		end()
		return nil, err
	}
	if err = windows.AssignProcessToJobObject(job, engine); err != nil {
		end()
		return nil, err
	}
	return end, nil
}
