# Commands the SNC app runs open browsers only in its work browser, which the app shows: Python Playwright's
# launch() / launch_persistent_context() connect to the work browser instead of starting a browser of their own.
# This folder is put first on PYTHONPATH by the app; the patch happens only when a program imports Playwright.
import importlib.abc
import importlib.machinery
import json
import os
import re
import sys

_MESSAGE = ('SNC 앱에서는 브라우저를 앱 안의 작업 브라우저에서만 엽니다. 명령 프롬프트에서 작업 브라우저를 연 뒤'
            '(예: "작업 브라우저 열어줘") 다시 실행하거나, SNC 도구 e2e_test·browser_task로 실행하세요.')
_ADDRESS = re.compile(r'^http://127\.0\.0\.1:\d{1,5}/?$')


def _address():
    given = os.environ.get('SNC_BROWSER_CDP', '').strip()
    if _ADDRESS.match(given):
        return given
    if sys.platform == 'win32':
        base = os.environ.get('LOCALAPPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
    else:
        base = os.environ.get('XDG_STATE_HOME') or os.path.join(os.path.expanduser('~'), '.local', 'state')
    try:
        with open(os.path.join(base, 'SNC-Workspace', 'browser-cdp.json'), encoding='utf-8') as file:
            endpoint = json.load(file).get('endpoint', '')
    except (OSError, ValueError, AttributeError):
        return None
    return endpoint if _ADDRESS.match(str(endpoint)) else None


def _patch(module):
    browser_type = getattr(module, 'BrowserType', None)
    if browser_type is None or getattr(browser_type, '_snc_work_browser', False):
        return
    browser_type._snc_work_browser = True
    asynchronous = module.__name__.endswith('async_api')

    def target(self):
        address = _address()
        if not address:
            raise RuntimeError(_MESSAGE)
        if self.name != 'chromium':
            sys.stderr.write('[SNC] %s 대신 앱의 작업 브라우저(Chromium)에서 실행합니다.\n' % self.name)
        return address

    def settings(options):
        names = ('viewport', 'user_agent', 'locale', 'timezone_id', 'color_scheme', 'base_url', 'extra_http_headers',
                 'ignore_https_errors', 'storage_state')
        return {name: options[name] for name in names if options.get(name) is not None}

    if asynchronous:
        async def launch(self, *args, **options):
            return await _chromium(self).connect_over_cdp(target(self))

        async def launch_persistent_context(self, user_data_dir=None, **options):
            browser = await _chromium(self).connect_over_cdp(target(self))
            return await browser.new_context(**settings(options))
    else:
        def launch(self, *args, **options):
            return _chromium(self).connect_over_cdp(target(self))

        def launch_persistent_context(self, user_data_dir=None, **options):
            browser = _chromium(self).connect_over_cdp(target(self))
            return browser.new_context(**settings(options))

    browser_type.launch = launch
    browser_type.launch_persistent_context = launch_persistent_context


def _chromium(browser_type):
    # Firefox and WebKit projects run in the work browser too: the Chromium of the same Playwright.
    if browser_type.name == 'chromium':
        return browser_type
    try:
        return type(browser_type)(browser_type._impl_obj._playwright.chromium)
    except Exception:
        raise RuntimeError('SNC 앱의 작업 브라우저는 Chromium입니다. p.chromium으로 실행하세요.')


class _Finder(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if name not in ('playwright.sync_api', 'playwright.async_api'):
            return None
        spec = importlib.machinery.PathFinder.find_spec(name, path)
        if spec is None or spec.loader is None or not hasattr(spec.loader, 'exec_module'):
            return spec
        original = spec.loader.exec_module

        def exec_module(module):
            original(module)
            try:
                _patch(module)
            except Exception:  # never break the program itself
                pass

        spec.loader.exec_module = exec_module
        return spec


sys.meta_path.insert(0, _Finder())
