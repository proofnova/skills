"""Move an operator's private SNC history between OSes using a local ZIP."""

import argparse
from contextlib import closing
import os
from pathlib import Path, PurePosixPath
import shutil
import sqlite3
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile


BANK = Path(__file__).resolve().parents[1]
ROOTS = (PurePosixPath("runtime"), PurePosixPath("knowledge-maps"), PurePosixPath(".local/client-access"))
EXCLUDED = {"cache", "logs", "profile.json", "connection.json", "profiles.json"}


def transferable(path):
    if not any(root in path.parents for root in ROOTS):
        return False
    if path.parts[0] == "runtime" and (".local" in path.parts or EXCLUDED.intersection(path.parts)):
        return False
    name = path.name.lower()
    return not (name.startswith(".env") or name.endswith((".tmp", ".lock", ".pid", "-wal", "-shm", "-journal",
                                                         ".snc-license", ".pem", ".key")))


def export_archive(destination):
    if destination.is_relative_to(BANK):
        raise ValueError("백업은 ai-data-bank 밖의 로컬 폴더에 저장하세요.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("xb") as output:
        try:
            with ZipFile(output, "w", ZIP_DEFLATED) as archive, tempfile.TemporaryDirectory() as scratch:
                for root in ROOTS:
                    for file in sorted((BANK / root).rglob("*")):
                        name = PurePosixPath(file.relative_to(BANK).as_posix())
                        if not file.is_file() or file.is_symlink() or not file.resolve().is_relative_to(BANK):
                            continue
                        if not transferable(name):
                            continue
                        if file.suffix in {".sqlite", ".sqlite3"}:
                            snapshot = Path(scratch) / "copy.sqlite"
                            with closing(sqlite3.connect(file.resolve().as_uri() + "?mode=ro", uri=True)) as source:
                                with closing(sqlite3.connect(snapshot)) as copy:
                                    source.backup(copy)
                            archive.write(snapshot, name.as_posix())
                            snapshot.unlink()
                        else:
                            archive.write(file, name.as_posix())
        except Exception:
            output.close()
            destination.unlink()
            raise


def restore_archive(source):
    with ZipFile(source) as archive, tempfile.TemporaryDirectory(prefix=".snc-restore-", dir=BANK) as scratch:
        stage = Path(scratch)
        names = set()
        for item in archive.infolist():
            name = PurePosixPath(item.filename)
            if (item.is_dir() or name.is_absolute() or ".." in name.parts or "\\" in item.filename
                    or ":" in item.filename or name in names or not transferable(name)):
                raise ValueError(f"지원하지 않는 백업 항목: {item.filename}")
            names.add(name)
            file = stage / name
            file.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as content, file.open("xb") as output:
                shutil.copyfileobj(content, output)
        roots = [root for root in ROOTS if (stage / root).is_dir()]
        if not roots:
            raise ValueError("백업에 복원할 데이터가 없습니다.")
        for root in roots:
            target = BANK / root
            if os.path.lexists(target) or not target.parent.resolve().is_relative_to(BANK):
                raise ValueError(f"기존 데이터를 보관한 새 작업 공간에서 복원하세요: {root}")
        restored = []
        try:
            for root in roots:
                target = BANK / root
                target.parent.mkdir(parents=True, exist_ok=True)
                (stage / root).rename(target)
                restored.append(root)
        except OSError:
            for root in reversed(restored):
                (BANK / root).rename(stage / root)
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("export", "restore"))
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    action = export_archive if args.command == "export" else restore_archive
    previous_umask = os.umask(0o077)
    try:
        action(args.archive.expanduser().resolve())
    finally:
        os.umask(previous_umask)
    print("SNC 데이터 백업" if args.command == "export" else "SNC 데이터 복원", "완료")


if __name__ == "__main__":
    main()
