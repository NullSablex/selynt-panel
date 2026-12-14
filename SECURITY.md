# Security policy

**English** · [Português](SECURITY.pt-BR.md)

## How to report

**Do not open a public issue for a security flaw.**

Use this repository's [private vulnerability reporting][priv]
(*Security* tab → *Report a vulnerability*). The channel is private between
the reporter and the maintainer, and lets the advisory be published together
with the fix.

[priv]: https://github.com/NullSablex/selynt-panel/security/advisories/new

When reporting, it helps to include: the plugin version, the DirectAdmin and
web server versions, what was expected and what happened, and the steps to
reproduce.

The project is maintained by one person, with no on-call: there is no
guaranteed response time. Security reports take priority over the rest of the
queue, and an answer comes as soon as possible.

## Scope

The plugin runs under DirectAdmin's CGI and talks to `core-selynt`, which is
setuid root. Of particular interest is any path that allows:

- one account to read or operate another's applications, files or state;
- reaching the `admin/` endpoints without being an administrator;
- injecting content into the panel pages (XSS) or forging a cross-origin
  request;
- making the plugin invoke the binary with a caller-controlled value that the
  binary treats as trusted.

Flaws that require prior root access are out of scope.

Vulnerabilities in the binary should be reported at
[core-selynt](https://github.com/NullSablex/core-selynt/security/advisories/new),
which is where the fix ships.

## Disclosure

The fix ships before the technical details. Once the fixed release is out, the
advisory is published with credit to the reporter, unless asked otherwise.
