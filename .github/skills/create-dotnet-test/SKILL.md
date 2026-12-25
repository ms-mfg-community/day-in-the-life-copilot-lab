---
name: create-dotnet-test
description: "Generate xUnit tests for a ContosoUniversity class. Creates unit tests with Moq mocks following MethodName_Condition_ExpectedResult naming. Covers happy paths, edge cases, and error scenarios."
disable-model-invocation: true
---
# Create .NET Test

Generate comprehensive xUnit tests for a ContosoUniversity class. This is the
ContosoUniversity-specific command; `create-test` is the general xUnit version.

## Instructions

1. **Read the source file** specified by the user (or the currently open file)
2. **Identify all public methods** that need testing
3. **Check existing test patterns** in `dotnet/ContosoUniversity.Tests/`
4. **Generate a test class** following the conventions below

## Test File Location

- Controller tests → `dotnet/ContosoUniversity.Tests/Controllers/{Name}ControllerTests.cs`
- Integration tests → `dotnet/ContosoUniversity.Tests/Integration/{Name}IntegrationTests.cs` (extend `BaseIntegrationTest`)
- Service tests → `dotnet/ContosoUniversity.Tests/Services/{Name}Tests.cs`
- Model/validation tests → `dotnet/ContosoUniversity.Tests/Models/{Name}Tests.cs` (create the folder for the first one)

## Required Structure

Read the constructor of the class under test and mock every parameter it takes.
The template matches `StudentsController`; other controllers take more or
different parameters:

```csharp
using Moq;
using Xunit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using ContosoUniversity.Core.Models;
using ContosoUniversity.Core.Interfaces;
using ContosoUniversity.Web.Controllers;

namespace ContosoUniversity.Tests.Controllers;

public class {ClassName}Tests
{
    // Mock dependencies
    private readonly Mock<IRepository<{Entity}>> _mockRepo = new();
    private readonly Mock<INotificationService> _mockNotification = new();
    private readonly Mock<ILogger<{ClassName}>> _mockLogger = new();
    private readonly {ClassName} _sut; // System Under Test

    public {ClassName}Tests()
    {
        _sut = new {ClassName}(
            _mockRepo.Object,
            _mockNotification.Object,
            _mockLogger.Object);
    }

    // Tests follow...
}
```

## Naming Convention

Use `MethodName_Condition_ExpectedResult`:

- `Index_WithStudents_ReturnsViewWithStudentList`
- `Details_NullId_ReturnsBadRequest`
- `Create_ValidModel_RedirectsToIndex`
- `Delete_NonExistentId_ReturnsNotFound`

## Coverage Requirements

For each public method, generate tests for:

1. **Happy path** — expected input produces expected output
2. **Null/missing input** — null parameters, missing required fields
3. **Not found** — entity does not exist in database
4. **Validation failure** — invalid model state
5. **Error handling** — repository throws exception

## After Generating

1. Verify the test file compiles: `dotnet build dotnet/ContosoUniversity.Tests/`
2. Run the tests: `dotnet test dotnet/ContosoUniversity.Tests/ --filter "{ClassName}"` 
3. Report results to the user
