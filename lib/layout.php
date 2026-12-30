<?php
declare(strict_types=1);

/**
 * The frame every page shares: styles, header, menu and scripts.
 *
 * A page opens the frame, prints its own content and closes it. What changes
 * from one page to another is only the area and which menu entry is active.
 */

require_once __DIR__ . '/common.php';

/** Menu of each area: page (empty is the index) → translation key. */
const SELYNT_MENUS = [
    'user' => [
        ''         => 'nav.dashboard',
        'apps'     => 'nav.apps',
        'settings' => 'nav.settings',
        'help'     => 'nav.help',
    ],
    'admin' => [
        ''           => 'nav.overview',
        'config'     => 'nav.settings',
        'diagnostic' => 'nav.diagnostic',
        'help'       => 'nav.help',
    ],
];

/** The address DirectAdmin serves the area at. */
function selynt_base(string $area): string {
    return $area === 'admin'
        ? '/CMD_PLUGINS_ADMIN/selynt_panel'
        : '/CMD_PLUGINS/selynt_panel';
}

/** Address of a built asset. The version in it is what expires the cache. */
function selynt_asset(string $area, string $path): string {
    return selynt_base($area) . '/images/assets/' . $path . '?v=' . SELYNT_VERSION;
}

/** Prints everything up to the start of the page's content. */
function selynt_page_open(string $area, string $active): void {
    $base = selynt_base($area);
?>

<link rel="stylesheet" href="<?= selynt_asset($area, 'css/panel.min.css') ?>">

<?= selynt_theme_boot_tag() ?>

<div class="selynt-panel">
  <div class="app-shell">
    <header class="app-header">
      <div class="header-left">
        <img src="<?= $base ?>/images/assets/img/logo.svg" class="brand-mini" alt="Selynt Panel">

        <nav class="main-nav">
<?php foreach (SELYNT_MENUS[$area] as $page => $label): ?>
          <a href="<?= $base . ($page === '' ? '' : "/$page") ?>"<?= $page === $active ? ' class="active"' : '' ?>><?= selynt_t_html($label) ?></a>
<?php endforeach; ?>
        </nav>
      </div>

      <div class="header-right">
        <button type="button" class="lang-button" id="sly-lang-btn" aria-label="<?= selynt_t_html('locale.label') ?>">
          <i class="fa-solid fa-globe"></i>
          <span class="lang-button-label"><?= htmlspecialchars(selynt_i18n_active_name(), ENT_QUOTES, 'UTF-8') ?></span>
        </button>

        <button type="button" class="theme-toggle" id="sly-theme-btn" aria-label="<?= selynt_t_html('theme.toggle') ?>">
          <i class="fa-solid fa-moon icon-moon"></i>
          <i class="fa-solid fa-sun icon-sun"></i>
        </button>

        <a href="/" class="lang-button" title="<?= selynt_t_html('nav.back_da') ?>">
          <i class="fa-solid fa-arrow-left-long"></i>
          <span class="lang-button-label"><?= selynt_t_html('nav.back_da') ?></span>
        </a>
      </div>
    </header>

    <main class="app-main">
<?php
}

/**
 * Closes the content and loads what every page uses.
 *
 * It does not depend on the binary: without it the page shows an error, and the
 * theme and language buttons still have to work.
 */
function selynt_page_close(string $area): void {
?>
    </main>
  </div>
</div>

<?= selynt_i18n_script_tag() ?>
<?php foreach (['fontawesome', 'solid', 'brands'] as $lib): ?>
<script src="<?= selynt_asset($area, "js/$lib.min.js") ?>"></script>
<?php endforeach; ?>
<?php foreach (['theme', 'viewport'] as $module): ?>
<script type="module" src="<?= selynt_asset($area, "js/$module.min.js") ?>"></script>
<?php endforeach; ?>
<script type="module">
// Header selector: changes this account's language, not the server default.
import { langModal } from '<?= selynt_asset($area, 'js/lang.min.js') ?>';
langModal({ apiBase: '<?= selynt_base($area) ?>/api', endpoint: 'locale.raw' });
</script>
<?php
}

/** Loads the page's own module, handing it what comes from PHP. */
function selynt_page_module(string $area, string $module, string $global, array $data): void {
    // `<` and `>` escaped: a value cannot close the script tag it is printed in.
    $json = json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
?>
<script>window.<?= $global ?> = <?= $json ?>;</script>
<script type="module" src="<?= selynt_asset($area, "js/$module.min.js") ?>"></script>
<?php
}
