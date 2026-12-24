---
name: verify
description: "Run comprehensive verification: build, types, lint, tests, secret scan, and console.log audit"
disable-model-invocation: true
argument-hint: "quick|full|pre-commit|pre-pr"
---
# Verification Command

Run comprehensive verification on current codebase state. This is the
user-invoked command for both tracks; the `verification-loop` skill covers the
.NET track in more depth and can load automatically.

## Instructions

Execute verification in this exact order:

1. **Build Check**
   - .NET: `dotnet build dotnet/ContosoUniversity.sln`
   - Node: `pnpm -C node build`
   - If it fails, report errors and STOP

2. **Type Check**
   - Node: `pnpm -C node build` is the type check (`tsc --noEmit`)
   - .NET: the compiler already checked types in step 1
   - Report all errors with file:line

3. **Lint Check**
   - .NET: `dotnet format dotnet/ContosoUniversity.sln --verify-no-changes`
   - Node: no linter is configured yet; report it as "not configured"
   - Report warnings and errors

4. **Test Suite**
   - .NET: `dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj`
   - Node: `pnpm -C node test`
   - Report pass/fail count

5. **Secret Scan**
   - Run the repository scanner against changed and untracked files:

     ```bash
     set -o pipefail
     { git diff HEAD --name-only --diff-filter=ACMRTUXB -z
       git ls-files --others --exclude-standard -z
     } | while IFS= read -r -d '' file; do
       result=$(jq -n --rawfile content "$file" \
         '{toolName:"edit",toolArgs:({content:$content}|tojson)}' |
         scripts/hooks/pre-tool-use-secret-scan.sh) || exit 1
       if [[ "$result" == *'"permissionDecision":"deny"'* ]]; then
         printf 'Potential secret detected: %s\n' "$file"
         exit 1
       fi
     done
     ```

   - Requires `jq`; report filenames only, never print the value

6. **Console.log Audit**
   - Search for console.log in source files
   - Report locations

7. **Git Status**
   - Show uncommitted changes
   - Show files modified since last commit

## Output

Produce a concise verification report:

```
VERIFICATION: [PASS/FAIL]

Build:    [OK/FAIL]
Types:    [OK/X errors]
Lint:     [OK/X issues]
Tests:    [X/Y passed]
Secrets:  [OK/X found]
Logs:     [OK/X console.logs]

Ready for PR: [YES/NO]
```

## Modes

- `quick` - Only build + types
- `full` - All checks (default)
- `pre-commit` - Checks relevant for commits
- `pre-pr` - Full checks plus security scan