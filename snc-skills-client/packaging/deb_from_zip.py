"""Build the Ubuntu package directly from the upstream Linux Electron zip."""
import argparse
import gzip
import io
import json
import lzma
import math
from pathlib import Path, PurePosixPath
import stat
import tarfile
import zipfile

PACKAGING = Path(__file__).resolve().parent
CLIENT = PACKAGING.parent
APP_PREFIX = "./opt/snc-workspace-client/resources/app/"
RUNTIME_PREFIX = "./opt/snc-workspace-client/"
APP_FILES = ("package.json", "desktop.mjs", "client-records.mjs", "command-history.mjs", "model-provider.mjs", "integrations.mjs", "integration-discovery.mjs", "agent-browser.mjs", "browser-endpoint.mjs", "browser-agent.mjs", "work-agent.mjs", "agent-browser-pointer.mjs", "playwright-fixture.mjs",
             "file-changes.mjs", "project-maps.mjs", "project_map_scan.py", "pdf-report.mjs", "local-search.mjs", "search-index.mjs", "synonyms.json", "semantic.mjs",
             "codex-engine.mjs", "codex-instructions.md", "patch-text.mjs", "background.mjs", "code-reuse.mjs", "mouse-swarm.mjs")
# Playwright is a common requirement: E2E runs with the bundled runner in the work browser (no browser download).
BUNDLED_MODULES = ("@playwright/test", "playwright", "playwright-core")
# Meaning search: tokenizer and the ONNX runtime (Linux x64 binaries only).
SEARCH_MODULES = ("onnxruntime-node", "onnxruntime-common", "@huggingface/tokenizers")


def add(archive, destination, contents, size, mode=0o644):
    header = tarfile.TarInfo(destination)
    header.size, header.mode = size, mode
    archive.addfile(header, contents)


def add_text(archive, destination, value):
    data = value.encode("utf-8")
    add(archive, destination, io.BytesIO(data), len(data))


def ar_member(output, name, write):
    header = output.tell()
    output.write(b" " * 60)
    start = output.tell()
    write(output)
    size = output.tell() - start
    if size % 2:
        output.write(b"\n")
    end = output.tell()
    output.seek(header)
    output.write(f"{name + '/':16}{0:<12}{0:<6}{0:<6}{'100644':8}{size:<10}\x60\n".encode("ascii"))
    output.seek(end)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("electron_zip", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    metadata = json.loads((CLIENT / "package.json").read_text(encoding="utf-8"))
    version = metadata["version"]
    app = [CLIENT / name for name in APP_FILES]
    for folder in ("web", "knowledge", "e2e-modules", "work-browser"):
        app.extend(sorted(file for file in (CLIENT / folder).rglob("*") if file.is_file()))
    # Playwright Test comes with the app (common required tool): E2E runs in the work browser, nothing is downloaded.
    for module in BUNDLED_MODULES:
        folder = CLIENT / "node_modules" / module
        if not (folder / "package.json").is_file():
            raise SystemExit(f"Missing node_modules/{module}: run npm ci first.")
        app.extend(sorted(file for file in folder.rglob("*") if file.is_file()))
    model = CLIENT / "models" / "multilingual-e5-small"
    if not (model / "model.onnx").is_file():
        raise SystemExit("Run npm run model:install first: the search model is missing.")
    app.extend(sorted(file for file in model.rglob("*") if file.is_file() and not file.name.endswith(".part")))
    for module in SEARCH_MODULES:
        folder = CLIENT / "node_modules" / module
        if not (folder / "package.json").is_file():
            raise SystemExit(f"Missing node_modules/{module}: run npm ci first.")
        app.extend(sorted(file for file in folder.rglob("*") if file.is_file() and
                          not ("/bin/napi-" in file.as_posix() and "/linux/x64/" not in file.as_posix())))

    with zipfile.ZipFile(args.electron_zip) as electron:
        actual = electron.read("version").decode("ascii").strip().removeprefix("v")
        with electron.open("electron") as executable:
            elf = executable.read(20)
        if actual != metadata["devDependencies"]["electron"] or elf[:6] != b"\x7fELF\x02\x01" or elf[18:20] != b"\x3e\x00":
            raise ValueError("Expected the configured Linux x64 Electron release.")
        installed_size = math.ceil((sum(info.file_size for info in electron.infolist()) +
                                    sum(file.stat().st_size for file in app)) / 1024)

        def write_control(output):
            with gzip.GzipFile(fileobj=output, mode="wb", mtime=0) as stream, \
                    tarfile.open(fileobj=stream, mode="w|") as archive:
                template = (PACKAGING / "control.in").read_text(encoding="utf-8")
                add_text(archive, "./control", template.replace("@VERSION@", version)
                         .replace("@INSTALLED_SIZE@", str(installed_size)))

        def write_data(output):
            with lzma.LZMAFile(output, mode="w", preset=3) as stream, \
                    tarfile.open(fileobj=stream, mode="w|") as archive:
                for info in electron.infolist():
                    name = PurePosixPath(info.filename)
                    mode = info.external_attr >> 16
                    if name.is_absolute() or ".." in name.parts or "\\" in info.filename or stat.S_ISLNK(mode):
                        raise ValueError("Unexpected Electron archive entry.")
                    if info.is_dir():
                        continue
                    permissions = 0o4755 if info.filename == "chrome-sandbox" else (mode & 0o777 or 0o644)
                    with electron.open(info) as contents:
                        add(archive, RUNTIME_PREFIX + info.filename, contents, info.file_size, permissions)
                for file in app:
                    with file.open("rb") as contents:
                        add(archive, APP_PREFIX + file.relative_to(CLIENT).as_posix(), contents, file.stat().st_size)
                launcher = PACKAGING / "snc-workspace-client"
                with launcher.open("rb") as contents:
                    add(archive, "./usr/bin/snc-workspace-client", contents, launcher.stat().st_size, 0o755)
                add_text(archive, "./usr/share/applications/snc-workspace-client.desktop",
                         (PACKAGING / "snc-workspace-client.desktop").read_text(encoding="utf-8"))

        args.output_dir.mkdir(parents=True, exist_ok=True)
        result = args.output_dir / f"snc-workspace-client_{version}_amd64.deb"
        temporary = result.with_suffix(".deb.partial")
        try:
            with temporary.open("w+b") as output:
                output.write(b"!<arch>\n")
                ar_member(output, "debian-binary", lambda member: member.write(b"2.0\n"))
                ar_member(output, "control.tar.gz", write_control)
                ar_member(output, "data.tar.xz", write_data)
            temporary.replace(result)
        finally:
            temporary.unlink(missing_ok=True)
        print(result)


if __name__ == "__main__":
    main()
