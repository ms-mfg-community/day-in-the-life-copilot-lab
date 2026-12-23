---
name: create-test
description: "Generate unit tests for a .NET component using xUnit with Arrange-Act-Assert pattern and 80%+ coverage"
disable-model-invocation: true
---
# Create Test

Generate comprehensive xUnit tests for a target .NET class or method. For
ContosoUniversity controllers and services, prefer `create-dotnet-test`, which
knows this repo's constructors and test folders.

## Process

1. **Analyze** the target class/method — identify public API, dependencies, and business rules.
2. **Generate** an xUnit test class with proper structure and naming.
3. **Cover** happy path, edge cases, and error scenarios.
4. **Mock** external dependencies using Moq.
5. **Verify** coverage targets are met.

## Test Naming Convention

Use the `MethodName_Condition_ExpectedResult()` pattern:

```csharp
[Fact]
public void GetById_WithValidId_ReturnsStudent() { }

[Fact]
public void GetById_WithInvalidId_ReturnsNull() { }

[Fact]
public void Create_WithNullName_ThrowsArgumentException() { }
```

## Test Structure

Use the Arrange-Act-Assert pattern:

```csharp
[Fact]
public void MethodName_Condition_ExpectedResult()
{
    // Arrange
    var sut = CreateSystemUnderTest();

    // Act
    var result = sut.MethodUnderTest();

    // Assert
    Assert.NotNull(result);
}
```

## Scenarios to Cover

- **Happy path** — valid inputs produce expected outputs
- **Edge cases** — null, empty, boundary values, zero, max values
- **Error scenarios** — invalid input, missing dependencies, exceptions
- **State transitions** — verify side effects and state changes

## Integration Tests

When testing controllers or endpoints, reuse the shared `WebApplicationFactory`
setup in `dotnet/ContosoUniversity.Tests/Infrastructure/`. It swaps in SQLite
in-memory, mocks the Azure services and can sign in with a role:

```csharp
public class StudentPageTests : BaseIntegrationTest
{
    public StudentPageTests(CustomWebApplicationFactory<Program> factory)
        : base(factory) { }

    [Fact]
    public async Task Index_AsAdmin_ReturnsSuccess()
    {
        using var client = Factory.CreateAuthenticatedClient("Admin");

        var response = await client.GetAsync("/Students");

        response.EnsureSuccessStatusCode();
    }
}
```

## Coverage Requirements

- **80% minimum** overall code coverage
- All public methods must have at least one test
- All error paths must be exercised
