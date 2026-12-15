"""Build the Ubuntu launcher packages and the all-in-one Windows EXE.

The Windows EXE embeds the Git-tracked files of snc-skills-server, snc-skills-client and
ai-data-bank, so it installs and starts the workspace without Git. Nothing from snc-skills is included.
"""
import argparse
import gzip
import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

PACKAGING = Path(__file__).resolve().parent
VERSION = "1.1.0"
REPOSITORIES = ("snc-skills-server", "snc-skills-client", "ai-data-bank")
# Build outputs never go into the payload, otherwise every EXE would contain the previous one.
# offline/ (about 1GB of install files) stays out of the EXE: it ships with a clone, and an EXE run inside a clone uses it.
EXCLUDED = {"snc-skills-server": ("dist/", "docs/images/", "offline/"), "snc-skills-client": ("docs/images/",)}
MODES = (
    ("snc-workspace-server", "SNC Workspace Server", "--server-only", "start-server.cmd"),
    ("snc-workspace-server-client", "SNC Workspace Server + Client", "", "start-with-client.cmd"),
)


def tar_bytes(entries):
    output = io.BytesIO()
    with gzip.GzipFile(fileobj=output, mode="wb", mtime=0) as stream:
        with tarfile.open(fileobj=stream, mode="w|") as archive:
            for name, text, mode in entries:
                contents = text.encode("utf-8")
                member = tarfile.TarInfo(name)
                member.size, member.mode = len(contents), mode
                archive.addfile(member, io.BytesIO(contents))
    return output.getvalue()


def write_deb(output, name, label, mode):
    launcher = (PACKAGING / "ubuntu-launcher.sh").read_text(encoding="utf-8").replace("@MODE_ARG@", mode)
    metadata = f"""Package: {name}
Version: {VERSION}
Section: utils
Priority: optional
Architecture: all
Maintainer: SNC
Depends: bash, coreutils, curl, git, tar
Description: {label} launcher for an existing SNC checkout
 Starts the chosen SNC operating mode using the operator's local workspace.
"""
    desktop = f"""[Desktop Entry]
Type=Application
Name={label}
Exec=/usr/bin/{name}
Icon=applications-development
Terminal=true
Categories=Office;
"""
    members = (
        ("debian-binary", b"2.0\n"),
        ("control.tar.gz", tar_bytes((("./control", metadata, 0o644),))),
        ("data.tar.gz", tar_bytes(((f"./usr/bin/{name}", launcher, 0o755),
                                   (f"./usr/share/applications/{name}.desktop", desktop, 0o644)))),
    )
    with output.open("wb") as package:
        package.write(b"!<arch>\n")
        for part, contents in members:
            package.write(f"{part + '/':16}{0:<12}{0:<6}{0:<6}{'100644':8}{len(contents):<10}\x60\n".encode("ascii"))
            package.write(contents)
            if len(contents) % 2:
                package.write(b"\n")


def stage_payload(workspace, payload):
    """Copies tracked files of the three runtime repositories and returns a content hash."""
    digest = hashlib.sha256()
    for repository in REPOSITORIES:
        source = workspace / repository
        names = subprocess.run(["git", "-C", str(source), "ls-files", "-z"], check=True, capture_output=True).stdout.split(b"\0")
        for raw in sorted(name for name in names if name):
            name = raw.decode("utf-8")
            if name.startswith(EXCLUDED.get(repository, ())) or not (source / name).is_file():
                continue
            target = payload / repository / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / name, target)
            digest.update(f"{repository}/{name}\0".encode("utf-8"))
            digest.update((source / name).read_bytes())
    return digest.hexdigest()[:12]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--makensis", type=Path)
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    payload_stage = tempfile.TemporaryDirectory(dir=args.output_dir) if args.makensis else None
    if payload_stage:
        payload = Path(payload_stage.name).resolve() / "payload"
        build_id = VERSION + "-" + stage_payload(PACKAGING.parents[1], payload)
    for name, label, mode, script in MODES:
        deb = args.output_dir / f"{name}_{VERSION}_all.deb"
        with tempfile.TemporaryDirectory(dir=args.output_dir) as stage:
            stage = Path(stage).resolve()
            temporary_deb = stage / deb.name
            write_deb(temporary_deb, name, label, mode)
            temporary_deb.replace(deb)
            print(deb)
            if args.makensis:
                exe = args.output_dir / f"{name}-{VERSION}-windows.exe"
                temporary_exe = stage / exe.name
                option = "/" if os.name == "nt" else "-"
                subprocess.run([
                    str(args.makensis.resolve()),
                    option + "V2", option + "INPUTCHARSET", "UTF8",
                    option + "DVERSION=" + VERSION, option + "DPRODUCT_NAME=" + label,
                    option + "DOUTPUT=" + str(temporary_exe), option + "DLAUNCH_SCRIPT=" + script,
                    option + "DPAYLOAD=" + str(payload), option + "DBUILD_ID=" + build_id,
                    str(PACKAGING / "windows-launcher.nsi"),
                ], check=True)
                temporary_exe.replace(exe)
                print(exe)
    if payload_stage:
        payload_stage.cleanup()


if __name__ == "__main__":
    main()
