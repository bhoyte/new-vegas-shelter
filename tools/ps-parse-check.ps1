# Parse-check PowerShell scripts without running them (AGENTS.md rule 8: every .ps1 before sending).
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\ps-parse-check.ps1 <file.ps1> [...]
# Exit 0 when every file parses, 1 otherwise.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Paths)
$bad = 0
foreach ($p in $Paths) {
    $tokens = $null; $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $p).Path, [ref]$tokens, [ref]$errors)
    if ($errors -and $errors.Count) {
        $bad++
        foreach ($e in $errors) { Write-Output ("{0}:{1}: {2}" -f $p, $e.Extent.StartLineNumber, $e.Message) }
    }
}
if ($bad) { Write-Output "$bad script(s) failed to parse"; exit 1 }
Write-Output ("{0} script(s) parse ok" -f $Paths.Count)
exit 0
