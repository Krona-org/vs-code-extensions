#!/usr/bin/env python3
"""
Packs every extension under extensions/<name> into releases/<name>-<version>.vsix
without requiring Node/vsce (pure Python standard library).
"""
import json
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent
EXT_ROOT = ROOT / "extensions"
OUT_DIR = ROOT / "releases"

SKIP_DIRS = {"node_modules", ".git", "__pycache__", "src", "bin"}
SKIP_FILES = {".vsixmanifest", ".vscodeignore", "build_vsix.py", "tsconfig.json", "esbuild.js"}
SKIP_EXTS = {".vsix", ".map"}

MIME_MAP = {
    "json": "application/json",
    "vsixmanifest": "text/xml",
    "xml": "text/xml",
    "md": "text/markdown",
    "txt": "text/plain",
    "js": "application/javascript",
    "css": "text/css",
    "html": "text/html",
    "svg": "image/svg+xml",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "ico": "image/x-icon",
    "woff2": "font/woff2",
}


def build_content_types(extensions_seen: set[str]) -> str:
    exts = set(extensions_seen) | {"json", "vsixmanifest"}
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    ]
    for ext in sorted(exts):
        mime = MIME_MAP.get(ext, "application/octet-stream")
        lines.append(f'  <Default Extension="{escape(ext)}" ContentType="{mime}" />')
    lines.append("</Types>")
    return "\n".join(lines) + "\n"


def build_manifest(pkg: dict, readme_rel: str | None, license_rel: str | None) -> str:
    ext_id = escape(str(pkg["name"]))
    version = escape(str(pkg["version"]))
    publisher = escape(str(pkg.get("publisher", "local")))
    display_name = escape(str(pkg.get("displayName", pkg["name"])))
    description = escape(str(pkg.get("description", "")))
    categories = escape(",".join(pkg.get("categories", ["Other"])))

    assets = [
        '    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />'
    ]
    if readme_rel:
        assets.append(
            f'    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/{escape(readme_rel)}" Addressable="true" />'
        )
    if license_rel:
        assets.append(
            f'    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/{escape(license_rel)}" Addressable="true" />'
        )
    assets_xml = "\n".join(assets)

    return f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Id="{ext_id}" Version="{version}" Language="en-US" Publisher="{publisher}" />
    <DisplayName>{display_name}</DisplayName>
    <Description xml:space="preserve">{description}</Description>
    <Categories>{categories}</Categories>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
{assets_xml}
  </Assets>
</PackageManifest>
"""


def pack_extension(ext_dir: Path) -> Path:
    pkg_path = ext_dir / "package.json"
    pkg = json.loads(pkg_path.read_text(encoding="utf-8-sig"))
    pkg.pop("__metadata", None)
    # Keep package.json clean (BOM-free UTF-8) in the repo as well
    pkg_path.write_text(json.dumps(pkg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    out_path = OUT_DIR / f"{pkg['name']}-{pkg['version']}.vsix"
    files_to_pack: list[tuple[Path, str]] = []
    exts_seen: set[str] = set()
    readme_rel: str | None = None
    license_rel: str | None = None

    for path in sorted(ext_dir.rglob("*")):
        if path.is_dir():
            continue
        rel_parts = path.relative_to(ext_dir).parts
        if any(p in SKIP_DIRS for p in rel_parts[:-1]):
            continue
        if path.name in SKIP_FILES or path.suffix.lower() in SKIP_EXTS:
            continue

        rel_posix = "/".join(rel_parts)
        if rel_posix.lower() == "readme.md":
            readme_rel = rel_posix
        elif rel_posix.lower() in ("license", "license.txt", "license.md"):
            license_rel = rel_posix

        if path.suffix:
            exts_seen.add(path.suffix.lstrip(".").lower())
        files_to_pack.append((path, rel_posix))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", build_content_types(exts_seen))
        zf.writestr("extension.vsixmanifest", build_manifest(pkg, readme_rel, license_rel))
        for src_file, rel_posix in files_to_pack:
            if rel_posix == "package.json":
                zf.writestr("extension/package.json", json.dumps(pkg, indent=2, ensure_ascii=False) + "\n")
            else:
                zf.write(src_file, f"extension/{rel_posix}")

    return out_path


def main() -> None:
    if not EXT_ROOT.exists():
        raise SystemExit(f"Missing folder: {EXT_ROOT}")
    packed = []
    for ext_dir in sorted(EXT_ROOT.iterdir()):
        if ext_dir.is_dir() and (ext_dir / "package.json").exists():
            out = pack_extension(ext_dir)
            packed.append(out)
            print(f"[OK] {out.name} ({out.stat().st_size:,} bytes)")
    print(f"\nPacked {len(packed)} extension(s) into {OUT_DIR}")


if __name__ == "__main__":
    main()
