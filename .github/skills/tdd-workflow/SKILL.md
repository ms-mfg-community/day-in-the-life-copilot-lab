---
name: tdd-workflow
description: Use this skill when writing new features, fixing bugs, or refactoring code. Enforces test-driven development with 80%+ coverage including unit, integration, and E2E tests.
---

# Test-Driven Development Workflow

This skill ensures all code development follows TDD principles with comprehensive test coverage.

## When to Activate

- Writing new features or functionality
- Fixing bugs or issues
- Refactoring existing code
- Adding controller actions or service methods
- Creating new domain entities or repositories

For copy-ready test patterns that match this repo's test projects, see
`dotnet-testing`. This skill covers the process. Service, DTO and exception
names in the examples (`CreateCourseAsync`, `CreateCourseDto`) are illustrative:
they stand for the code you are about to write.

## Core Principles

### 1. Tests BEFORE Code
ALWAYS write tests first, then implement code to make tests pass.

### 2. Coverage Requirements
- Minimum 80% coverage (unit + integration + E2E)
- All edge cases covered
- Error scenarios tested
- Boundary conditions verified

### 3. Test Types

#### Unit Tests (xUnit)
- Individual service methods
- Domain entity logic
- Repository operations (with in-memory DB)
- Helpers and utilities

#### Integration Tests (WebApplicationFactory)
- Controller endpoints
- Database operations with EF Core
- Service interactions
- Middleware behavior

#### E2E Tests (Playwright)
- Critical user flows
- Complete workflows
- Browser automation
- UI interactions

## TDD Workflow Steps

### Step 1: Write User Journeys
```
As a [role], I want to [action], so that [benefit]

Example:
As an administrator, I want to create a new course with credits,
so that students can enroll in it next semester.
```

### Step 2: Generate Test Cases
For each user journey, create comprehensive test cases:

```csharp
public class CourseServiceTests
{
    [Fact]
    public async Task CreateCourse_ValidData_ReturnsCourse() { }

    [Fact]
    public async Task CreateCourse_DuplicateTitle_ThrowsException() { }

    [Fact]
    public async Task CreateCourse_InvalidCredits_ThrowsValidationException() { }

    [Fact]
    public async Task CreateCourse_NonExistentDepartment_ThrowsNotFoundException() { }
}
```

### Step 3: Run Tests (They Should Fail)
```bash
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj
# Tests should fail - we haven't implemented yet
```

### Step 4: Implement Code
Write minimal code to make tests pass:

```csharp
// Implementation guided by tests
public async Task<Course> CreateCourseAsync(CreateCourseDto dto)
{
    // Minimal implementation to pass tests
}
```

### Step 5: Run Tests Again
```bash
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj
# Tests should now pass
```

### Step 6: Refactor
Improve code quality while keeping tests green:
- Remove duplication
- Improve naming
- Optimize performance
- Enhance readability

### Step 7: Verify Coverage
```bash
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage"
# Verify 80%+ coverage achieved
```

## Testing Patterns

### Unit Test Pattern (xUnit + Moq)
```csharp
using ContosoUniversity.Core.Interfaces;
using ContosoUniversity.Core.Models;
using ContosoUniversity.Web.Controllers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;

public class StudentsControllerTests
{
    private readonly Mock<IRepository<Student>> _mockRepository = new();
    private readonly StudentsController _controller;

    public StudentsControllerTests()
    {
        _controller = new StudentsController(
            _mockRepository.Object,
            Mock.Of<INotificationService>(),
            Mock.Of<ILogger<StudentsController>>());
    }

    [Fact]
    public async Task Details_ExistingId_ReturnsStudent()
    {
        // Arrange
        var expected = new Student { ID = 1, LastName = "Smith", FirstMidName = "John" };
        _mockRepository.Setup(r => r.GetByIdAsync(1)).ReturnsAsync(expected);

        // Act
        var result = await _controller.Details(1);

        // Assert
        var view = Assert.IsType<ViewResult>(result);
        var model = Assert.IsType<Student>(view.Model);
        Assert.Equal("Smith", model.LastName);
    }

    [Fact]
    public async Task Details_NonExistentId_ReturnsNotFound()
    {
        // Arrange
        _mockRepository.Setup(r => r.GetByIdAsync(999)).ReturnsAsync((Student?)null);

        // Act
        var result = await _controller.Details(999);

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Fact]
    public async Task Create_MissingEnrollmentDate_ReturnsViewWithoutSaving()
    {
        // Arrange
        var student = new Student { LastName = "Smith", FirstMidName = "John" };

        // Act
        var result = await _controller.Create(student);

        // Assert
        Assert.IsType<ViewResult>(result);
        _mockRepository.Verify(r => r.AddAsync(It.IsAny<Student>()), Times.Never);
    }
}
```

