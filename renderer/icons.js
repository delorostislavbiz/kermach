// @ts-check
// Icons and palette of the plugins' own windows (Dashboard, Tasks) and the icon checks of main (main/tab-look.ts). The pages have theirs in renderer/next/src/shared/.
// Loaded with a plain <script src="icons.js"> tag (the window is sandboxed, there is no require); puts everything into window.Icons.
// The drawings are the object I from the layout design\TERMINALUS.dc.html (viewBox 24, lines only, the colour is set when drawing).
// rocket, bot, palette come from lucide (ISC license, (c) Lucide Contributors), taken from the Orca bundle: Orca marks projects with them.
(function () {
  /** @type {Record<string, string>} */
  const ICONS = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
    power: '<path d="M12 3v9"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    brush: '<path d="M15 3l6 6-8 8H7v-6zM13 5l6 6M4 21l3-3"/>',
    file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>',
    star: '<path d="M12 3l2.8 5.9 6.2.8-4.5 4.4 1.1 6.4L12 17.5 6.4 20.5l1.1-6.4L3 9.7l6.2-.8z"/>',
    bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
    cart: '<path d="M3 4h2l3 11h11l2-8H7"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path d="M12 6v12M15 9c0-1-1.3-1.5-3-1.5S9 8.2 9 9.3s1 1.5 3 1.7 3 .8 3 1.8-1.3 1.7-3 1.7-3-.6-3-1.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    book: '<path d="M4 19.5V4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5zm0 0A1.5 1.5 0 0 0 5.5 21H20"/>',
    message: '<path d="M4 5h16v11H9l-5 4z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    terminal: '<path d="M4 17l6-5-6-5M12 19h8"/>',
    home: '<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>',
    heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
    camera: '<path d="M4 8h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-9 8"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="16" r="2"/>',
    pen: '<path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/>',
    cloud: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 11a3.5 3.5 0 0 1 0 7z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pin: '<path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>',
    box: '<path d="M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="1"/><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M10 2v2M14 2v2M10 20v2M14 20v2M2 10h2M2 14h2M20 10h2M20 14h2"/>',
    database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    bug: '<path d="M8 10a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM3 13h5M16 13h5M5 7l3 2M19 7l-3 2M5 20l3-3M19 20l-3-3"/>',
    leaf: '<path d="M5 20C5 10 11 4 20 4c0 9-6 15-15 16zM5 20l9-9"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    chart: '<path d="M4 20v-7M10 20V4M16 20v-10M2 20h20"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    wrench: '<path d="M14 4a5 5 0 0 0-5 6.5L3 16.5 6.5 20l6-6A5 5 0 0 0 19 7l-3 3-2-2z"/>',
    rocket: '<path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09"/><path d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"/>',
    bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
    palette: '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>',
    // t2117: a second set, grouped by kind of work, in the same style: viewBox 24, lines only.
    server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 14h9"/>',
    hammer: '<path d="M15 4l5 5-3 3-5-5zM12 7l-8 8a2 2 0 0 0 3 3l8-8"/>',
    doc: '<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5"/>',
    alert: '<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
    store: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M10 20v-5h4v5"/>',
    pie: '<path d="M12 3v9h9A9 9 0 1 1 12 3z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.7-4M4 4v4h4M4 13a8 8 0 0 0 14.7 4M20 20v-4h-4"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-11 8"/>',
    merge: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="15" r="2"/><path d="M6 7v10M6 7c0 5 5 8 10 8"/>',
    wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M2 19h20"/>',
    printer: '<path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z"/>',
    plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/>',
    drive: '<path d="M3 14l3-9h12l3 9v5H3zM3 14h18M17 16.5h.01"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    done: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a6 6 0 0 1 4 6.5"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3M3 13h18"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    gift: '<rect x="3" y="8" width="18" height="4"/><path d="M5 12v9h14v-9M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>',
    truck: '<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4v4h-4z"/>',
    idea: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.4.3.5.7.5 1.1v1h6v-1c0-.4.2-.8.5-1.1A6 6 0 0 0 12 3z"/>',
    fire: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 1.5 1 2 2 2 3 1-2 1-5 1-7z"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/>',
    send: '<path d="M21 3L3 10l7 3 3 7zM10 13l11-10"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.6M8.2 13.2l7.6 4.6"/>',
    filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    puzzle: '<path d="M10 3a2 2 0 0 1 4 0v2h4v4h2a2 2 0 0 1 0 4h-2v6h-5v-2a2 2 0 0 0-4 0v2H4v-5h2a2 2 0 0 0 0-4H4V5h6z"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"/>',
    hourglass: '<path d="M6 3h12M6 21h12M7 3v3a5 5 0 0 0 10 0V3M7 21v-3a5 5 0 0 1 10 0v3"/>',
    coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
    atom: '<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>',
    hash: '<path d="M5 9h15M4 15h15M10 3L8 21M16 3l-2 18"/>',
    sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    // Service icons for interface buttons; they are not offered in the icon picker.
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevrons: '<path d="M6 6l6 6-6 6M13 6l6 6-6 6"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    pick: '<path d="M4 4l7 16 2-7 7-2z"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
  };

  // What can be picked in the "Colour and icon" dialog, in layout order; rocket, bot, palette and the t2117 set come last.
  const GRID = ['folder', 'code', 'globe', 'brush', 'file', 'star', 'bolt', 'cart', 'trash', 'coin', 'sun', 'book', 'message', 'gear', 'terminal', 'home',
    'heart', 'flag', 'bell', 'camera', 'image', 'music', 'pen', 'lock', 'key', 'cloud', 'mail', 'calendar', 'clock', 'pin', 'tag', 'box',
    'layers', 'cpu', 'database', 'bug', 'leaf', 'moon', 'phone', 'user', 'chart', 'link', 'shield', 'grid', 'play', 'bookmark', 'wrench', 'search',
    'rocket', 'bot', 'palette',
    // t2117: the second set.
    'server', 'database', 'network', 'drive', 'archive', 'monitor', 'laptop', 'printer', 'wifi', 'plug', 'flask', 'hammer', 'doc', 'clipboard', 'list', 'done',
    'alert', 'info', 'help', 'eye', 'branch', 'merge', 'refresh', 'upload', 'download', 'send', 'share', 'filter', 'sliders', 'puzzle', 'inbox', 'hourglass',
    'store', 'card', 'gift', 'truck', 'briefcase', 'users', 'pie', 'trend', 'target', 'trophy', 'idea', 'fire', 'sparkles', 'atom', 'hash', 'map', 'compass',
    'video', 'mic', 'headphones', 'coffee'].filter((n, i, a) => a.indexOf(n) === i);
  // Built-in ones, without the own icons that setOwn appends to the end of GRID.
  const BUILTIN = GRID.slice();

  /** Hover captions. @type {Record<string, string>} */
  const TITLES = () => ({ folder: I18n.t('icons.folder', 'Папка'), code: I18n.t('icons.code', 'Код'), globe: I18n.t('icons.globe', 'Глобус'), brush: I18n.t('icons.brush', 'Кисть'), file: I18n.t('icons.file', 'Лист бумаги'), star: I18n.t('icons.star', 'Звезда'), bolt: I18n.t('icons.bolt', 'Молния'), cart: I18n.t('icons.cart', 'Корзина'),
    trash: I18n.t('common.delete', 'Удалить'), coin: I18n.t('icons.coin', 'Деньги'), sun: I18n.t('icons.sun', 'Солнце'), book: I18n.t('icons.book', 'Книга'), message: I18n.t('icons.message', 'Сообщение'), gear: I18n.t('icons.gear', 'Шестерёнка'), terminal: I18n.t('icons.terminal', 'Терминал'), home: I18n.t('icons.home', 'Дом'),
    heart: I18n.t('icons.heart', 'Сердце'), flag: I18n.t('icons.flag', 'Флаг'), bell: I18n.t('icons.bell', 'Колокольчик'), camera: I18n.t('icons.camera', 'Камера'), image: I18n.t('icons.image', 'Картинка'), music: I18n.t('icons.music', 'Музыка'), pen: I18n.t('icons.pen', 'Перо'), search: I18n.t('icons.search', 'Поиск'),
    lock: I18n.t('icons.lock', 'Замок'), key: I18n.t('icons.key', 'Ключ'), cloud: I18n.t('icons.cloud', 'Облако'), mail: I18n.t('icons.mail', 'Письмо'), calendar: I18n.t('icons.calendar', 'Календарь'), clock: I18n.t('icons.clock', 'Часы'), pin: I18n.t('icons.pin', 'Метка'), tag: I18n.t('icons.tag', 'Ярлык'), box: I18n.t('icons.box', 'Коробка'),
    layers: I18n.t('icons.layers', 'Слои'), cpu: I18n.t('icons.cpu', 'Процессор'), database: I18n.t('icons.database', 'База данных'), bug: I18n.t('icons.bug', 'Жук'), leaf: I18n.t('icons.leaf', 'Лист'), moon: I18n.t('icons.moon', 'Луна'), phone: I18n.t('icons.phone', 'Телефон'), user: I18n.t('icons.user', 'Человек'),
    chart: I18n.t('icons.chart', 'График'), link: I18n.t('icons.link', 'Ссылка'), shield: I18n.t('icons.shield', 'Щит'), grid: I18n.t('icons.grid', 'Сетка'), play: I18n.t('icons.play', 'Пуск'), bookmark: I18n.t('icons.bookmark', 'Закладка'), wrench: I18n.t('icons.wrench', 'Ключ гаечный'),
    rocket: I18n.t('icons.rocket', 'Ракета'), bot: I18n.t('icons.bot', 'Робот'), palette: I18n.t('icons.palette', 'Палитра'),
    server: I18n.t('icons.server', 'Сервер'), network: I18n.t('icons.network', 'Сеть'), drive: I18n.t('icons.drive', 'Диск'), archive: I18n.t('icons.archive', 'Архив'), monitor: I18n.t('icons.monitor', 'Монитор'),
    laptop: I18n.t('icons.laptop', 'Ноутбук'), printer: I18n.t('icons.printer', 'Принтер'), wifi: I18n.t('icons.wifi', 'Wi-Fi'), plug: I18n.t('icons.plug', 'Разъём'), flask: I18n.t('icons.flask', 'Тест'),
    hammer: I18n.t('icons.hammer', 'Сборка'), doc: I18n.t('icons.doc', 'Документ'), clipboard: I18n.t('icons.clipboard', 'Задачи'), list: I18n.t('icons.list', 'Список'), done: I18n.t('icons.done', 'Готово'),
    alert: I18n.t('icons.alert', 'Ошибка'), info: I18n.t('icons.info', 'Сведения'), help: I18n.t('icons.help', 'Вопрос'), eye: I18n.t('icons.eye', 'Глаз'), branch: I18n.t('icons.branch', 'Ветка'),
    merge: I18n.t('icons.merge', 'Слияние'), refresh: I18n.t('icons.refresh', 'Обновить'), upload: I18n.t('icons.upload', 'Выгрузка'), download: I18n.t('icons.download', 'Загрузка'), send: I18n.t('icons.send', 'Отправить'),
    share: I18n.t('icons.share', 'Поделиться'), filter: I18n.t('icons.filter', 'Фильтр'), sliders: I18n.t('icons.sliders', 'Настройки'), puzzle: I18n.t('icons.puzzle', 'Плагин'), inbox: I18n.t('icons.inbox', 'Входящие'),
    hourglass: I18n.t('icons.hourglass', 'Песочные часы'), store: I18n.t('icons.store', 'Магазин'), card: I18n.t('icons.card', 'Банковская карта'), gift: I18n.t('icons.gift', 'Подарок'), truck: I18n.t('icons.truck', 'Доставка'),
    briefcase: I18n.t('icons.briefcase', 'Портфель'), users: I18n.t('icons.users', 'Команда'), pie: I18n.t('icons.pie', 'Диаграмма'), trend: I18n.t('icons.trend', 'Рост'), target: I18n.t('icons.target', 'Цель'),
    trophy: I18n.t('icons.trophy', 'Кубок'), idea: I18n.t('icons.idea', 'Идея'), fire: I18n.t('icons.fire', 'Огонь'), sparkles: I18n.t('icons.sparkles', 'ИИ'), atom: I18n.t('icons.atom', 'Атом'),
    hash: I18n.t('icons.hash', 'Решётка'), map: I18n.t('icons.map', 'Карта'), compass: I18n.t('icons.compass', 'Компас'), video: I18n.t('icons.video', 'Видео'), mic: I18n.t('icons.mic', 'Микрофон'),
    headphones: I18n.t('icons.headphones', 'Наушники'), coffee: I18n.t('icons.coffee', 'Кофе'),
    ...Object.fromEntries(Object.entries(OWN).map(([id, o]) => [id, o.name])) });

  // 30 colours, three rows of 10 (t1662): the first two rows are bright and sharp, the third is soft pastel. Two greens: a bright one and a pastel one.
  // 36 did not fit: the search gave a smallest ΔE of about 12, and 33 without olives gave about 14.8. They are chosen so that, as a window frame (the "Project frame" plugin),
  // each differs from all the others and from the grey "no colour": ΔE at least 15, calculated by spikes\t1662-palette\calc.js (formula from spikes\t484-frame\colors.js).
  const PALETTE = ['#FF531A', '#FF8C00', '#FFBF00', '#FFF200', '#16C65A', '#3DD9F5', '#1AAFFF', '#2559F4', '#8C00FF', '#F200FF',
    '#CC0014', '#B85E14', '#FF3352', '#CF1760', '#FF33A3', '#C20AA6', '#9B70FF', '#7B99F4', '#147EB8', '#149FB8',
    '#F1D5D0', '#FFA985', '#FF99A8', '#FAF8C6', '#B4F0C4', '#D0ECF1', '#D0D5F1', '#B8A0E3', '#FAC6ED', '#FF85ED'];
  // Grey is for a project or terminal that was given no colour (the same in main\projects.js).
  const DEFAULT_COLOR = '#737373';
  // The window background: the colour of the drawing on a tile.
  const DARK = '#141729';

  // The name and colour come from the user's files: only what passed the check reaches the markup.
  const iconOf = (/** @type {string} */ name) => (Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : ICONS.folder);
  const colorOf = (/** @type {string} */ c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR);
  // A project image (favicon, logo) is only a raster data: URL of a sensible size: only what passed the check reaches the markup.
  const MAX_IMAGE = 256 * 1024;
  const isImage = (/** @type {unknown} */ s) => typeof s === 'string' && s.length <= MAX_IMAGE && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(s);

  // --- Own tab icons (t2117) ---
  // An .svg file is foreign text. Raw text never reaches the markup: cleanSvg parses it and builds new markup
  // only from shapes (SHAPES) and attributes from the list, each value checked against its own pattern. Everything else (script, foreignObject, image, use,
  // style, on... handlers, href links, url(...)) is dropped together with its content. The same parsing runs in the main process before writing
  // and when reading the file (main\tab-look.js), and in the window when it receives the list: neither the window nor the file on disk is trusted.
  const MAX_OWN_FILE = 20 * 1024;
  const MAX_OWN = 60;
  const SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
  const NUM = /^-?[\d.]+(?:e[-+]?\d+)?(?:px|%)?$/i;
  const NUMS = /^[\d\s.,eE+-]*$/;
  const COLOR = /^(?:none|currentColor|transparent|#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i;
  const WORD = /^[a-z-]{1,20}$/i;
  /** Attribute -> value pattern. @type {Record<string, RegExp>} */
  const ATTRS = {
    d: /^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]*$/, points: NUMS,
    cx: NUM, cy: NUM, r: NUM, rx: NUM, ry: NUM, x: NUM, y: NUM, width: NUM, height: NUM, x1: NUM, y1: NUM, x2: NUM, y2: NUM,
    transform: /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([\d\s.,eE+-]*\)[\s,]*)+$/,
    fill: COLOR, stroke: COLOR, 'stroke-width': NUM, 'stroke-linecap': WORD, 'stroke-linejoin': WORD, 'stroke-miterlimit': NUM,
    'stroke-dasharray': NUMS, 'stroke-dashoffset': NUM, 'fill-rule': WORD, 'clip-rule': WORD, opacity: NUM, 'fill-opacity': NUM, 'stroke-opacity': NUM,
  };
  // From the <svg> root only the look is taken (fill, lines): Feather and Lucide write fill="none" stroke="currentColor" there.
  const ROOT_LOOK = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-rule', 'opacity'];
  const SAFE_NAME = /[^\p{L}\p{N} ._()-]/gu;

  /** Tag attributes as a string -> name-value pairs; style is split into properties of the same names. @param {string} s */
  function attrsOf(s) {
    /** @type {Record<string, string>} */
    const out = {};
    const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let m;
    while ((m = re.exec(s))) {
      const k = m[1].toLowerCase();
      const v = (m[2] ?? m[3] ?? m[4] ?? '').trim();
      if (k === 'style') {
        for (const decl of v.split(';')) {
          const i = decl.indexOf(':');
          if (i > 0) out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim();
        }
      } else if (k === 'viewbox') out.viewBox = v;
      else out[k] = v;
    }
    return out;
  }

  /** Only allowed attributes with valid values, as a string for a tag. @param {Record<string, string>} a @param {string[]} [only] */
  function attrsStr(a, only) {
    let s = '';
    for (const k of only || Object.keys(ATTRS)) {
      const v = a[k];
      if (v === undefined || v === '' || v.length > 8000 || !ATTRS[k] || !ATTRS[k].test(v) || /url|&|[<>"']/i.test(v)) continue;
      s += ` ${k}="${v}"`;
    }
    return s;
  }

  /**
   * Parse an .svg file into a safe icon.
   * @param {unknown} text
   * @returns {{ vb: string, body: string, mono: boolean } | { error: 'big' | 'bad' | 'empty' }}
   */
  function cleanSvg(text) {
    if (typeof text !== 'string') return { error: 'bad' };
    if (text.length > MAX_OWN_FILE) return { error: 'big' };
    const src = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<![^>]*>/g, '').replace(/<\?[\s\S]*?\?>/g, '');
    const tag = /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
    let vb = '';
    let rootLook = '';
    let seenRoot = false;
    let skip = 0; // depth inside a forbidden element: all its content is dropped
    /** @type {boolean[]} open g and svg elements: true means a <g> */
    const open = [];
    let shapes = 0;
    let body = '';
    let m;
    while ((m = tag.exec(src))) {
      const close = m[1] === '/';
      const name = m[2].toLowerCase();
      const self = m[4] === '/';
      if (skip) {
        if (!self) skip += close ? -1 : 1;
        continue;
      }
      if (close) {
        if ((name === 'g' || name === 'svg') && open.length && open.pop()) body += '</g>';
        continue;
      }
      const a = attrsOf(m[3]);
      if (name === 'svg' && !seenRoot) {
        seenRoot = true;
        const n = (a.viewBox || '').trim().split(/[\s,]+/).map(Number);
        const w = parseFloat(a.width);
        const h = parseFloat(a.height);
        if (n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0) vb = n.join(' ');
        else if (w > 0 && h > 0) vb = `0 0 ${w} ${h}`;
        else vb = '0 0 24 24';
        rootLook = attrsStr(a, ROOT_LOOK);
        if (!self) { if (rootLook) body += `<g${rootLook}>`; open.push(!!rootLook); }
        continue;
      }
      if (!seenRoot) return { error: 'bad' };
      if (name === 'g' || name === 'svg') {
        // A nested <svg> is just a group: its x, y and viewBox are not carried over.
        if (!self) { body += `<g${attrsStr(a, ['transform', ...ROOT_LOOK, 'fill-opacity', 'stroke-opacity', 'clip-rule'])}>`; open.push(true); }
        continue;
      }
      if (SHAPES.has(name)) {
        body += `<${name}${attrsStr(a)}/>`;
        shapes++;
        if (!self) skip = 1; // a shape has no content: a <title> inside and the like are skipped
        continue;
      }
      if (!self) skip = 1;
    }
    if (!seenRoot) return { error: 'bad' };
    for (const g of open) if (g) body += '</g>';
    if (!shapes) return { error: 'empty' };
    // One colour for the whole drawing (or none): it is painted in the tab colour.
    const colors = new Set();
    body.replace(/ (?:fill|stroke)="([^"]*)"/g, (_s, c) => { const k = c.toLowerCase(); if (k !== 'none' && k !== 'currentcolor' && k !== 'transparent') colors.add(k); return ''; });
    const mono = colors.size <= 1;
    if (mono) body = body.replace(/ (fill|stroke)="([^"]*)"/g, (s, k, c) => (/^(none|currentcolor|transparent)$/i.test(c) ? s : ` ${k}="currentColor"`));
    if (body.length > MAX_OWN_FILE * 2) return { error: 'big' };
    return { vb, body, mono };
  }

  /** Own icons: id -> look. Filled by setOwn. @type {Record<string, { name: string, vb: string, body: string, mono: boolean }>} */
  let OWN = {};
  const OWN_ID = /^my-[0-9a-f]{6,16}$/;
  const ownOf = (/** @type {string} */ name) => (typeof name === 'string' && OWN_ID.test(name) && Object.prototype.hasOwnProperty.call(OWN, name) ? OWN[name] : null);
  const ownName = (/** @type {unknown} */ s) => String(s || '').replace(SAFE_NAME, '').trim().slice(0, 40) || 'svg';

  /**
   * The list of own icons from the main process. Each goes through cleanSvg again; GRID gets their ids at the end,
   * because the main process checks an icon against GRID (projects.checkLook), and so does the "Colour and icon" dialog for the chosen one.
   * @param {unknown} list [{ id, name, vb, body }]
   * @returns {string[]} accepted ids
   */
  function setOwn(list) {
    /** @type {typeof OWN} */
    const next = {};
    for (const o of Array.isArray(list) ? list.slice(0, MAX_OWN) : []) {
      if (!o || typeof o.id !== 'string' || !OWN_ID.test(o.id) || typeof o.vb !== 'string' || !/^[\d\s.eE+-]+$/.test(o.vb)) continue;
      const c = cleanSvg(`<svg viewBox="${o.vb}">${String(o.body)}</svg>`);
      if ('error' in c) continue;
      next[o.id] = { name: ownName(o.name), vb: c.vb, body: c.body, mono: c.mono };
    }
    OWN = next;
    GRID.length = 0;
    GRID.push(...BUILTIN, ...Object.keys(next));
    return Object.keys(next);
  }
  const ownList = () => Object.keys(OWN);

  /**
   * The icon as an SVG string, as in the layout: lines 1.75 wide, rounded ends and corners.
   * @param {string} name name from ICONS; an unknown one gives a folder
   * @param {string} [color] line colour, #rrggbb
   * @param {number} [size] side in points
   * @param {number} [width] line width in viewBox units
   */
  function svg(name, color = DEFAULT_COLOR, size = 18, width = 1.75) {
    const c = colorOf(color);
    // An own icon (t2117): its own viewBox and fill; a single-colour one takes the tab colour through currentColor, a multi-colour one keeps its colours.
    const own = ownOf(name);
    if (own) return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${own.vb}" fill="${own.mono ? 'currentColor' : '#000'}" color="${c}" data-own="${name}">${own.body}</svg>`;
    // color is needed for the palette dots: they use fill="currentColor".
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${c}" color="${c}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${iconOf(name)}</svg>`;
  }

  /**
   * A project icon: its image if there is one, otherwise the usual svg() icon.
   * @param {{ icon: string, image?: string }} p @param {string} [color] @param {number} [size]
   */
  function projectArt(p, color = DEFAULT_COLOR, size = 18) {
    if (!isImage(p.image)) return svg(p.icon, color, size);
    const icon = String(p.icon).replace(/[^\w-]/g, '');
    return `<img src="${p.image}" alt="" width="${size}" height="${size}" draggable="false" data-art-icon="${icon}" data-art-color="${colorOf(color)}" style="position:relative;flex:none;display:block;object-fit:contain;border-radius:22%">`;
  }

  // The string passed isImage but the image is broken: instead of a broken-file icon we show the usual project icon (t1659).
  // The error event does not bubble, so we listen in the capture phase: that also covers images inserted later.
  if (typeof document !== 'undefined') document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.artIcon) return;
    img.outerHTML = svg(img.dataset.artIcon, img.dataset.artColor, Number(img.getAttribute('width')));
  }, true);

  /**
   * The window icon for the taskbar and Alt-Tab is a tile: a coloured rounded square with a dark drawing on it.
   * The same drawing as in probe A (spikes\taskbar\page.html). The window hands the picture to the main process, which sets it with setIcon.
   * @param {string} name @param {string} color @param {number} [size] side in points
   * @param {string} [image] project image: on a white tile instead of the drawing
   * @returns {Promise<string>} PNG as a data: URL
   */
  async function tilePNG(name, color, size = 256, image = '') {
    const k = size / 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    // The string passed isImage but the image is broken: decode rejects it. Then a normal tile with the icon is used, otherwise the window would have no icon (t1659).
    /** @type {HTMLImageElement | null} */
    let pic = null;
    if (isImage(image)) {
      pic = new Image();
      pic.src = image;
      try { await pic.decode(); } catch { pic = null; }
    }
    g.fillStyle = pic ? '#FFFFFF' : colorOf(color);
    g.beginPath();
    g.roundRect(8 * k, 8 * k, 240 * k, 240 * k, 52 * k);
    g.fill();
    if (pic) {
      const fit = (200 * k) / Math.max(pic.naturalWidth, pic.naturalHeight);
      const w = pic.naturalWidth * fit;
      const h = pic.naturalHeight * fit;
      g.drawImage(pic, (size - w) / 2, (size - h) / 2, w, h);
      return cv.toDataURL('image/png');
    }
    // The line is thicker than in the interface: at 16 points in the taskbar a thin line disappears.
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(name, DARK, 168 * k, 2.2));
    await img.decode();
    g.drawImage(img, 44 * k, 44 * k, 168 * k, 168 * k);
    return cv.toDataURL('image/png');
  }

  // Service drawings of the "Tasks" window (collapse arrows, views, flag): not for choosing a project icon, so they are not in ICONS and GRID (t1672).
  /** @type {Record<string, string>} */
  const SVC = {
    chevR: '<path d="M9 6l6 6-6 6"/>', chevD: '<path d="M6 9l6 6 6-6"/>', arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"/>',
    repeat: '<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
    filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  };

  const api = { SVC, ICONS, GRID, BUILTIN, get TITLES() { return TITLES(); }, PALETTE, DEFAULT_COLOR, svg, tilePNG, isImage, projectArt,
    cleanSvg, setOwn, ownList, ownOf, ownName, MAX_OWN_FILE, MAX_OWN };
  if (typeof window !== 'undefined') {
    /** @type {any} */ (window).Icons = api;
    // Own icons (t2117) are loaded synchronously, before the first render; when one is added or removed in any window, the kermach-icons event fires and the window redraws.
    const bridge = /** @type {any} */ (window).kermach;
    if (bridge && bridge.tabIcons) {
      try { setOwn(bridge.tabIcons.list()); } catch {}
      bridge.tabIcons.onChanged((/** @type {unknown} */ list) => { setOwn(list); window.dispatchEvent(new Event('kermach-icons')); });
    }
  }
  if (typeof module !== 'undefined') module.exports = api;
})();
