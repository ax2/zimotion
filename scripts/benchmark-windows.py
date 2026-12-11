"""Run one M0 benchmark inside a Windows job and measure peak committed memory."""

import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import subprocess
import sys


class BasicLimits(ctypes.Structure):
    _fields_ = [
        ("per_process_time", ctypes.c_int64), ("per_job_time", ctypes.c_int64),
        ("limit_flags", wintypes.DWORD), ("min_working_set", ctypes.c_size_t),
        ("max_working_set", ctypes.c_size_t), ("active_process_limit", wintypes.DWORD),
        ("affinity", ctypes.c_size_t), ("priority", wintypes.DWORD),
        ("scheduling", wintypes.DWORD),
    ]


class ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("basic", BasicLimits), ("io_counters", ctypes.c_uint64 * 6),
        ("process_limit", ctypes.c_size_t), ("job_limit", ctypes.c_size_t),
        ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t),
    ]


def main():
    if sys.platform != "win32":
        raise SystemExit("This profiler uses Windows job objects.")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.QueryInformationJobObject.argtypes = [
        wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p,
    ]
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    job = kernel.CreateJobObjectW(None, None)
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        # Join before launching Node, so Chromium and FFmpeg inherit membership.
        if not kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess()):
            raise ctypes.WinError(ctypes.get_last_error())
        script = Path(__file__).with_name("benchmark.mjs")
        result = subprocess.run(
            ["node", str(script), *sys.argv[1:]], stdout=subprocess.PIPE,
            check=True, encoding="utf-8",
        )
        limits = ExtendedLimits()
        job_object_extended_limit_information = 9
        if not kernel.QueryInformationJobObject(
            job, job_object_extended_limit_information, ctypes.byref(limits),
            ctypes.sizeof(limits), None,
        ):
            raise ctypes.WinError(ctypes.get_last_error())
        report = json.loads(result.stdout)
        report["peakJobCommitBytes"] = limits.peak_job
        print(json.dumps(report, indent=2))
    finally:
        kernel.CloseHandle(job)


if __name__ == "__main__":
    main()
