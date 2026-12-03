# Higher-quality export: Updates.gdb pyramids → public/ortho PNG+alpha.
# Dudahiddi uses overview 1; other sectors use overview 2 (was 3 — too soft).
# $env:PATH = "C:\Program Files\QGIS 4.2.2\bin;" + $env:PATH

$ErrorActionPreference = "Stop"
$gdb = "C:\ALL IMAGE\Updates.gdb"
$outDir = Join-Path $PSScriptRoot "..\public\ortho"
$tmpDir = Join-Path $PSScriptRoot "..\tmp-ortho"
New-Item -ItemType Directory -Force -Path $outDir, $tmpDir | Out-Null

$names = @(
  @{ Name = "Dudahiddi"; Overview = 1 },
  @{ Name = "Garabcase"; Overview = 2 },
  @{ Name = "Kaaraamardha"; Overview = 2 },
  @{ Name = "Laaca"; Overview = 2 },
  @{ Name = "Qoordheere"; Overview = 2 }
)
$tiles = @()

foreach ($item in $names) {
  $n = $item.Name
  $ov = $item.Overview
  $src = "OpenFileGDB:${gdb}:$n"
  $png = Join-Path $outDir "$n.png"
  $tmpRgb = Join-Path $tmpDir "$n-rgb.png"
  $tmp = Join-Path $tmpDir "$n-rgba.tif"

  Write-Host "Exporting $n (overview $ov + alpha)..."
  & gdal_translate -of PNG -oo OVERVIEW_LEVEL=$ov -b 1 -b 2 -b 3 -mask mask $src $tmpRgb
  if ($LASTEXITCODE -ne 0) { throw "gdal_translate failed for $n" }

  & gdalwarp -overwrite -dstalpha $tmpRgb $tmp
  if ($LASTEXITCODE -ne 0) { throw "gdalwarp failed for $n" }

  & gdal_translate -of PNG -co WORLDFILE=YES $tmp $png
  if ($LASTEXITCODE -ne 0) { throw "final gdal_translate failed for $n" }

  $txt = & gdalinfo $png | Out-String
  $size = [regex]::Match($txt, "Size is\s+(\d+),\s+(\d+)")
  $ul = [regex]::Match($txt, "Upper Left\s+\(\s*([-\d\.]+),\s*([-\d\.]+)\)")
  $lr = [regex]::Match($txt, "Lower Right\s+\(\s*([-\d\.]+),\s*([-\d\.]+)\)")
  if (-not $size.Success -or -not $ul.Success -or -not $lr.Success) {
    throw "Could not parse gdalinfo for $n"
  }

  $w = [int]$size.Groups[1].Value
  $h = [int]$size.Groups[2].Value
  $tiles += @{
    id = $n
    url = "/ortho/$n.png"
    west = [double]$ul.Groups[1].Value
    north = [double]$ul.Groups[2].Value
    east = [double]$lr.Groups[1].Value
    south = [double]$lr.Groups[2].Value
    width = $w
    height = $h
  }
  $mb = [math]::Round((Get-Item $png).Length / 1MB, 1)
  Write-Host "  -> ${w}x${h}  ${mb} MB"
  Remove-Item $tmpRgb, $tmp -Force -ErrorAction SilentlyContinue
}

$json = @{ crs = "EPSG:20138"; tiles = $tiles } | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText((Join-Path $outDir "manifest.json"), $json)
Write-Host "Done — $($tiles.Count) higher-quality ortho tiles"
