---
name: test-coverage
description: "Analyze test coverage, identify files below 80% threshold, and generate missing tests"
disable-model-invocation: true
---
# Test Coverage

Analyze test coverage and generate missing tests:

1. Run tests with coverage for the track you changed:
   - .NET: `dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage"`
   - Node: `pnpm -C node exec vitest run --coverage`

2. Analyze the coverage report:
   - .NET: `coverage.cobertura.xml` under `dotnet/ContosoUniversity.Tests/TestResults/`
   - Node: `node/coverage/coverage-summary.json`

3. Identify files below 80% coverage threshold

4. For each under-covered file:
   - Analyze untested code paths
   - Generate unit tests for functions
   - Generate integration tests for APIs
   - Generate E2E tests for critical flows

5. Verify new tests pass

6. Show before/after coverage metrics

7. Ensure project reaches 80%+ overall coverage

Focus on:
- Happy path scenarios
- Error handling
- Edge cases (null, undefined, empty)
- Boundary conditions