### Integration Test Pattern (WebApplicationFactory)
```csharp
using System.Net;
using ContosoUniversity.Tests.Infrastructure;
using Xunit;

// BaseIntegrationTest resets and reseeds the SQLite in-memory database per test
public class StudentIntegrationTests : BaseIntegrationTest
{
    public StudentIntegrationTests(CustomWebApplicationFactory<Program> factory)
        : base(factory) { }

    [Fact]
    public async Task GetStudents_AsAdmin_ReturnsSuccessStatusCode()
    {
        // Arrange: the action is [Authorize(Roles = "Admin,Teacher")]
        using var client = Factory.CreateAuthenticatedClient("Admin");

        // Act
        var response = await client.GetAsync("/Students");

        // Assert
        response.EnsureSuccessStatusCode();
        Assert.Equal("text/html; charset=utf-8",
            response.Content.Headers.ContentType?.ToString());
    }

    [Fact]
    public async Task GetStudent_NonExistentId_ReturnsNotFound()
    {
        // Arrange
        using var client = Factory.CreateAuthenticatedClient("Admin");

        // Act
        var response = await client.GetAsync("/Students/Details/99999");

        // Assert
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
```

### E2E Test Pattern (Playwright)
The E2E project uses NUnit with `PageTest`. `TestEndpoint` reads `E2E_BASE_URL`
and falls back to `https://localhost:52379`.

```csharp
using Microsoft.Playwright.NUnit;
using NUnit.Framework;

[TestFixture]
public class StudentE2ETests : PageTest
{
    private static string BaseUrl =>
        TestEndpoint.Resolve(Environment.GetEnvironmentVariable("E2E_BASE_URL"));

    [SetUp]
    public async Task SignIn()
    {
        await Page.GotoAsync($"{BaseUrl}/Account/SignIn");
        await Expect(Page).ToHaveURLAsync($"{BaseUrl}/");
    }

    [Test]
    public async Task User_CanViewStudentList()
    {
        await Page.GotoAsync($"{BaseUrl}/Students");

        await Expect(Page.Locator("h2")).ToContainTextAsync("Students");
        await Expect(Page.Locator("table tbody tr").First).ToBeVisibleAsync();
    }

    [Test]
    public async Task User_CanCreateNewStudent()
    {
        await Page.GotoAsync($"{BaseUrl}/Students/Create");

        // Fill the form
        await Page.FillAsync("#LastName", "TestStudent");
        await Page.FillAsync("#FirstMidName", "Integration");
        await Page.FillAsync("#EnrollmentDate", "2024-09-01");

        // Submit
        await Page.ClickAsync("input[type='submit'][value='Create']");

        // Verify redirect to index
        await Expect(Page).ToHaveURLAsync($"{BaseUrl}/Students");
    }
}
```

## Test File Organization

```
dotnet/ContosoUniversity.Tests/
├── Controllers/
│   ├── StudentsControllerTests.cs
│   └── DepartmentsControllerTests.cs
├── Integration/
│   ├── StudentIntegrationTests.cs
│   └── PreparedDatabaseTests.cs
├── Services/
│   ├── BlobStorageServiceTests.cs
│   └── ServiceBusNotificationServiceTests.cs
├── Infrastructure/                       # Shared fixtures, not tests
│   ├── BaseIntegrationTest.cs
│   ├── CustomWebApplicationFactory.cs
│   └── TestDataSeeder.cs
└── AuthorizationTests.cs

dotnet/ContosoUniversity.PlaywrightTests/
├── UnitTest1.cs                          # CourseEditTests
├── TestEndpoint.cs                       # Resolves E2E_BASE_URL
└── TestEndpointTests.cs
```

