param(
  [ValidateSet("claude", "custom")]
  [string]$Client = "claude",
  [string]$ConfigPath,
  [string]$Name = "qcs",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

if ($Client -eq "claude") {
  $ConfigPath = Join-Path $env:APPDATA "Claude\\claude_desktop_config.json"
} elseif ([string]::IsNullOrWhiteSpace($ConfigPath)) {
  throw "ConfigPath is required when Client is custom."
}

$configDir = Split-Path -Parent $ConfigPath
if (-not (Test-Path $configDir)) {
  New-Item -ItemType Directory -Path $configDir -Force | Out-Null
}

$configObject = @{}
if (Test-Path $ConfigPath) {
  $raw = Get-Content -Path $ConfigPath -Raw
  if (-not [string]::IsNullOrWhiteSpace($raw)) {
    try {
      $configObject = $raw | ConvertFrom-Json
    } catch {
      throw "Failed to parse JSON in $ConfigPath. Fix or delete the file and retry."
    }
  }
}

if (-not $configObject.mcpServers) {
  $configObject | Add-Member -NotePropertyName "mcpServers" -NotePropertyValue @{}
}

$configObject.mcpServers.$Name = @{
  command = "bun"
  args = @("run", "src/cli.ts", "mcp")
  cwd = $repoRoot.Path
}

$json = $configObject | ConvertTo-Json -Depth 6

if ($DryRun) {
  Write-Host "Would write MCP config to $ConfigPath:"
  Write-Host $json
  exit 0
}

Set-Content -Path $ConfigPath -Value $json -Encoding UTF8
Write-Host "MCP config updated: $ConfigPath"
