using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>The requirement of <see cref="ToyArtPolicies.ProjectViewer"/> (read) and <see cref="ToyArtPolicies.ProjectEditor"/> (write).</summary>
/// <param name="Write">True for the editor permission, false for viewer.</param>
internal sealed record ProjectPermissionRequirement(bool Write) : IAuthorizationRequirement
{
    /// <summary>The permission name used in TAE8607 answers.</summary>
    public string Permission => Write ? "project editor" : "project viewer";
}

/// <summary>
/// Decides the Project policies (§9.6). The <c>{projectId}</c> route value must be this server's
/// <c>Project:Id</c> (otherwise the failure reason <see cref="UnknownProjectReason"/>, answered 404
/// TAE8809). Readers: admin, global editor, any project member, Development editors. Writers:
/// admin, global editor, project member with role editor, Development editors (S10: Development
/// only, and only while <c>Auth:DevelopmentEditors</c> is on).
/// </summary>
internal sealed class ProjectPermissionHandler(
    ProjectMemberRepository members, IOptions<ToyArtOptions> options, IHostEnvironment environment)
    : AuthorizationHandler<ProjectPermissionRequirement>
{
    /// <summary>The route value naming the Project.</summary>
    public const string ProjectIdRouteValue = "projectId";

    /// <summary>The failure reason of a request for another Project.</summary>
    public const string UnknownProjectReason = "unknown-project";

    /// <inheritdoc/>
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, ProjectPermissionRequirement requirement)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(requirement);
        var projectId = options.Value.Project.Id;
        if (context.Resource is HttpContext http &&
            http.Request.RouteValues.TryGetValue(ProjectIdRouteValue, out var routeValue) &&
            !string.Equals(routeValue as string, projectId, StringComparison.Ordinal))
        {
            context.Fail(new AuthorizationFailureReason(this, UnknownProjectReason));
            return;
        }

        var accountId = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (accountId is null)
        {
            return;
        }

        if (context.User.IsInRole(AccountRules.AdminRole) || context.User.IsInRole(AccountRules.EditorRole) || DevelopmentEditors())
        {
            context.Succeed(requirement);
            return;
        }

        var memberRole = await members.FindRoleAsync(projectId, accountId, CancellationToken.None).ConfigureAwait(false);
        if (memberRole == "editor" || (memberRole == "viewer" && !requirement.Write))
        {
            context.Succeed(requirement);
        }
    }

    private bool DevelopmentEditors() => environment.IsDevelopment() && options.Value.Auth.DevelopmentEditors;
}