## Mocking with Moq

### Repository Mock
```csharp
var mockRepo = new Mock<IRepository<Student>>();
mockRepo.Setup(r => r.GetAllAsync())
    .ReturnsAsync(new List<Student>
    {
        new() { ID = 1, LastName = "Smith", FirstMidName = "John" },
        new() { ID = 2, LastName = "Doe", FirstMidName = "Jane" }
    });
```

### DbContext with In-Memory Database
```csharp
private static SchoolContext CreateInMemoryContext()
{
    var options = new DbContextOptionsBuilder<SchoolContext>()
        .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
        .Options;

    var context = new SchoolContext(options);
    context.Database.EnsureCreated();
    return context;
}
```

### Logger Mock
```csharp
var mockLogger = new Mock<ILogger<StudentsController>>();
// Verify logging occurred
mockLogger.Verify(
    x => x.Log(
        LogLevel.Error,
        It.IsAny<EventId>(),
        It.IsAny<It.IsAnyType>(),
        It.IsAny<Exception>(),
        It.IsAny<Func<It.IsAnyType, Exception?, string>>()),
    Times.Once);
```

## Test Coverage Verification

### Run Coverage Report
```bash
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage"
# or with ReportGenerator
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage" -- DataCollectionRunSettings.DataCollectors.DataCollector.Configuration.Format=cobertura
reportgenerator -reports:**/coverage.cobertura.xml -targetdir:coverage-report
```

## Common Testing Mistakes to Avoid

### ❌ WRONG: Testing Implementation Details
```csharp
// Don't test private methods or internal state
Assert.Equal(5, service._internalCounter);
```

### ✅ CORRECT: Test Observable Behavior
```csharp
// Test the public contract
var result = await service.GetStudentsAsync();
Assert.Equal(5, result.Count);
```

### ❌ WRONG: Brittle Selectors in E2E
```csharp
// Breaks easily
await page.ClickAsync(".css-class-xyz");
```

### ✅ CORRECT: Semantic Selectors
```csharp
// Resilient to changes
await page.ClickAsync("text=Submit");
await page.ClickAsync("[data-testid='submit-button']");
```

### ❌ WRONG: No Test Isolation
```csharp
// Tests share state — order-dependent
[Fact] public async Task CreatesStudent() { /* inserts into shared DB */ }
[Fact] public async Task UpdatesSameStudent() { /* depends on previous test */ }
```

### ✅ CORRECT: Independent Tests
```csharp
// Each test creates its own data
[Fact]
public async Task CreatesStudent()
{
    using var context = CreateInMemoryContext();
    // Test logic with isolated DB
}
```

## Continuous Testing

### Watch Mode During Development
```bash
dotnet watch test --project dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj
# Tests run automatically on file changes
```

### CI/CD Integration
```yaml
# GitHub Actions
- name: Run Tests
  run: dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage" --logger "trx"
- name: Upload Coverage
  uses: codecov/codecov-action@v7
  with:
    token: ${{ secrets.CODECOV_TOKEN }}
```

## Best Practices

1. **Write Tests First** — Always TDD
2. **One Assert Per Test** — Focus on single behavior
3. **MethodName_Condition_ExpectedResult** — Clear naming convention
4. **Arrange-Act-Assert** — Clear test structure
5. **Mock External Dependencies** — Use Moq for isolation
6. **Test Edge Cases** — Null, empty, boundary values
7. **Test Error Paths** — Not just happy paths
8. **Keep Tests Fast** — Unit tests < 50ms each
9. **Clean Up After Tests** — Use `IDisposable` / `IAsyncLifetime`
10. **Review Coverage Reports** — Identify gaps

## Success Metrics

- 80%+ code coverage achieved
- All tests passing (green)
- No skipped or disabled tests
- Fast test execution (< 30s for unit tests)
- E2E tests cover critical user flows
- Tests catch bugs before production

---

**Remember**: Tests are not optional. They are the safety net that enables confident refactoring, rapid development, and production reliability.
