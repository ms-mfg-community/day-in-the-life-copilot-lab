---
name: dotnet-testing
description: .NET testing patterns for ContosoUniversity using xUnit, Moq, and WebApplicationFactory. Covers unit tests, integration tests, test infrastructure, mocking, and naming conventions.
---

# .NET Testing Patterns

Testing patterns and infrastructure for ASP.NET Core applications using xUnit, Moq, and WebApplicationFactory.

## When to Activate

- Writing or reviewing .NET test files (`*Tests.cs`, `*Test.cs`)
- Discussing xUnit, Moq, or WebApplicationFactory
- Creating test infrastructure for ASP.NET Core projects
- Asking about test coverage for .NET code

For the red-green-refactor process, use `tdd-workflow`. This skill covers the
test patterns themselves.

## Test Naming Convention

Use the `MethodName_Condition_ExpectedResult` pattern for all test methods:

```csharp
[Fact]
public async Task GetByIdAsync_ValidId_ReturnsStudent()

[Fact]
public async Task GetByIdAsync_InvalidId_ReturnsNull()

[Fact]
public async Task Create_InvalidModel_ReturnsViewWithErrors()

[Theory]
[InlineData("")]
[InlineData(null)]
public async Task Create_EmptyLastName_FailsValidation(string? lastName)
```

## Unit Test Patterns

### Controller Tests with Mocked Dependencies

```csharp
using Moq;
using Xunit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using ContosoUniversity.Core.Interfaces;
using ContosoUniversity.Core.Models;
using ContosoUniversity.Web.Controllers;
using ContosoUniversity.Web.Models;

public class StudentsControllerTests
{
    private readonly Mock<IRepository<Student>> _mockRepo = new();
    private readonly Mock<INotificationService> _mockNotification = new();
    private readonly Mock<ILogger<StudentsController>> _mockLogger = new();
    private readonly StudentsController _controller;

    public StudentsControllerTests()
    {
        _controller = new StudentsController(
            _mockRepo.Object,
            _mockNotification.Object,
            _mockLogger.Object);
    }

    [Fact]
    public async Task Index_WithStudents_ReturnsPaginatedList()
    {
        // Arrange
        var students = new List<Student>
        {
            new() { ID = 1, FirstMidName = "Carson", LastName = "Alexander" },
            new() { ID = 2, FirstMidName = "Meredith", LastName = "Alonso" }
        };
        _mockRepo.Setup(r => r.GetQueryable()).Returns(students.AsQueryable());

        // Act
        var result = await _controller.Index("", "", "", 1);

        // Assert
        var viewResult = Assert.IsType<ViewResult>(result);
        var model = Assert.IsAssignableFrom<PaginatedList<Student>>(viewResult.Model);
        Assert.Equal(2, model.Count);
    }

    [Fact]
    public async Task Details_NullId_ReturnsBadRequest()
    {
        // Act
        var result = await _controller.Details(null);

        // Assert
        Assert.IsType<BadRequestResult>(result);
    }

    [Fact]
    public async Task Details_NonExistentId_ReturnsNotFound()
    {
        // Arrange
        _mockRepo.Setup(r => r.GetByIdAsync(999)).ReturnsAsync((Student?)null);

        // Act
        var result = await _controller.Details(999);

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }
}
```

### Testing Model Validation

```csharp
[Fact]
public void Student_MissingLastName_FailsValidation()
{
    // Arrange
    var student = new Student { FirstMidName = "Test" };
    var context = new ValidationContext(student);
    var results = new List<ValidationResult>();

    // Act
    var isValid = Validator.TryValidateObject(student, context, results, true);

    // Assert
    Assert.False(isValid);
    Assert.Contains(results, r => r.MemberNames.Contains("LastName"));
}
```

## Integration Test Patterns

### WebApplicationFactory Setup

Reuse the factory in
`dotnet/ContosoUniversity.Tests/Infrastructure/CustomWebApplicationFactory.cs`
instead of writing a new one. This is its core, shortened:

```csharp
public class CustomWebApplicationFactory<TProgram> : WebApplicationFactory<TProgram>
    where TProgram : class
{
    private DbConnection? _connection;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureServices(services =>
        {
            // Replace the production database with SQLite in-memory
            services.RemoveAll(typeof(DbContextOptions<SchoolContext>));
            services.RemoveAll(typeof(SchoolContext));
            _connection = new SqliteConnection("DataSource=:memory:");
            _connection.Open(); // the database lives as long as this connection
            services.AddDbContext<SchoolContext>(options => options.UseSqlite(_connection));

            // Replace Azure-backed services with mocks
            services.RemoveAll(typeof(INotificationService));
            services.RemoveAll(typeof(IFileStorageService));
            services.AddSingleton(new Mock<INotificationService>().Object);
            services.AddSingleton(new Mock<IFileStorageService>().Object);
        });
    }
}
```

### Integration Test Class

Extend `BaseIntegrationTest`, which resets and reseeds the database for each
test. Most actions carry `[Authorize(Roles = ...)]`, so request a client with a
role that the action accepts:

```csharp
public class StudentIntegrationTests : BaseIntegrationTest
{
    public StudentIntegrationTests(CustomWebApplicationFactory<Program> factory)
        : base(factory) { }

    [Fact]
    public async Task GetStudents_AsAdmin_ReturnsSuccessAndHtml()
    {
        // Arrange
        using var client = Factory.CreateAuthenticatedClient("Admin");

        // Act
        var response = await client.GetAsync("/Students");

        // Assert
        response.EnsureSuccessStatusCode();
        var content = await response.Content.ReadAsStringAsync();
        Assert.Contains("Students", content);
    }

    [Fact]
    public async Task GetStudent_NonExistentId_Returns404()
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

## Mocking Patterns

### Common Mock Setups

```csharp
// Return a specific result
_mockRepo.Setup(r => r.GetByIdAsync(1))
    .ReturnsAsync(new Student { ID = 1, LastName = "Test" });

// Return null (entity not found)
_mockRepo.Setup(r => r.GetByIdAsync(It.IsAny<int>()))
    .ReturnsAsync((Student?)null);

// Throw an exception
_mockRepo.Setup(r => r.GetAllAsync())
    .ThrowsAsync(new InvalidOperationException("Database unavailable"));

// Verify method was called
_mockRepo.Verify(r => r.UpdateAsync(It.Is<Student>(s => s.LastName == "Updated")),
    Times.Once);

// Capture argument (AddAsync returns the added entity)
Student? capturedStudent = null;
_mockRepo.Setup(r => r.AddAsync(It.IsAny<Student>()))
    .Callback<Student>(s => capturedStudent = s)
    .ReturnsAsync((Student s) => s);
```

### Mocking Services

```csharp
// This is the overload that BaseController calls. Moq expressions cannot omit
// optional arguments, so pass every one.
var mockNotification = new Mock<INotificationService>();
mockNotification.Setup(n => n.SendNotificationAsync(
        It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string?>(),
        It.IsAny<EntityOperation>(), It.IsAny<string?>()))
    .Returns(Task.CompletedTask);

var mockFileStorage = new Mock<IFileStorageService>();
mockFileStorage.Setup(f => f.UploadFileAsync(
        It.IsAny<Stream>(), It.IsAny<string>(), It.IsAny<string>()))
    .ReturnsAsync("http://test.local/test-file.jpg");
```

## Test Data Helpers

`dotnet/ContosoUniversity.Tests/Infrastructure/TestDataSeeder.cs` seeds
departments, instructors, courses, students and enrollments. Save parents before
children: SQLite enforces foreign keys, so a course needs an existing department.

```csharp
public static class TestDataSeeder
{
    public static void SeedTestData(SchoolContext context)
    {
        if (context.Students.Any()) return; // already seeded

        var department = new Department
        {
            Name = "Computer Science",
            Budget = 100000,
            StartDate = DateTime.Parse("2020-09-01"),
            DepartmentType = "Engineering"
        };
        context.Departments.Add(department);
        context.SaveChanges();

        context.Courses.Add(new Course
        {
            CourseID = 1050,
            Title = "Chemistry",
            Credits = 3,
            DepartmentID = department.DepartmentID
        });
        context.Students.Add(new Student
        {
            FirstMidName = "Carson",
            LastName = "Alexander",
            EnrollmentDate = DateTime.Parse("2010-09-01")
        });
        context.SaveChanges();
    }
}
```

## Edge Cases to Always Test

| Category | Examples |
|----------|----------|
| Null inputs | `null` ID, `null` model |
| Empty collections | No students in database |
| Invalid IDs | 0, -1, `int.MaxValue`, non-existent |
| Validation failures | Missing required fields, exceeding string lengths |
| Concurrent access | Two updates to same entity |
| Database errors | Connection failures, constraint violations |

## Playwright E2E Patterns

The E2E project uses NUnit with `PageTest`, not xUnit. `TestEndpoint` reads
`E2E_BASE_URL`, and the student pages need a signed-in user.

```csharp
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
    public async Task StudentList_DisplaysStudents()
    {
        await Page.GotoAsync($"{BaseUrl}/Students");
        await Expect(Page.Locator("h2")).ToContainTextAsync("Students");
        await Expect(Page.Locator("table tbody tr").First).ToBeVisibleAsync();
    }

    [Test]
    public async Task CreateStudent_ValidData_RedirectsToIndex()
    {
        await Page.GotoAsync($"{BaseUrl}/Students/Create");
        await Page.FillAsync("#LastName", "TestStudent");
        await Page.FillAsync("#FirstMidName", "New");
        await Page.FillAsync("#EnrollmentDate", "2024-01-15");
        await Page.ClickAsync("input[type='submit'][value='Create']");

        await Expect(Page).ToHaveURLAsync($"{BaseUrl}/Students");
    }
}
```

## Test Commands

Run from the repository root and target the test project, not the solution (the
solution also contains the Playwright tests, which need a running app).

```bash
# Run all unit and integration tests
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj

# Filter by name
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --filter "FullyQualifiedName~Students"

# With coverage
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --collect:"XPlat Code Coverage"

# Verbose output
dotnet test dotnet/ContosoUniversity.Tests/ContosoUniversity.Tests.csproj --logger "console;verbosity=detailed"
```
