using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Matching;

namespace ToyArtEngine.Server.Admin;

/// <summary>Endpoint metadata: the endpoint matches only connections to this local port (<c>ToyArt:Admin:Port</c>).</summary>
/// <param name="Port">The local port.</param>
internal sealed record AdminPortMetadata(int Port);

/// <summary>
/// Makes admin endpoints invisible on every other local port (M17 contract §7.1, invariant I3): an
/// endpoint with <see cref="AdminPortMetadata"/> is no candidate when
/// <c>HttpContext.Connection.LocalPort</c> differs, so the request matches nothing and answers like
/// an unknown path (404 TAE8505), before authentication or authorization can answer 401 or 403.
/// </summary>
internal sealed class AdminPortMatcherPolicy : MatcherPolicy, IEndpointSelectorPolicy
{
    /// <inheritdoc/>
    public override int Order => 0;

    /// <inheritdoc/>
    public bool AppliesToEndpoints(IReadOnlyList<Endpoint> endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        return endpoints.Any(endpoint => endpoint.Metadata.GetMetadata<AdminPortMetadata>() is not null);
    }

    /// <inheritdoc/>
    public Task ApplyAsync(HttpContext httpContext, CandidateSet candidates)
    {
        ArgumentNullException.ThrowIfNull(httpContext);
        ArgumentNullException.ThrowIfNull(candidates);
        var localPort = httpContext.Connection.LocalPort;
        for (var index = 0; index < candidates.Count; index++)
        {
            if (candidates[index].Endpoint?.Metadata.GetMetadata<AdminPortMetadata>() is { } admin && admin.Port != localPort)
            {
                candidates.SetValidity(index, false);
            }
        }

        return Task.CompletedTask;
    }
}
