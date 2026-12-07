using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Accounts;

/// <summary>
/// <c>/api/admin/*</c> (§9.7, policy <see cref="ToyArtPolicies.Admin"/>): global roles and Project
/// membership, mapped on the admin route group (M17 §7.1). Role changes reach the Account's access token
/// at its next refresh (at most 15 min).
/// </summary>
internal static class AdminEndpoints
{
    /// <summary>The member roles of <c>project_members</c>.</summary>
    private static readonly HashSet<string> MemberRoles = new(StringComparer.Ordinal) { "editor", "viewer" };

    /// <summary>Maps the M06 admin routes on the admin route group (M17 §7.1, unchanged routes).</summary>
    /// <param name="admin">The <c>/api/admin</c> group from <see cref="ToyArtEngine.Server.Admin.AdminRouteGroup.Create"/>.</param>
    public static void Map(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
        admin.MapPut("/accounts/{accountId}/roles", SetRolesAsync);
        admin.MapPut("/projects/{projectId}/members/{accountId}", SetMemberAsync);
        admin.MapDelete("/projects/{projectId}/members/{accountId}", RemoveMemberAsync);
    }

    private static async Task SetRolesAsync(HttpContext context)
    {
        var accountId = RouteValue(context, "accountId");
        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.SetRolesRequest).ConfigureAwait(false);
        var roles = body?.Roles;
        if (roles is null || roles.Any(role => role is null || !AccountRules.GrantableRoles.Contains(role) && role != AccountRules.PlayerRole))
        {
            await ProblemResults.WriteAsync(
                context, ServerErrors.InvalidAccountField(), [new ToyArtProblemItem("roles", "must be a list of \"editor\" and \"admin\"")])
                .ConfigureAwait(false);
            return;
        }

        var accounts = context.RequestServices.GetRequiredService<AccountRepository>();
        if (!await accounts.SetRolesAsync(accountId, AccountRules.WithPlayer(roles), context.RequestAborted).ConfigureAwait(false))
        {
            await ProblemResults.WriteAsync(context, ServerErrors.AccountNotFound(accountId)).ConfigureAwait(false);
            return;
        }

        var account = await accounts.FindByIdAsync(accountId, context.RequestAborted).ConfigureAwait(false);
        await AccountEndpoints.WriteAccountAsync(context, account!).ConfigureAwait(false);
    }

    private static async Task SetMemberAsync(HttpContext context)
    {
        if (await CheckTargetAsync(context).ConfigureAwait(false) is not { } target)
        {
            return;
        }

        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.SetMemberRequest).ConfigureAwait(false);
        if (body?.Role is not { } role || !MemberRoles.Contains(role))
        {
            await ProblemResults.WriteAsync(
                context, ServerErrors.InvalidAccountField(), [new ToyArtProblemItem("role", "must be \"editor\" or \"viewer\"")])
                .ConfigureAwait(false);
            return;
        }

        await context.RequestServices.GetRequiredService<ProjectMemberRepository>()
            .SetAsync(new ProjectMemberRecord(target.ProjectId, target.AccountId, role), context.RequestAborted).ConfigureAwait(false);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    private static async Task RemoveMemberAsync(HttpContext context)
    {
        if (await CheckTargetAsync(context).ConfigureAwait(false) is not { } target)
        {
            return;
        }

        await context.RequestServices.GetRequiredService<ProjectMemberRepository>()
            .RemoveAsync(target.ProjectId, target.AccountId, context.RequestAborted).ConfigureAwait(false);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    /// <summary>The (Project, Account) of a member route; answers 404 TAE8809 or TAE8612 and returns null when either is unknown.</summary>
    private static async Task<ProjectMemberRecord?> CheckTargetAsync(HttpContext context)
    {
        var projectId = RouteValue(context, "projectId");
        var accountId = RouteValue(context, "accountId");
        var services = context.RequestServices;
        if (projectId != services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Project.Id)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.UnknownProject(projectId)).ConfigureAwait(false);
            return null;
        }

        if (await services.GetRequiredService<AccountRepository>().FindByIdAsync(accountId, context.RequestAborted).ConfigureAwait(false) is null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.AccountNotFound(accountId)).ConfigureAwait(false);
            return null;
        }

        return new ProjectMemberRecord(projectId, accountId, "");
    }

    private static string RouteValue(HttpContext context, string name) => context.Request.RouteValues[name] as string ?? "";
}
