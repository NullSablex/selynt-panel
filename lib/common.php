<?php
declare(strict_types=1);

define('SELYNT_VERSION',    '1.2.0');
define('SELYNT_BIN',        dirname(__DIR__) . '/bin/core-selynt');
define('SELYNT_PLUGIN_DIR', dirname(__DIR__));

require_once __DIR__ . '/i18n.php';

function selynt_debug_mode(): bool {
    return getenv('SELYNT_DEBUG') !== false
        || file_exists(SELYNT_PLUGIN_DIR . '/etc/debug');
}

/**
 * Resolves the current user's real home.
 * Chain: posix_getpwnam(USERNAME) → /home/$USERNAME → posix_geteuid → HOME env.
 * Kept robust for DirectAdmin's CGI context, where some of these may be missing.
 */
function selynt_home(): string {
    $u = trim((string)getenv('USERNAME'));
    if ($u !== '') {
        if (function_exists('posix_getpwnam')) {
            $pw = @posix_getpwnam($u);
            if (is_array($pw) && isset($pw['dir']) && (string)$pw['dir'] !== '') {
                return rtrim($pw['dir'], '/');
            }
        }
        return '/home/' . $u;
    }
    // Empty USERNAME: resolve from the process's real eUID
    if (function_exists('posix_getpwuid') && function_exists('posix_geteuid')) {
        $pw = @posix_getpwuid(@posix_geteuid());
        if (is_array($pw) && isset($pw['dir']) && (string)$pw['dir'] !== '') {
            return rtrim($pw['dir'], '/');
        }
    }
    return rtrim((string)getenv('HOME'), '/');
}

function selynt_run(array $args): array {
    if (!is_executable(SELYNT_BIN)) {
        return ['ok' => false, 'error' => 'binary_missing', 'message' => selynt_t('errors.binary_missing')];
    }

    $home = selynt_home();
    if ($home === '') {
        return ['ok' => false, 'error' => 'home_not_found', 'message' => selynt_t('errors.home_not_found')];
    }

    $debug     = selynt_debug_mode();
    $username  = selynt_username();
    $state_dir = '/var/lib/selynt_panel/' . $username;

    // Passes HOME, USERNAME and SELYNT_STATE_DIR explicitly to the binary.
    // HOME: so the binary resolves the apps' cwd in the user's home.
    // USERNAME: so the binary resolves the real user's uid/gid (privilege drop).
    $cmd  = 'HOME=' . escapeshellarg($home);
    $cmd .= ' USERNAME=' . escapeshellarg($username);
    $cmd .= ' SELYNT_STATE_DIR=' . escapeshellarg($state_dir);
    $cmd .= ' SELYNT_LOCALE=' . escapeshellarg(selynt_locale());
    $cmd .= ' ' . SELYNT_BIN;
    foreach ($args as $arg) {
        $cmd .= ' ' . escapeshellarg((string)$arg);
    }

    // proc_open: captures stdout and stderr without depending on any external file.
    $desc = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];
    $proc = @proc_open($cmd, $desc, $pipes);
    if (!is_resource($proc)) {
        return ['ok' => false, 'error' => 'exec_failed', 'message' => selynt_t('errors.exec_failed')];
    }
    fclose($pipes[0]);
    $stdout = stream_get_contents($pipes[1]); fclose($pipes[1]);
    $stderr = stream_get_contents($pipes[2]); fclose($pipes[2]);
    if ($stdout === false) $stdout = '';
    if ($stderr === false) $stderr = '';
    $exit_code = proc_close($proc);

    $result = json_decode($stdout, true);
    if (!is_array($result)) {
        // Always shows what came from the binary — without depending on debug mode
        return [
            'ok'      => false,
            'error'   => 'binary_error',
            'message' => $stdout !== '' ? $stdout : ($stderr !== '' ? $stderr : selynt_t('errors.no_output', ['exit' => $exit_code])),
            'exit'    => $exit_code,
        ];
    }
    return $result;
}

