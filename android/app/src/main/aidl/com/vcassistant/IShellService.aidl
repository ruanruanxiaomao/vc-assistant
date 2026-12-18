package com.vcassistant;

// Shizuku UserService surface: runs policy-validated commands as the shell user.
interface IShellService {
    // Returns JSON: {exitCode, timedOut, truncated, output}.
    String exec(in String[] argv, int timeoutMs);
}
