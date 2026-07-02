param(
    [string]$ApiUrl = $env:CODEX_USAGE_API_URL,
    [string]$ApiKey = $env:CODEX_USAGE_API_KEY
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ApiUrl)) {
    $ApiUrl = "https://codex-stats.pantruskawka045.me/api/codex-data"
}

$ApiKey = "INSERT YOUR API KEY HERE"

if ([string]::IsNullOrWhiteSpace($ApiKey)) {
    throw "Missing API key. Pass -ApiKey or set CODEX_USAGE_API_KEY."
}

$codex = (Get-Command codex -ErrorAction Stop).Source
$powerShell = Get-Command pwsh -ErrorAction SilentlyContinue
if ($null -eq $powerShell) {
    $powerShell = Get-Command powershell -ErrorAction Stop
}

$psi = [System.Diagnostics.ProcessStartInfo]::new()
$psi.FileName = $powerShell.Source
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.CreateNoWindow = $true
$psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$codex`" app-server --stdio"

$proc = [System.Diagnostics.Process]::Start($psi)

function Send-JsonLine($obj) {
    $line = $obj | ConvertTo-Json -Depth 50 -Compress
    $proc.StandardInput.WriteLine($line)
    $proc.StandardInput.Flush()
}

function Wait-JsonRpcResponse($id, [int]$timeoutSeconds = 30) {
    $deadline = [DateTime]::UtcNow.AddSeconds($timeoutSeconds)

    while ([DateTime]::UtcNow -lt $deadline) {
        $line = $proc.StandardOutput.ReadLine()
        if ($null -eq $line) {
            throw "app-server closed stdout"
        }

        if ([string]::IsNullOrWhiteSpace($line)) {
            continue
        }

        $msg = $line | ConvertFrom-Json
        if ($msg.PSObject.Properties.Name -contains "id" -and "$($msg.id)" -eq "$id") {
            if ($msg.PSObject.Properties.Name -contains "error") {
                throw ($msg.error | ConvertTo-Json -Depth 50)
            }
            return $msg.result
        }
    }

    throw "Timed out waiting for JSON-RPC response id=$id"
}

try {
    Send-JsonLine @{
        method = "initialize"
        id = 0
        params = @{
            clientInfo = @{
                name = "usage_daily_powershell"
                title = "Usage Daily PowerShell"
                version = "0.1.0"
            }
        }
    }

    [void](Wait-JsonRpcResponse 0 30)

    Send-JsonLine @{
        method = "initialized"
    }

    Send-JsonLine @{
        method = "account/usage/read"
        id = 1
    }

    $result = Wait-JsonRpcResponse 1 60
    $body = $result | ConvertTo-Json -Depth 50 -Compress

    $response = Invoke-RestMethod `
        -Uri $ApiUrl `
        -Method Post `
        -ContentType "application/json" `
        -Headers @{ "x-api-key" = $ApiKey } `
        -Body $body

    $response | ConvertTo-Json -Depth 50
}
finally {
    try { $proc.StandardInput.Close() } catch {}
    if (-not $proc.HasExited) {
        try { $proc.Kill() } catch {}
    }
}