function selynt_json(array $data, int $code = 200): void {
    $texts = [200 => 'OK', 201 => 'Created', 400 => 'Bad Request', 405 => 'Method Not Allowed'];
    $text  = $texts[$code] ?? 'Error';
    echo "HTTP/1.1 $code $text\n";
    echo "Cache-Control: no-cache, must-revalidate\n";
    echo "X-Content-Type-Options: nosniff\n";
    echo "X-Frame-Options: SAMEORIGIN\n";
    echo "Content-Type: application/json\n\n";
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function selynt_method(): string {
    return strtoupper(trim((string)getenv('REQUEST_METHOD'))) ?: 'GET';
}

/**
 * The raw request body, uninterpreted.
 *
 * DirectAdmin's CGI does not always fill `php://input`, nor always report
 * `CONTENT_LENGTH` in the same place — hence the three attempts. Used by
 * whoever sends a whole file, which does not fit in a query string and must
 * not go through form-encoding on the way.
 */
function selynt_body(): string {
    $len = (int)getenv('CONTENT_LENGTH');
    if ($len <= 0) $len = (int)getenv('HTTP_CONTENT_LENGTH');

    $body = '';
    if ($len > 0) {
        $body = (string)fread(STDIN, min($len, 4 * 1024 * 1024));
    }
    if ($body === '') {
        $body = (string)@file_get_contents('php://input');
    }
    return $body;
}

function selynt_input(): array {
    $data = [];
    parse_str((string)getenv('QUERY_STRING'), $data);

    if (selynt_method() !== 'POST') return $data;

    // Content-Length: DA's CGI may use CONTENT_LENGTH or HTTP_CONTENT_LENGTH
    $len = (int)getenv('CONTENT_LENGTH');
    if ($len <= 0) $len = (int)getenv('HTTP_CONTENT_LENGTH');

    // Read the body: fread(STDIN) with length, or php://input as a fallback
    $body = '';
    if ($len > 0) {
        $body = (string)fread(STDIN, min($len, 4 * 1024 * 1024));
    }
    if ($body === '') {
        $body = (string)@file_get_contents('php://input');
    }
    if ($body === '') return $data;

    // Content-Type: DA's CGI may use CONTENT_TYPE or HTTP_CONTENT_TYPE
    $ct = (string)getenv('CONTENT_TYPE');
    if ($ct === '') $ct = (string)getenv('HTTP_CONTENT_TYPE');

    // JSON: by content-type or by detecting { at the start
    if (strpos($ct, 'application/json') !== false || ($body[0] ?? '') === '{') {
        $decoded = json_decode($body, true);
        if (is_array($decoded)) return $decoded;
    }

    // Fallback: form-encoded
    $post = [];
    parse_str($body, $post);
    return array_merge($data, $post);
}

/**
 * Requires the POST method. Returns a JSON 405 and exits otherwise.
 * Authentication and session are handled by DirectAdmin.
 */
function selynt_require_post(): void {
    if (selynt_method() !== 'POST') {
        selynt_json(['ok' => false, 'error' => 'method_not_allowed', 'message' => selynt_t('errors.method_not_allowed')], 405);
        exit(0);
    }
}

function selynt_username(): string {
    $u = trim((string)getenv('USERNAME'));
    if ($u !== '') return $u;
    if (function_exists('posix_getpwuid') && function_exists('posix_geteuid')) {
        $pw = @posix_getpwuid(@posix_geteuid());
        if (is_array($pw) && isset($pw['name']) && (string)$pw['name'] !== '') {
            return $pw['name'];
        }
    }
    return '';
}

/**
 * Marks the theme on <html> before the first paint.
 *
 * The CSS assumes dark; light depends on a class. It used to be applied by a
 * module at the end of the body — and modules are deferred, so the page
 * painted dark and lightened afterwards. Inline and before the markup, the
 * decision is made by the time the browser draws.
 *
 * The mark goes on <html> because `.selynt-panel` does not exist yet at this
 * point; the CSS matches it by inheritance. `panel.js` still owns the toggle
 * itself.
 */
function selynt_theme_boot_tag(): string {
    return '<script>(function(){try{'
        . 'var v=localStorage.getItem("selynt.theme");'
        . 'var dark=v==="dark"||(v!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);'
        . 'if(!dark)document.documentElement.classList.add("selynt-boot-light");'
        . '}catch(e){}})();</script>';
}
