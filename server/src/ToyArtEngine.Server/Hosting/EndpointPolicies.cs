using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using ToyArtEngine.Server.Auth;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The S4 rule as code: every engine endpoint declares a policy, either <c>AllowAnonymous()</c> (only
/// the routes in <see cref="AnonymousRoutes"/>) or one of <see cref="ToyArtPolicies"/>. The route-table
/// test (<c>Hosting/EndpointPolicyTests.cs</c>) runs <see cref="Violations"/> over every mapped endpoint.
/// </summary>
internal static class EndpointPolicies
{
    /// <summary>
    /// The engine routes that may be anonymous: health, the five session routes (S4), <c>/ws</c>, whose
    /// Hello authenticates (M09), and the admin group's catch-all, which only answers 404 TAE8505 (M17 §7.1).
    /// </summary>
    public static readonly IReadOnlySet<string> AnonymousRoutes = new HashSet<string>(StringComparer.Ordinal)
    {
        "/healthz",
        "/readyz",
        "/api/auth/guest",
        "/api/auth/register",
        "/api/auth/login",
        "/api/auth/refresh",
        "/api/auth/logout",
        "/ws",
        ToyArtEngine.Server.Admin.AdminRouteGroup.UnknownRoute,
    };

    /// <summary>Every engine policy name an endpoint may require.</summary>
    public static readonly IReadOnlySet<string> KnownPolicies = new HashSet<string>(StringComparer.Ordinal)
    {
        ToyArtPolicies.Player,
        ToyArtPolicies.ProjectViewer,
        ToyArtPolicies.ProjectEditor,
        ToyArtPolicies.Admin,
    };

    /// <summary>The S4 violations among <paramref name="endpoints"/>: one line per endpoint without an allowed, explicit policy.</summary>
    /// <param name="endpoints">The mapped endpoints (route endpoints only are checked).</param>
    /// <returns>Human-readable violations; empty when every endpoint is compliant.</returns>
    public static IReadOnlyList<string> Violations(IEnumerable<Endpoint> endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        var violations = new List<string>();
        foreach (var endpoint in endpoints.OfType<RouteEndpoint>())
        {
            var route = "/" + (endpoint.RoutePattern.RawText ?? string.Empty).TrimStart('/');
            var anonymous = endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null;
            var policies = endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(data => data.Policy).ToList();

            if (anonymous)
            {
                if (!AnonymousRoutes.Contains(route))
                {
                    violations.Add($"{route} ({endpoint.DisplayName}) is anonymous but not in the S4 allow list");
                }
            }
            else if (policies.Count == 0)
            {
                violations.Add($"{route} ({endpoint.DisplayName}) declares no policy");
            }
            else if (policies.Exists(policy => policy is null || !KnownPolicies.Contains(policy)))
            {
                violations.Add($"{route} ({endpoint.DisplayName}) requires authorization without a ToyArtPolicies policy");
            }
        }

        return violations;
    }
}
