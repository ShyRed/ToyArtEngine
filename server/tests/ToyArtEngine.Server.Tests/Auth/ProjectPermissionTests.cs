using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>The Project policies (§9.6, SEC-06): who may read and write the Project, and the unknown-Project failure.</summary>
public sealed class ProjectPermissionTests : IDisposable
{
    private const string ProjectId = "game";
    private readonly TempDatabase _temp = new();
    private readonly ProjectMemberRepository _members;
    private readonly AccountRepository _accounts;

    public ProjectPermissionTests()
    {
        _temp.Runner().Run();
        _members = new ProjectMemberRepository(_temp.Database);
        _accounts = new AccountRepository(_temp.Database);
    }

    [Theory]
    [InlineData("admin", true, true)]
    [InlineData("editor", true, true)]
    [InlineData("player", false, false)]
    public async Task GlobalRolesDecideWithoutMembership(string role, bool read, bool write)
    {
        var user = await UserAsync(role);

        Assert.Equal(read, await AllowedAsync(user, write: false));
        Assert.Equal(write, await AllowedAsync(user, write: true));
    }

    [Theory]
    [InlineData("editor", true, true)]
    [InlineData("viewer", true, false)]
    public async Task ProjectMembersReadAndEditorMembersWrite(string memberRole, bool read, bool write)
    {
        var user = await UserAsync("player");
        await _members.SetAsync(new ProjectMemberRecord(ProjectId, user.FindFirstValue(ClaimTypes.NameIdentifier)!, memberRole), CancellationToken.None);

        Assert.Equal(read, await AllowedAsync(user, write: false));
        Assert.Equal(write, await AllowedAsync(user, write: true));
    }

    [Fact]
    public async Task MembershipOfAnotherProjectDoesNotCount()
    {
        var user = await UserAsync("player");
        await _members.SetAsync(new ProjectMemberRecord("other", user.FindFirstValue(ClaimTypes.NameIdentifier)!, "editor"), CancellationToken.None);

        Assert.False(await AllowedAsync(user, write: false));
    }

    [Theory]
    [InlineData("Development", true, true)]
    [InlineData("Development", false, false)]
    [InlineData("Production", true, false)]
    [InlineData("Testing", true, false)]
    public async Task DevelopmentEditorsApplyOnlyInDevelopment(string environment, bool developmentEditors, bool allowed)
    {
        var user = await UserAsync("player");

        Assert.Equal(allowed, await AllowedAsync(user, write: true, environment, developmentEditors));
    }

    [Fact]
    public async Task AnotherProjectIdFailsWithTheUnknownProjectReason()
    {
        var user = await UserAsync("admin");
        var requirement = new ProjectPermissionRequirement(Write: false);
        var context = new AuthorizationHandlerContext([requirement], user, HttpWith("other-project"));

        await Handler("Production", true).HandleAsync(context);

        Assert.True(context.HasFailed);
        Assert.Equal(ProjectPermissionHandler.UnknownProjectReason, Assert.Single(context.FailureReasons).Message);
    }

    [Fact]
    public async Task AnUnknownProjectIsAnswered404AndAMissingPermission403()
    {
        var policy = new AuthorizationPolicyBuilder().AddRequirements(new ProjectPermissionRequirement(Write: true)).Build();
        var handler = new AuthorizationProblems();
        var unknownProject = AuthorizationFailure.Failed([new AuthorizationFailureReason(Handler("Production", true), ProjectPermissionHandler.UnknownProjectReason)]);

        var (projectStatus, projectBody) = await AnswerAsync(handler, policy, PolicyAuthorizationResult.Forbid(unknownProject));
        var (permissionStatus, permissionBody) = await AnswerAsync(handler, policy, PolicyAuthorizationResult.Forbid(AuthorizationFailure.ExplicitFail()));

        Assert.Equal(404, projectStatus);
        Assert.Contains("\"code\":\"TAE8809\"", projectBody, StringComparison.Ordinal);
        Assert.Equal(403, permissionStatus);
        Assert.Contains("\"code\":\"TAE8607\"", permissionBody, StringComparison.Ordinal);
        Assert.Contains("project editor", permissionBody, StringComparison.Ordinal);
    }

    public void Dispose() => _temp.Dispose();

    private static async Task<(int Status, string Body)> AnswerAsync(
        AuthorizationProblems handler, AuthorizationPolicy policy, PolicyAuthorizationResult result)
    {
        var http = HttpWith("other-project");
        using var body = new MemoryStream();
        http.Response.Body = body;
        await handler.HandleAsync(_ => Task.CompletedTask, http, policy, result);
        return (http.Response.StatusCode, System.Text.Encoding.UTF8.GetString(body.ToArray()));
    }

    private async Task<ClaimsPrincipal> UserAsync(string role)
    {
        var id = Guid.CreateVersion7().ToString("D");
        var now = DateTimeOffset.UtcNow;
        await _accounts.InsertAsync(new AccountRecord(id, null, "Tester", null, ["player"], now, now), CancellationToken.None);
        var identity = new ClaimsIdentity(ToyArtAuthenticationHandler.SchemeName, ClaimTypes.NameIdentifier, ClaimTypes.Role);
        identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id));
        identity.AddClaim(new Claim(ClaimTypes.Role, "player"));
        identity.AddClaim(new Claim(ClaimTypes.Role, role));
        return new ClaimsPrincipal(identity);
    }

    private async Task<bool> AllowedAsync(ClaimsPrincipal user, bool write, string environment = "Production", bool developmentEditors = true)
    {
        var requirement = new ProjectPermissionRequirement(write);
        var context = new AuthorizationHandlerContext([requirement], user, HttpWith(ProjectId));
        await Handler(environment, developmentEditors).HandleAsync(context);
        return context.HasSucceeded;
    }

    private ProjectPermissionHandler Handler(string environment, bool developmentEditors)
    {
        var options = new ToyArtOptions();
        options.Project.Id = ProjectId;
        options.Auth.DevelopmentEditors = developmentEditors;
        return new ProjectPermissionHandler(_members, Options.Create(options), new TestEnvironment(environment));
    }

    private static DefaultHttpContext HttpWith(string projectId)
    {
        var http = new DefaultHttpContext();
        http.Request.RouteValues[ProjectPermissionHandler.ProjectIdRouteValue] = projectId;
        return http;
    }

    private sealed class TestEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
