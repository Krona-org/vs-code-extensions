import json
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DIST_DIR = BASE_DIR
VSIX_PATH = DIST_DIR / "emerald-syntax-0.1.0.vsix"

with open(BASE_DIR / "package.json", "r", encoding="utf-8") as f:
    pkg = json.load(f)

content_types_xml = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="json" ContentType="application/json" />
    <Default Extension="vsixmanifest" ContentType="text/xml" />
    <Default Extension="md" ContentType="text/markdown" />
    <Default Extension="js" ContentType="application/javascript" />
</Types>"""

vsix_manifest_xml = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Id="{pkg['name']}" Version="{pkg['version']}" Language="en-US" Publisher="{pkg.get('publisher', 'local-developer')}" />
    <DisplayName>{pkg['displayName']}</DisplayName>
    <Description xml:space="preserve">{pkg['description']}</Description>
    <Categories>Other, Programming Languages</Categories>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>"""

with zipfile.ZipFile(VSIX_PATH, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", content_types_xml)
    z.writestr("extension.vsixmanifest", vsix_manifest_xml)
    
    # Pack extension files
    for item in [
        ("package.json", "extension/package.json"),
        ("extension.js", "extension/extension.js"),
        ("README.md", "extension/README.md"),
    ]:
        src = BASE_DIR / item[0]
        if src.exists():
            z.write(src, item[1])

print(f"Successfully generated: {VSIX_PATH.name}")
