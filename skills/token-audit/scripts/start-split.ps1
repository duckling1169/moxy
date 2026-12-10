# Measures a fresh Claude session's starting tokens with the claude.ai connectors and slash commands turned off, one at a time. Spends a few tiny Haiku calls.
$ErrorActionPreference = 'Stop'
$dir = Join-Path ([System.IO.Path]::GetTempPath()) ('start-split-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null

function Invoke-Start([string]$label, [string[]]$flags) {
  Push-Location $dir
  try {
    $json = (& claude -p 'Reply with OK.' --model haiku --output-format json @flags) | Out-String
    $usage = ($json | ConvertFrom-Json).usage
  } finally {
    Pop-Location
  }
  $tokens = [int]$usage.input_tokens + [int]$usage.cache_creation_input_tokens + [int]$usage.cache_read_input_tokens
  [pscustomobject]@{ Variant = $label; StartingTokens = $tokens }
}

try {
  $a = Invoke-Start 'a as is' @()
  $env:ENABLE_CLAUDEAI_MCP_SERVERS = 'false'
  $b = Invoke-Start 'b no claude.ai connectors' @()
  $c = Invoke-Start 'c plus no slash commands' @('--disable-slash-commands')
  foreach ($r in @($a, $b, $c)) {
    $r | Add-Member -NotePropertyName DiffFromA -NotePropertyValue ($r.StartingTokens - $a.StartingTokens)
    Write-Output ('{0}: {1} starting tokens ({2:+#;-#;0} vs a)' -f $r.Variant, $r.StartingTokens, $r.DiffFromA)
  }
} finally {
  Remove-Item Env:ENABLE_CLAUDEAI_MCP_SERVERS -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
}
