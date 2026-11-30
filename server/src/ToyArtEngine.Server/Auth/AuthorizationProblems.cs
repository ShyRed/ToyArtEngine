using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.Http;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Answers failed authorization with problem bodies (§9.6): no or an invalid token → 401 TAE8606
/// (through the scheme's challenge), a request for another Project → 404 TAE8809, a missing role or
/// Project permission → 403 TAE8607 naming the permission.
/// </summary>
internal sealed class AuthorizationProblems : IAuthorizationMiddlewareResultHandler
{
    private readonly AuthorizationMiddlewareResultHandler _default = new();

    /// <inheritdoc/>
    public Task HandleAsync(RequestDelegate next, HttpContext context, AuthorizationPolicy policy, PolicyAuthorizationResult authorizeResult)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(policy);
        ArgumentNullException.ThrowIfNull(authorizeResult);
        if (!authorizeResult.Forbidden)
        {
            return _default.HandleAsync(next, context, policy, authorizeResult);
        }

        var reasons = authorizeResult.AuthorizationFailure?.FailureReasons ?? [];
        if (reasons.Any(reason => reason.Message == ProjectPermissionHandler.UnknownProjectReason))
        {
            var requested = context.Request.RouteValues[ProjectPermissionHandler.ProjectIdRouteValue] as string ?? "";
            return ProblemResults.WriteAsync(context, ServerErrors.UnknownProject(requested));
        }

        return ProblemResults.WriteAsync(context, ServerErrors.Forbidden(PermissionOf(policy)));
    }

    private static string PermissionOf(AuthorizationPolicy policy)
    {
        foreach (var requirement in policy.Requirements)
        {
            switch (requirement)
            {
                case ProjectPermissionRequirement project:
                    return project.Permission;
                case RolesAuthorizationRequirement roles:
                    return string.Join(" or ", roles.AllowedRoles);
            }
        }

        return "required";
    }
}
