// The last-resort work browser: the app's own Chromium (Electron) in a hidden window, started by
// agent-browser.mjs when no Chrome, Edge or Playwright Chromium can be started (none installed, or a company
// policy blocks remote debugging). It only opens pages; the app drives them over CDP on 127.0.0.1.
const {app, BrowserWindow} = require('electron');

app.commandLine.appendSwitch('disable-renderer-backgrounding');
// Pages run in their own profile (--user-data-dir from the caller) and never get Node. They render off-screen:
// a plain hidden window stops painting, and the app's screen captures of it would never return.
const page = {show: false, width: 1280, height: 800, webPreferences: {sandbox: true, contextIsolation: true, nodeIntegration: false,
  backgroundThrottling: false, spellcheck: false, offscreen: true}};
function open(url) {
  const window = new BrowserWindow(page);
  window.webContents.setFrameRate(15);
  // A link that opens a new window becomes another hidden page, so the app sees it as a new tab (also the blank
  // page the app opens for each agent of a swarm).
  window.webContents.setWindowOpenHandler(({url: next}) => {
    if (/^https?:/iu.test(next) || next === 'about:blank') open(next);
    return {action: 'deny'};
  });
  void window.loadURL(url).catch(() => {});
  return window;
}
app.on('window-all-closed', () => app.quit());
app.whenReady().then(() => open('about:blank'));
